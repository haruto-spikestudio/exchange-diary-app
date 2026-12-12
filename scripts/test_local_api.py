#!/usr/bin/env python3
"""Local HTTP and Flutter integration checks. No service-role API key is used."""
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid


root = Path(__file__).resolve().parent.parent
config = (root / 'supabase' / 'config.jsonc').read_text()
project = re.search(r'^\s*"project_id"\s*:\s*"([a-zA-Z0-9_-]+)"', config, re.MULTILINE)
if not project:
    raise SystemExit('Could not determine the local project ID.')
db = 'supabase_db_' + project.group(1)
status = json.loads(subprocess.check_output(['supabase', 'status', '-o', 'json'], cwd=root, text=True))
base = status['API_URL'].rstrip('/')
uri = urllib.parse.urlparse(base)
if uri.scheme != 'http' or uri.hostname not in ('127.0.0.1', 'localhost', '::1'):
    raise SystemExit('Refusing a non-local Supabase URL.')
key = status['ANON_KEY']
headers = {'apikey': key, 'Content-Type': 'application/json'}
users = []
diary, draft, page, photo = [str(uuid.uuid4()) for _ in range(4)]
title = 'local-fixture-' + str(uuid.uuid4())
object_path = None
uploaded = False


def request(method, path, body=None, token=None, raw=False):
    hdr = headers.copy()
    if token:
        hdr['Authorization'] = 'Bearer ' + token
    data = body if raw else (json.dumps(body).encode() if body is not None else None)
    if raw:
        hdr['Content-Type'] = 'image/jpeg'
    req = urllib.request.Request(base + path, data=data, headers=hdr, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, res.read()
    except urllib.error.HTTPError as err:
        return err.code, err.read()


def sql(q):
    subprocess.run(['docker', 'exec', '-i', db, 'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'],
                   input=q, text=True, capture_output=True, check=True)


def signup():
    email = str(uuid.uuid4()) + '@example.com'
    password = secrets.token_urlsafe(24)
    code, payload = request('POST', '/auth/v1/signup', {'email': email, 'password': password})
    if code not in (200, 201):
        raise RuntimeError('local signup failed: HTTP %d' % code)
    data = json.loads(payload)
    user_id = data.get('user', {}).get('id')
    token = data.get('access_token')
    if not user_id or not token:
        raise RuntimeError('local signup did not return a session')
    user = {'id': user_id, 'token': token, 'email': email, 'password': password}
    users.append(user)
    return user


def expect(code, allowed, label):
    if code not in allowed:
        raise RuntimeError('%s: unexpected HTTP %d' % (label, code))
    print('PASS: ' + label)


try:
    owner, member = signup(), signup()
    object_path = owner['id'] + '/' + photo
    sql("insert into public.diaries(id,title) values ('%s','%s'); "
        "insert into public.diary_members(diary_id,user_id) values ('%s','%s'),('%s','%s'); "
        "insert into public.drafts(id,diary_id,author_id) values ('%s','%s','%s'); "
        "insert into public.pages(id,diary_id,author_id) values ('%s','%s','%s');" %
        (diary, title, diary, owner['id'], diary, member['id'], draft, diary, owner['id'], page, diary, owner['id']))
    code, _ = request('POST', '/rest/v1/photo_refs', {'id': photo, 'diary_id': diary, 'draft_id': draft, 'object_name': object_path}, owner['token'])
    expect(code, (200, 201), 'owner creates draft photo reference')
    object_url = '/storage/v1/object/diary-photos/' + object_path
    code, _ = request('POST', object_url, b'local test image', owner['token'], raw=True)
    expect(code, (200, 201), 'owner uploads draft photo')
    uploaded = True
    get_url = '/storage/v1/object/authenticated/diary-photos/' + object_path
    code, payload = request('GET', get_url, token=owner['token'])
    expect(code, (200,), 'owner downloads draft photo')
    if payload != b'local test image':
        raise RuntimeError('downloaded object content does not match fixture')
    code, _ = request('GET', get_url)
    expect(code, (400, 401, 403, 404), 'anonymous user cannot download draft photo')
    code, _ = request('GET', get_url, token=member['token'])
    expect(code, (400, 401, 403, 404), 'other member cannot download draft photo')
    code, _ = request('POST', '/storage/v1/object/sign/diary-photos/' + object_path, {'expiresIn': 300}, owner['token'])
    expect(code, (400, 401, 403, 404), 'owner cannot issue signed download URL')
    code, _ = request('POST', '/storage/v1/object/upload/sign/diary-photos/' + object_path, {}, owner['token'])
    expect(code, (400, 401, 403, 404), 'owner cannot issue signed upload URL')
    sql("update public.photo_refs set draft_id=null,page_id='%s' where id='%s';" % (page, photo))
    code, _ = request('GET', get_url, token=member['token'])
    expect(code, (200,), 'member downloads referenced page photo')
    sql("update public.diary_members set left_at=now() where diary_id='%s' and user_id='%s';" % (diary, member['id']))
    code, _ = request('GET', get_url, token=member['token'])
    expect(code, (400, 401, 403, 404), 'former member cannot download page photo')
    sql("update public.diary_members set left_at=null where diary_id='%s' and user_id='%s'; "
        "insert into public.blocks(diary_id,blocker_id,blocked_id) values ('%s','%s','%s');" %
        (diary, member['id'], diary, owner['id'], member['id']))
    code, _ = request('GET', get_url, token=member['token'])
    expect(code, (400, 401, 403, 404), 'blocked member cannot download page photo')
    environment = os.environ.copy()
    environment.update({'CI': 'true', 'FLUTTER_SUPPRESS_ANALYTICS': 'true', 'DART_SUPPRESS_ANALYTICS': 'true',
                        'TEST_LOCAL_URL': base, 'TEST_LOCAL_ANON_KEY': key, 'TEST_LOCAL_EMAIL': owner['email'],
                        'TEST_LOCAL_PASSWORD': owner['password'], 'TEST_LOCAL_TITLE': title})
    subprocess.run(['flutter', 'test', 'test/local_connection_test.dart'], cwd=root / 'app', env=environment, check=True)
    print('PASS: Flutter local sign-in and diary list')
finally:
    if uploaded and users:
        try:
            sql("update public.photo_refs set page_id=null,draft_id='%s' where id='%s';" % (draft, photo))
            code, _ = request('DELETE', '/storage/v1/object/diary-photos', {'prefixes': [object_path]}, users[0]['token'])
            if code not in (200, 204):
                print('WARN: local test object cleanup returned HTTP %d' % code, file=sys.stderr)
        except Exception:
            print('WARN: could not clean up local test object', file=sys.stderr)
    try:
        sql("delete from public.diaries where id='%s';" % diary)
        if users:
            sql('delete from auth.users where id in (%s);' % ','.join("'%s'" % u['id'] for u in users))
    except Exception:
        print('WARN: could not clean up local test database fixtures', file=sys.stderr)
