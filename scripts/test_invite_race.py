#!/usr/bin/env python3
"""Exercise the last seat using two client-role transactions on the local stack."""
import concurrent.futures
import json
from pathlib import Path
import re
import subprocess
import threading
import uuid


def sql(statement):
    return subprocess.run(
        ['docker', 'exec', '-i', db, 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'],
        input=statement, text=True, capture_output=True, check=True,
    ).stdout.strip()


root = Path(__file__).resolve().parent.parent
config = (root / 'supabase' / 'config.jsonc').read_text()
project = re.search(r'^\s*"project_id"\s*:\s*"([a-zA-Z0-9_-]+)"', config, re.MULTILINE)
if not project:
    raise SystemExit('Could not determine the local project ID.')
db = 'supabase_db_' + project.group(1)
names = subprocess.check_output(['docker', 'ps', '--format', '{{.Names}}'], text=True).splitlines()
if db not in names:
    raise SystemExit('The configured local Supabase database is not running.')
diary = str(uuid.uuid4())
full_diary = str(uuid.uuid4())
shared_diary = str(uuid.uuid4())
users = [str(uuid.uuid4()) for _ in range(11)]
invite1, invite2, full_invite, shared_invite = [str(uuid.uuid4()) for _ in range(4)]
try:
    values = ','.join("('%s','%s@example.invalid')" % (u, u) for u in users)
    sql("insert into auth.users(id,email) values %s;" % values)
    sql("insert into public.diaries(id,title) values ('%s','race'),('%s','full'),('%s','shared');" % (diary, full_diary, shared_diary))
    members = ','.join("('%s','%s')" % (d, u) for d, group in [(diary, users[:9]), (full_diary, users[:10]), (shared_diary, users[:8])] for u in group)
    sql("insert into public.diary_members(diary_id,user_id) values %s;" % members)
    sql("insert into public.invites(token,diary_id,issuer_id) values ('%s','%s','%s'),('%s','%s','%s'),('%s','%s','%s'),('%s','%s','%s');" %
        (invite1, diary, users[0], invite2, diary, users[0], full_invite, full_diary, users[0], shared_invite, shared_diary, users[0]))

    def join(token, user):
        lines = sql("begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); select public.join_diary('%s'); select pg_sleep(1); commit;" % (user, token)).splitlines()
        return json.loads(lines[1])

    def race(token_a, token_b, user_a, user_b):
        barrier = threading.Barrier(2)
        def contender(token, user):
            barrier.wait()
            return join(token, user)
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(contender, token_a, user_a), pool.submit(contender, token_b, user_b)]
            return [job.result() for job in jobs]

    outcomes = race(invite1, invite2, users[9], users[10])
    assert sorted(item['status'] for item in outcomes) == ['full', 'joined'], outcomes
    assert next(item for item in outcomes if item['status'] == 'full') == {'status': 'full', 'diary_name': 'race'}, outcomes
    count = sql("select count(*) from public.diary_members where diary_id='%s' and left_at is null;" % diary)
    assert count == '10', count
    used = sql("select count(*) from public.invites where diary_id='%s' and used_at is not null;" % diary)
    assert used == '1', used
    revoked = sql("select count(*) from public.invites where diary_id='%s' and revocation_reason='full' and revoked_at is not null and used_at is null;" % diary)
    assert revoked == '1', revoked
    full = join(full_invite, users[10])
    assert full == {'status': 'full', 'diary_name': 'full'}, full
    state = sql("select (used_at is null and revoked_at is null)::text from public.invites where token='%s';" % full_invite)
    assert state == 'true', state
    print('PASS: concurrent last seat, full reason and name, and full diary does not consume invite')

    shared = race(shared_invite, shared_invite, users[8], users[9])
    assert sorted(item['status'] for item in shared) == ['invalid', 'joined'], shared
    assert all(set(item) == {'status'} for item in shared), shared
    count = sql("select count(*) from public.diary_members where diary_id='%s' and left_at is null;" % shared_diary)
    assert count == '9', count
    used = sql("select count(*) from public.invites where token='%s' and used_at is not null and used_by in ('%s','%s');" % (shared_invite, users[8], users[9]))
    assert used == '1', used
    print('PASS: same link with two available seats is consumed exactly once')
finally:
    # Only synthetic rows created by this run are removed.
    sql("delete from public.diaries where id in ('%s','%s','%s');" % (diary, full_diary, shared_diary))
    sql("delete from auth.users where id in (%s);" % ','.join("'%s'" % u for u in users))
