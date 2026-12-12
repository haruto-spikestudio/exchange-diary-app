#!/usr/bin/env python3
"""Exercise the last seat using two client-role transactions on the local stack."""
import concurrent.futures
from pathlib import Path
import re
import subprocess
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
users = [str(uuid.uuid4()) for _ in range(11)]
invite1, invite2, full_invite = [str(uuid.uuid4()) for _ in range(3)]
try:
    values = ','.join("('%s','%s@example.invalid')" % (u, u) for u in users)
    sql("insert into auth.users(id,email) values %s;" % values)
    sql("insert into public.diaries(id,title) values ('%s','race'),('%s','full');" % (diary, full_diary))
    members = ','.join("('%s','%s')" % (d, u) for d, group in [(diary, users[:9]), (full_diary, users[:10])] for u in group)
    sql("insert into public.diary_members(diary_id,user_id) values %s;" % members)
    sql("insert into public.invites(token,diary_id,issuer_id) values ('%s','%s','%s'),('%s','%s','%s'),('%s','%s','%s');" %
        (invite1, diary, users[0], invite2, diary, users[0], full_invite, full_diary, users[0]))

    def join(token, user):
        return sql("begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); select public.join_diary('%s'); select pg_sleep(1); commit;" % (user, token)).splitlines()

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(join, invite1, users[9]), pool.submit(join, invite2, users[10])]
        outcomes = [job.result()[1] for job in jobs]
    assert sorted(outcomes) == ['invalid', 'joined'], outcomes
    count = sql("select count(*) from public.diary_members where diary_id='%s' and left_at is null;" % diary)
    assert count == '10', count
    used = sql("select count(*) from public.invites where diary_id='%s' and used_at is not null;" % diary)
    assert used == '1', used
    full = join(full_invite, users[10])[1]
    assert full == 'full', full
    state = sql("select (used_at is null and revoked_at is null)::text from public.invites where token='%s';" % full_invite)
    assert state == 'true', state
    print('PASS: concurrent last seat, one use, and full diary does not consume invite')
finally:
    # Only synthetic rows created by this run are removed.
    sql("delete from public.diaries where id in ('%s','%s');" % (diary, full_diary))
    sql("delete from auth.users where id in (%s);" % ','.join("'%s'" % u for u in users))
