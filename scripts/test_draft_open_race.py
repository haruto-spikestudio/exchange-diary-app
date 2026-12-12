#!/usr/bin/env python3
"""Reproduce a draft DELETE between open_draft's conflict check and row read."""
import concurrent.futures
import json
from pathlib import Path
import re
import secrets
import subprocess
import time
import uuid

root = Path(__file__).resolve().parent.parent
project = re.search(r'^\s*"project_id"\s*:\s*"([a-zA-Z0-9_-]+)"', (root / 'supabase/config.jsonc').read_text(), re.M)
if not project:
    raise SystemExit('Could not determine local project ID')
db = 'supabase_db_' + project.group(1)
cmd = ['docker','exec','-i',db,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres']
def sql(query):
    return subprocess.run(cmd, input=query, text=True, capture_output=True, check=True).stdout.strip()

user, diary, round_id, draft = (str(uuid.uuid4()) for _ in range(4))
name = 'draft_race_' + uuid.uuid4().hex
fixture_function = 'private.' + name
advisory = secrets.randbelow(2**61) + 1
locker = None
opener = None
try:
    # Clone the real function and add only a barrier between ON CONFLICT and its
    # read. This forces the exact interleaving without modifying the real RPC.
    definition = sql("select pg_get_functiondef('public.open_draft(uuid)'::regprocedure);")
    original_header = 'FUNCTION public.open_draft(p_diary_id uuid)'
    read_line = '  select * into v_draft from public.drafts where diary_id = p_diary_id and author_id = v_user'
    if definition.count(original_header) != 1 or definition.count(read_line) != 1:
        raise RuntimeError('could not instrument the draft RPC')
    fixture = definition.replace(original_header, 'FUNCTION ' + fixture_function + '(p_diary_id uuid)')
    fixture = fixture.replace(read_line, '  perform pg_catalog.pg_advisory_xact_lock(%d);\n' % advisory + read_line)
    sql(fixture + '; revoke all on function ' + fixture_function + '(uuid) from public; grant execute on function ' + fixture_function + '(uuid) to authenticated;')
    sql("insert into auth.users(id,email) values ('%s','%s@example.invalid'); insert into public.diaries(id,title) values ('%s','draft race'); insert into public.diary_members(diary_id,user_id) values ('%s','%s'); insert into public.rounds(id,diary_id,number) values ('%s','%s',1); insert into public.round_turns(round_id,diary_id,user_id,position) values ('%s','%s','%s',1); insert into public.drafts(id,diary_id,author_id) values ('%s','%s','%s');" % (user,user,diary,diary,user,round_id,diary,round_id,diary,user,draft,diary,user))
    locker = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, text=True)
    locker.stdin.write("set application_name='%s_lock'; select pg_advisory_lock(%d); select pg_sleep(10);\n" % (name,advisory))
    locker.stdin.close()
    for _ in range(100):
        if sql("select count(*) from pg_stat_activity where application_name='%s_lock' and wait_event='PgSleep';" % name) == '1':
            break
        time.sleep(.03)
    else:
        raise RuntimeError('barrier was not acquired')
    def open_in_gap():
        output = sql("set application_name='%s_open'; begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); select %s('%s'); commit;" % (name,user,fixture_function,diary))
        return json.loads(output.splitlines()[-1])
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        opened = pool.submit(open_in_gap)
        for _ in range(100):
            if sql("select count(*) from pg_stat_activity where application_name='%s_open' and wait_event='advisory';" % name) == '1':
                break
            time.sleep(.03)
        else:
            raise RuntimeError('open did not reach the barrier')
        deleted = sql("begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); with removed as (delete from public.drafts where id='%s' returning 1) select count(*) from removed; commit;" % (user,draft))
        if deleted.splitlines()[-1] != '1':
            raise RuntimeError('concurrent direct delete did not remove the existing draft')
        sql("select pg_cancel_backend(pid) from pg_stat_activity where application_name='%s_lock';" % name)
        locker.wait(timeout=10)
        result = opened.result(timeout=10)
    if result != {'status': 'invalid'}:
        raise RuntimeError('open returned no valid row or explicit failure: ' + repr(result))
    output = sql("begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); select public.open_draft('%s'); commit;" % (user,diary))
    result = json.loads(output.splitlines()[-1])
    if result.get('status') != 'ok' or not result.get('draft_id') or result.get('version') != 0 or result['draft_id'] == draft:
        raise RuntimeError('opening a fresh draft did not return a valid row: ' + repr(result))
    # A successful open holds the chosen row through the transaction, so a
    # concurrent direct delete cannot invalidate it before the response commits.
    opener = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    opener.stdin.write("set application_name='%s_real'; begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); select public.open_draft('%s'); select pg_sleep(6); commit;\n" % (name,user,diary))
    opener.stdin.close()
    for _ in range(100):
        if sql("select count(*) from pg_stat_activity where application_name='%s_real' and wait_event='PgSleep';" % name) == '1':
            break
        time.sleep(.03)
    else:
        raise RuntimeError('real open did not reach the fixture pause')
    def delete_after_open():
        return sql("set application_name='%s_delete'; begin; set local role authenticated; select set_config('request.jwt.claim.sub','%s',true); with removed as (delete from public.drafts where id='%s' returning 1) select count(*) from removed; commit;" % (name,user,result['draft_id']))
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        deletion = pool.submit(delete_after_open)
        for _ in range(100):
            if sql("select count(*) from pg_stat_activity where application_name='%s_delete' and wait_event_type='Lock';" % name) == '1':
                break
            time.sleep(.03)
        else:
            raise RuntimeError('direct delete did not wait for the opened row')
        if deletion.result(timeout=15).splitlines()[-1] != '1':
            raise RuntimeError('direct delete did not finish after the open transaction')
    opener.wait(timeout=10)
    if opener.returncode != 0:
        raise RuntimeError('real open transaction failed')
    print('PASS: concurrent delete returns explicit failure in the gap and waits for a successfully opened row')
finally:
    if locker and locker.poll() is None:
        locker.terminate()
        locker.wait(timeout=10)
    if opener and opener.poll() is None:
        opener.terminate()
        opener.wait(timeout=10)
    sql("delete from public.diaries where id='%s'; delete from auth.users where id='%s'; drop function if exists %s(uuid);" % (diary,user,fixture_function))
