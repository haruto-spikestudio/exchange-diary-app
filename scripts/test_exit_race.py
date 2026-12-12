#!/usr/bin/env python3
"""Ensure a waiting join or reaction cannot outlive an issuer's exit."""
import concurrent.futures
import json
from pathlib import Path
import re
import subprocess
import time
import uuid

root = Path(__file__).resolve().parent.parent
project = re.search(r'^\s*"project_id"\s*:\s*"([a-zA-Z0-9_-]+)"', (root / 'supabase/config.jsonc').read_text(), re.M)
if not project:
    raise SystemExit('Could not determine local project ID')
db = 'supabase_db_' + project.group(1)
cmd = ['docker','exec','-i',db,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres']
def sql(query, check=True):
    return subprocess.run(cmd, input=query, text=True, capture_output=True, check=check)

diary, page, invite = (str(uuid.uuid4()) for _ in range(3))
users = [str(uuid.uuid4()) for _ in range(3)]
name = 'exit_race_' + uuid.uuid4().hex
exiter = None
try:
    sql('insert into auth.users(id,email) values '+','.join("('%s','%s@example.invalid')" % (u,u) for u in users)+';')
    sql("insert into public.diaries(id,title,next_order) values ('%s','exit race',array['%s','%s']::uuid[]);" % (diary,users[0],users[1]))
    sql("insert into public.diary_members(diary_id,user_id) values ('%s','%s'),('%s','%s');" % (diary,users[0],diary,users[1]))
    sql("insert into public.pages(id,diary_id,author_id) values ('%s','%s','%s'); insert into public.invites(token,diary_id,issuer_id) values ('%s','%s','%s');" % (page,diary,users[1],invite,diary,users[0]))
    exiter = subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,text=True)
    exiter.stdin.write("set application_name='%s_exit'; begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); select public.leave_diary('%s'); select pg_sleep(6); commit;\n" % (name,users[0],diary))
    exiter.stdin.close()
    for _ in range(100):
        if sql("select count(*) from pg_stat_activity where application_name='%s_exit' and wait_event='PgSleep';" % name).stdout.strip() == '1':
            break
        time.sleep(.03)
    else:
        raise RuntimeError('exit did not reach the fixture lock')
    def attempt(kind,user,statement):
        return sql("set application_name='%s_%s'; begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); %s commit;" % (name,kind,user,statement), check=False)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        joining = pool.submit(attempt,'join',users[2],"select public.join_diary('%s');" % invite)
        reacting = pool.submit(attempt,'reaction',users[0],"insert into public.reactions(page_id,diary_id,user_id,reaction) values ('%s','%s','%s','love');" % (page,diary,users[0]))
        for _ in range(100):
            count = sql("select count(*) from pg_stat_activity where application_name in ('%s_join','%s_reaction') and wait_event_type='Lock';" % (name,name)).stdout.strip()
            if count == '2':
                break
            time.sleep(.03)
        else:
            raise RuntimeError('both contenders did not wait for exit')
        join_result, reaction_result = joining.result(timeout=15), reacting.result(timeout=15)
    if join_result.returncode != 0 or json.loads(join_result.stdout.splitlines()[-1])['status'] != 'invalid':
        raise RuntimeError('invite from exited issuer remained usable')
    if reaction_result.returncode == 0:
        raise RuntimeError('reaction inserted after exit')
    if sql("select count(*) from public.reactions where diary_id='%s';" % diary).stdout.strip() != '0':
        raise RuntimeError('exited user left a reaction behind')
    print('PASS: exit invalidates an in-flight invitation and reaction')
finally:
    if exiter and exiter.poll() is None:
        exiter.terminate()
        exiter.wait(timeout=10)
    sql("delete from public.diaries where id='%s';" % diary)
    sql('delete from auth.users where id in (%s);' % ','.join("'%s'" % u for u in users))
