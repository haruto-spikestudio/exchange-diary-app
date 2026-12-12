#!/usr/bin/env python3
"""Verify concurrent block operations record both blockers on the local stack."""
import concurrent.futures
import json
from pathlib import Path
import re
import subprocess
import time
import uuid

root = Path(__file__).resolve().parent.parent
config = (root / 'supabase/config.jsonc').read_text()
project = re.search(r'^\s*"project_id"\s*:\s*"([a-zA-Z0-9_-]+)"', config, re.M)
if not project:
    raise SystemExit('Could not determine local project ID')
db = 'supabase_db_' + project.group(1)
cmd = ['docker', 'exec', '-i', db, 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres']
def sql(q):
    return subprocess.run(cmd, input=q, text=True, capture_output=True, check=True).stdout.strip()

diary = str(uuid.uuid4())
users = [str(uuid.uuid4()) for _ in range(3)]
name = 'block_race_' + uuid.uuid4().hex
locker = None
try:
    sql('insert into auth.users(id,email) values ' + ','.join("('%s','%s@example.invalid')" % (u, u) for u in users) + ';')
    sql("insert into public.diaries(id,title,next_order) values ('%s','block race',array[%s]::uuid[]);" % (diary, ','.join("'%s'" % u for u in users)))
    sql('insert into public.diary_members(diary_id,user_id) values ' + ','.join("('%s','%s')" % (diary, u) for u in users) + ';')
    locker = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, text=True)
    locker.stdin.write("set application_name='%s_lock'; begin; select id from public.diaries where id='%s' for update; select pg_sleep(6); commit;\n" % (name, diary))
    locker.stdin.close()
    for _ in range(100):
        if sql("select count(*) from pg_stat_activity where application_name='%s_lock' and wait_event='PgSleep';" % name) == '1':
            break
        time.sleep(.03)
    else:
        raise RuntimeError('could not obtain fixture lock')
    # No owned block exists yet. An unrelated caller must be rejected without
    # waiting on, or taking, the diary lock.
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        denied = pool.submit(sql, "begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); select public.unblock_member('%s','%s'); commit;" % (users[0], diary, users[2]))
        if json.loads(denied.result(timeout=2).splitlines()[-1])['status'] != 'invalid':
            raise RuntimeError('unowned unblock did not reject before diary lock')
    print('PASS: unowned unblock does not wait for the diary lock')
    def block(user, suffix):
        output = sql("set application_name='%s_%s'; begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); select public.block_member('%s','%s'); commit;" % (name, suffix, user, diary, users[2]))
        return json.loads(output.splitlines()[-1])['status']
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(block, users[0], 'a'), pool.submit(block, users[1], 'b')]
        for _ in range(100):
            count = sql("select count(*) from pg_stat_activity where application_name in ('%s_a','%s_b') and wait_event_type='Lock';" % (name,name))
            if count == '2':
                break
            time.sleep(.03)
        else:
            raise RuntimeError('both blocks did not reach the diary lock')
        outcomes = [job.result(timeout=15) for job in jobs]
    if outcomes != ['blocked', 'blocked']:
        raise RuntimeError('concurrent block results: ' + repr(outcomes))
    if sql("select count(*) from public.blocks where diary_id='%s' and blocked_id='%s';" % (diary,users[2])) != '2':
        raise RuntimeError('both block records were not preserved')
    print('PASS: concurrent blocks preserve both blockers')
finally:
    if locker and locker.poll() is None:
        locker.terminate()
        locker.wait(timeout=10)
    sql("delete from public.diaries where id='%s';" % diary)
    sql('delete from auth.users where id in (%s);' % ','.join("'%s'" % u for u in users))
