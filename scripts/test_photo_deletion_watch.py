"""Test the real watch process in the specifically named isolated local project."""
import http.client
import http.server
import json
import os
from pathlib import Path
from datetime import datetime
import secrets
import subprocess
import sys
import threading
import time
import tempfile
import urllib.error
import urllib.request
import uuid

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / 'scripts'))
import drain_photo_deletions as worker

db, base, service_key = worker.configuration()
if db != 'supabase_db_diary_issue11_retry' or base != 'http://127.0.0.1:56421':
    raise RuntimeError('refusing to run outside the isolated issue 11 project')
if worker.sql(db, 'select count(*) from private.photo_deletion_queue;') != '0':
    raise RuntimeError('isolated deletion queue must be empty before the test')
status = json.loads(subprocess.check_output(['supabase', 'status', '-o', 'json'], cwd=root, text=True))
anon = status['ANON_KEY']
events = []

class Proxy(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_DELETE(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', '0')))
        assert self.path == '/storage/v1/object/diary-photos'
        if not events:
            events.append(('injected_503', time.time()))
            self.send_response(503)
            self.end_headers()
            return
        connection = http.client.HTTPConnection('127.0.0.1', 56421, timeout=10)
        headers = {k: v for k, v in self.headers.items() if k.lower() != 'host'}
        connection.request('DELETE', self.path, body=body, headers=headers)
        response = connection.getresponse()
        payload = response.read()
        events.append(('forwarded_%d' % response.status, time.time()))
        self.send_response(response.status)
        self.end_headers()
        self.wfile.write(payload)
        connection.close()

proxy = http.server.HTTPServer(('127.0.0.1', 0), Proxy)
threading.Thread(target=proxy.serve_forever, daemon=True).start()
shim_dir = tempfile.TemporaryDirectory(prefix='diary-issue11-shim-')
bin_dir = Path(shim_dir.name)
shim = bin_dir / 'supabase'
actual_cli = subprocess.check_output(['which', 'supabase'], text=True).strip()
shim.write_text('#!/usr/bin/env python3\nimport json,subprocess,sys\n'
                'data=json.loads(subprocess.check_output([' + repr(actual_cli) + ']+sys.argv[1:],text=True))\n'
                'data["API_URL"]="http://127.0.0.1:' + str(proxy.server_port) + '"\n'
                'print(json.dumps(data))\n')
shim.chmod(0o700)

def request(method, path, data, key, token=None, content_type='application/json'):
    headers = {'apikey': key, 'Authorization': 'Bearer ' + (token or key), 'Content-Type': content_type}
    req = urllib.request.Request(base + path, data=data, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.status, response.read()

def wait_until(fn, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = fn()
        if result:
            return result
        time.sleep(.1)
    raise RuntimeError('timeout waiting for ' + fn.__name__)

def row():
    return json.loads(worker.sql(db, "select row_to_json(q) from (select attempts,last_error,last_attempt_at,next_attempt_at,last_success_at from private.photo_deletion_queue where object_name='%s') q;" % object_name) or 'null')

def count():
    return worker.sql(db, "select count(*) from storage.objects where bucket_id='diary-photos' and name='%s';" % object_name)

user_id = diary = object_name = None
process = None
try:
    email = str(uuid.uuid4()) + '@example.invalid'
    _, payload = request('POST', '/auth/v1/signup', json.dumps({'email': email, 'password': secrets.token_urlsafe(24)}).encode(), anon)
    user = json.loads(payload)
    user_id, token = user['user']['id'], user['access_token']
    diary, draft, photo = (str(uuid.uuid4()) for _ in range(3))
    object_name = user_id + '/' + photo
    worker.sql(db, "insert into public.diaries(id,title) values ('%s','retry fixture'); insert into public.diary_members(diary_id,user_id) values ('%s','%s'); insert into public.drafts(id,diary_id,author_id) values ('%s','%s','%s'); insert into public.photo_refs(id,diary_id,draft_id,object_name) values ('%s','%s','%s','%s');" % (diary, diary, user_id, draft, diary, user_id, photo, diary, draft, object_name))
    request('POST', '/storage/v1/object/diary-photos/' + object_name, b'test photo', anon, token, 'image/jpeg')
    photo_path = '/storage/v1/object/authenticated/diary-photos/' + object_name
    assert request('GET', photo_path, None, service_key)[1] == b'test photo'
    _, payload = request('POST', '/rest/v1/rpc/remove_draft_photo', json.dumps({'p_photo_id': photo}).encode(), anon, token)
    assert json.loads(payload)['status'] == 'queued' and count() == '1'
    environment = os.environ.copy()
    environment['PATH'] = str(bin_dir) + os.pathsep + environment['PATH']
    process = subprocess.Popen([sys.executable, str(root / 'scripts/drain_photo_deletions.py'), '--watch'], cwd=root, env=environment, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    pid = process.pid
    def failure():
        state = row()
        return state if state and state['attempts'] == 1 and state['last_error'] == 'storage delete failed' else None
    first = wait_until(failure)
    assert process.poll() is None and count() == '1' and events[0][0] == 'injected_503'
    print('first: pid=%s attempts=%s last_error=%s last_attempt_at=%s next_attempt_at=%s object_count=%s' % (pid, first['attempts'], first['last_error'], first['last_attempt_at'], first['next_attempt_at'], count()), flush=True)
    def success():
        state = row()
        return state if state and state['attempts'] == 2 and state['last_success_at'] else None
    second = wait_until(success)
    assert process.pid == pid and process.poll() is None and count() == '0'
    assert second['last_error'] is None and len(events) == 2 and events[1][0].startswith('forwarded_2')
    assert datetime.fromisoformat(second['last_attempt_at']) >= datetime.fromisoformat(first['next_attempt_at'])
    try:
        request('GET', photo_path, None, service_key)
    except urllib.error.HTTPError as error:
        body = json.loads(error.read())
        assert error.code in (400, 404) and body.get('code') == 'NoSuchKey'
    else:
        raise AssertionError('deleted Storage object is still readable')
    print('second: pid=%s attempts=%s last_error=%s last_attempt_at=%s last_success_at=%s object_count=%s proxy=%s' % (pid, second['attempts'], second['last_error'], second['last_attempt_at'], second['last_success_at'], count(), events[1][0]), flush=True)
finally:
    if process:
        process.terminate()
        output = process.communicate(timeout=10)[0]
        print('worker output: ' + repr(output), flush=True)
    proxy.shutdown()
    proxy.server_close()
    shim_dir.cleanup()
    if diary:
        worker.sql(db, "delete from public.diaries where id='%s';" % diary)
    if user_id:
        worker.sql(db, "delete from auth.users where id='%s';" % user_id)
    if object_name:
        request('DELETE', '/storage/v1/object/diary-photos', json.dumps({'prefixes': [object_name]}).encode(), service_key)
        worker.sql(db, "delete from private.photo_deletion_queue where object_name='%s';" % object_name)
    print('fixture cleanup completed', flush=True)
