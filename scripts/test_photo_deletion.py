#!/usr/bin/env python3
"""Exercise actual local Storage deletion, failure retry and late-upload recheck."""
import json
from pathlib import Path
import secrets
import subprocess
import sys
import urllib.error
import urllib.request
import uuid

import drain_photo_deletions as worker

root = Path(__file__).resolve().parent.parent
db, base, service_key = worker.configuration()
status = json.loads(subprocess.check_output(['supabase', 'status', '-o', 'json'], cwd=root, text=True))
anon = status['ANON_KEY']
user_id = diary = draft = photo = None
object_name = None


def request(method, path, data, key, token=None, content_type='application/json'):
    headers = {'apikey': key, 'Authorization': 'Bearer ' + (token or key), 'Content-Type': content_type}
    req = urllib.request.Request(base + path, data=data, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.status, response.read()


def scalar(statement):
    return worker.sql(db, statement)


def expect(condition, message):
    if not condition:
        raise RuntimeError(message)
    print('PASS: ' + message)


try:
    email = str(uuid.uuid4()) + '@example.invalid'
    body = json.dumps({'email': email, 'password': secrets.token_urlsafe(24)}).encode()
    _, payload = request('POST', '/auth/v1/signup', body, anon)
    user = json.loads(payload)
    user_id, token = user['user']['id'], user['access_token']
    diary, draft, photo = (str(uuid.uuid4()) for _ in range(3))
    object_name = user_id + '/' + photo
    scalar("insert into public.diaries(id,title) values ('%s','photo test'); "
           "insert into public.diary_members(diary_id,user_id) values ('%s','%s'); "
           "insert into public.drafts(id,diary_id,author_id) values ('%s','%s','%s'); "
           "insert into public.photo_refs(id,diary_id,draft_id,object_name) values ('%s','%s','%s','%s');" %
           (diary, diary, user_id, draft, diary, user_id, photo, diary, draft, object_name))
    path = '/storage/v1/object/diary-photos/' + object_name
    request('POST', path, b'test photo', anon, token, 'image/jpeg')
    _, payload = request('POST', '/rest/v1/rpc/remove_draft_photo', json.dumps({'p_photo_id': photo}).encode(), anon, token)
    expect(json.loads(payload)['status'] == 'queued', 'photo reference retired and deletion queued')
    try:
        request('GET', '/storage/v1/object/authenticated/diary-photos/' + object_name, None, anon, token)
        raise RuntimeError('photo remained readable')
    except urllib.error.HTTPError as error:
        expect(error.code in (400, 401, 403, 404), 'photo becomes inaccessible before physical deletion')
    expect(worker.cycle(db, 'http://127.0.0.1:1', service_key, object_name) > 0, 'failed storage request is retained for retry')
    expect(scalar("select last_error from private.photo_deletion_queue where object_name='%s';" % object_name) == 'storage delete failed', 'failure is recorded')
    scalar("update private.photo_deletion_queue set next_attempt_at=now() where object_name='%s';" % object_name)
    expect(worker.cycle(db, base, service_key, object_name) == 0, 'storage deletion retry succeeds')
    expect(scalar("select count(*) from storage.objects where bucket_id='diary-photos' and name='%s';" % object_name) == '0', 'storage object removed')
    request('POST', path, b'late photo', service_key, content_type='image/jpeg')
    scalar("update private.photo_deletion_queue set next_attempt_at=now() where object_name='%s';" % object_name)
    expect(worker.cycle(db, base, service_key, object_name) == 0, 'late upload is rechecked')
    expect(scalar("select count(*) from storage.objects where bucket_id='diary-photos' and name='%s';" % object_name) == '0', 'late storage object removed')
finally:
    if diary:
        scalar("delete from public.diaries where id='%s';" % diary)
    if user_id:
        scalar("delete from auth.users where id='%s';" % user_id)
    if object_name:
        try:
            request('DELETE', '/storage/v1/object/diary-photos', json.dumps({'prefixes': [object_name]}).encode(), service_key)
            scalar("delete from private.photo_deletion_queue where object_name='%s';" % object_name)
        except (OSError, urllib.error.URLError):
            print('Fixture cleanup failed; photo remains in the retry queue.', file=sys.stderr)
