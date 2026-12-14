#!/usr/bin/env python3
"""Create one disposable local sign-in fixture, or remove that exact fixture."""
import argparse
import fcntl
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

ROOT = Path(__file__).resolve().parent.parent
STATE = ROOT / '.local-preview.json'
LOCK = ROOT / '.local-preview.lock'
MARKER = 'exchange_diary_local_preview'


def local_url(value):
    try:
        url = urllib.parse.urlsplit(value)
        return (url.scheme == 'http' and url.hostname in ('127.0.0.1', '::1')
                and url.username is None and url.password is None and not url.query
                and not url.fragment and url.path in ('', '/') and url.port is not None)
    except ValueError:
        return False


def command(args, *, data=None):
    # Never relay tool output: status and failure output can contain local credentials.
    result = subprocess.run(args, cwd=ROOT, input=data, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError('Local command failed: ' + args[0])
    return result.stdout


def environment():
    # A remote Docker daemon must not receive administrative commands.
    if os.environ.get('DOCKER_HOST') or os.environ.get('DOCKER_CONTEXT'):
        raise RuntimeError('Unset DOCKER_HOST and DOCKER_CONTEXT; a local Docker context is required.')
    context = json.loads(command(['docker', 'context', 'inspect']))
    host = context[0]['Endpoints']['docker']['Host']
    if not host.startswith('unix:///'):
        raise RuntimeError('Refusing a non-local Docker context.')
    config = (ROOT / 'supabase/config.jsonc').read_text()
    match = re.search(r'^\s*"project_id"\s*:\s*"([a-zA-Z0-9_-]+)"', config, re.M)
    if not match:
        raise RuntimeError('Cannot identify the local project.')
    status = json.loads(command(['supabase', 'status', '-o', 'json']))
    base = status['API_URL'].rstrip('/')
    if not local_url(base):
        raise RuntimeError('Refusing a non-local Supabase URL.')
    db = 'supabase_db_' + match.group(1)
    # Confirm the named local container exists before attempting any write.
    if command(['docker', 'inspect', '--format', '{{.Name}}', db]).strip() != '/' + db:
        raise RuntimeError('Local database container does not match the project.')
    return base, status['ANON_KEY'], db


def database(db, sql):
    return command(['docker', 'exec', '-i', db, 'psql', '-X', '-q', '-A', '-t', '-v',
                    'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], data=sql)


def database_identity(db):
    result = database(db, 'select system_identifier::text from pg_control_system();').strip()
    if not re.fullmatch(r'[0-9]{1,20}', result):
        raise RuntimeError('Cannot identify the local database.')
    return result


def signup(base, key, email, password, marker):
    body = json.dumps({'email': email, 'password': password,
                       'data': {MARKER: marker}}).encode()
    request = urllib.request.Request(base + '/auth/v1/signup', body,
                                     {'apikey': key, 'Content-Type': 'application/json'}, method='POST')
    # Do not use proxies or follow redirects, even for a loopback URL.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            raise RuntimeError('Refusing an HTTP redirect.')
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open(request, timeout=20) as response:
            payload = json.load(response)
    except (urllib.error.URLError, ValueError):
        raise RuntimeError('Local signup failed or its result is unknown; run cleanup.') from None
    if not payload.get('user', {}).get('id') or not payload.get('access_token'):
        raise RuntimeError('Local signup did not return a session; run cleanup.')


def validate(state):
    if not isinstance(state, dict) or set(state) != {'marker', 'diary', 'database', 'container', 'api', 'phase'}:
        raise RuntimeError('Invalid fixture state; refusing to proceed.')
    for value in (state['marker'], state['diary']):
        try:
            if str(uuid.UUID(value, version=4)) != value:
                raise ValueError()
        except (ValueError, TypeError, AttributeError):
            raise RuntimeError('Invalid fixture state; refusing to proceed.') from None
    if (not isinstance(state['database'], str) or not re.fullmatch(r'[0-9]{1,20}', state['database'])
            or not isinstance(state['container'], str)
            or not re.fullmatch(r'supabase_db_[a-zA-Z0-9_-]+', state['container'])
            or not isinstance(state['api'], str) or not local_url(state['api'])
            or state['phase'] not in ('pending', 'ready')):
        raise RuntimeError('Invalid fixture state; refusing to proceed.')
    return state


def email_for(state):
    return 'preview-' + state['marker'] + '@example.com'


def title_for(state):
    return '確認用の日記帳 ' + state['marker']


def save_state(state):
    temporary = STATE.parent / ('.local-preview-' + uuid.uuid4().hex + '.tmp')
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, 'w') as stream:
            json.dump(state, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, STATE)
    finally:
        if temporary.exists():
            temporary.unlink()


def create_sql(state):
    marker, diary = state['marker'], state['diary']
    return """begin;
do $$
declare u uuid;
begin
  select id into strict u from auth.users where email = '%s'
    and raw_user_meta_data->>'%s' = '%s';
  insert into public.diaries(id,title) values ('%s','%s');
  insert into public.diary_members(diary_id,user_id) values ('%s',u);
end $$;
commit;
""" % (email_for(state), MARKER, marker, diary, title_for(state), diary)


def cleanup_sql(state):
    # Fail closed if any non-fixture row references the diary or user, including
    # future FK-bearing tables. Deletes and checks share one transaction.
    marker, diary = state['marker'], state['diary']
    return """begin;
do $$
declare u uuid; r record; found_reference boolean; target uuid;
begin
  lock table auth.users, public.diaries, public.diary_members in share row exclusive mode;
  if exists(select 1 from auth.users where email='%s' and
      raw_user_meta_data->>'%s' is distinct from '%s') then
    raise exception 'fixture user marker mismatch';
  end if;
  select id into u from auth.users where email='%s' and raw_user_meta_data->>'%s'='%s';
  if exists(select 1 from public.diaries where id='%s' and title <> '%s') then
    raise exception 'fixture diary marker mismatch';
  end if;
  -- Prevent concurrent child inserts between the reference check and deletion.
  for r in
    select distinct n.nspname, c.relname from pg_constraint fk
    join pg_class c on c.oid=fk.conrelid
    join pg_namespace n on n.oid=c.relnamespace
    where fk.contype='f' and fk.confrelid in ('auth.users'::regclass, 'public.diaries'::regclass)
      and n.nspname <> 'auth'
    order by n.nspname,c.relname
  loop
    execute format('lock table %%I.%%I in share row exclusive mode',r.nspname,r.relname);
  end loop;
  for r in
    select n.nspname, c.relname, a.attname, ref.relname as target_table
    from pg_constraint fk
    join pg_class c on c.oid=fk.conrelid
    join pg_namespace n on n.oid=c.relnamespace
    join pg_class ref on ref.oid=fk.confrelid
    join lateral unnest(fk.conkey, fk.confkey) as cols(local_col, ref_col) on true
    join pg_attribute a on a.attrelid=c.oid and a.attnum=cols.local_col
    join pg_attribute ra on ra.attrelid=ref.oid and ra.attnum=cols.ref_col
    where fk.contype='f' and fk.confrelid in ('auth.users'::regclass, 'public.diaries'::regclass)
      and ra.attname='id' and n.nspname <> 'auth'
  loop
    target := case when r.target_table='users' then u else '%s'::uuid end;
    if target is not null then
      if r.nspname='public' and r.relname='diary_members' then
        execute format('select exists(select 1 from %%I.%%I where %%I=$1 and (diary_id is distinct from $2 or user_id is distinct from $3))',
          r.nspname,r.relname,r.attname) into found_reference using target,'%s'::uuid,u;
      else
        execute format('select exists(select 1 from %%I.%%I where %%I=$1)',
          r.nspname,r.relname,r.attname) into found_reference using target;
      end if;
      if found_reference then raise exception 'fixture has other related data'; end if;
    end if;
  end loop;
  if u is not null and exists(select 1 from storage.objects where owner_id=u::text) then
    raise exception 'fixture has storage objects';
  end if;
  delete from public.diary_members where diary_id='%s' and user_id=u;
  delete from public.diaries where id='%s' and title='%s';
  delete from auth.users where id=u and email='%s' and raw_user_meta_data->>'%s'='%s';
end $$;
commit;
""" % (email_for(state), MARKER, marker, email_for(state), MARKER, marker,
       diary, title_for(state), diary, diary, diary, diary, title_for(state),
       email_for(state), MARKER, marker)


def create():
    if not sys.stdout.isatty():
        raise RuntimeError('Run create directly in a private terminal; output must not be redirected.')
    if STATE.exists():
        raise RuntimeError('A fixture state already exists; clean it up before creating another.')
    base, key, db = environment()
    state = {'marker': str(uuid.uuid4()), 'diary': str(uuid.uuid4()),
             'database': database_identity(db), 'container': db, 'api': base, 'phase': 'pending'}
    # Write recovery identifiers before signup, so even an interrupted HTTP call is recoverable.
    fd = os.open(STATE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as stream:
        json.dump(state, stream)
        stream.flush()
        os.fsync(stream.fileno())
    password = secrets.token_urlsafe(24)
    signup(base, key, email_for(state), password, state['marker'])
    state['phase'] = 'ready'
    save_state(state)
    database(db, create_sql(state))
    print('メール: ' + email_for(state))
    print('パスワード: ' + password)
    print('日記帳: ' + title_for(state))
    print('この表示を共有せず、終了後は cleanup を実行してください。')


def cleanup():
    if not STATE.exists():
        print('片付け対象はありません。')
        return
    state = validate(json.loads(STATE.read_text()))
    base, _, db = environment()
    if (state['api'] != base or state['container'] != db
            or state['database'] != database_identity(db)):
        raise RuntimeError('The running local database differs from the fixture database.')
    if state['phase'] == 'pending':
        # A timed-out signup can still be in flight. Never discard its recovery
        # state until the marked user is visible in the original database.
        exists = database(db, "select count(*) from auth.users where email='%s' and raw_user_meta_data->>'%s'='%s';" %
                          (email_for(state), MARKER, state['marker'])).strip()
        if exists != '1':
            raise RuntimeError('Signup outcome is unresolved; recovery state was retained.')
        state['phase'] = 'ready'
        save_state(state)
    database(db, cleanup_sql(state))
    STATE.unlink()
    print('この作業で作成した仮データを片付けました。')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('create', 'cleanup'))
    args = parser.parse_args()
    fd = os.open(LOCK, os.O_CREAT | os.O_RDWR, 0o600)
    with os.fdopen(fd, 'r+') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            (create if args.action == 'create' else cleanup)()
        except RuntimeError as error:
            print(str(error), file=sys.stderr)
            print('状態が残っている場合は、同じローカル環境で cleanup を実行してください。', file=sys.stderr)
            return 1
        except (OSError, KeyError, ValueError, subprocess.SubprocessError):
            # No subprocess or HTTP exception text is emitted, since it may contain credentials.
            print('処理に失敗しました。状態ファイルを保持しています。ローカル環境を確認して cleanup を実行してください。', file=sys.stderr)
            return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
