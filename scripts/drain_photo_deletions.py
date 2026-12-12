#!/usr/bin/env python3
"""Drain local-only photo tombstones. Run --watch for continued retry/rechecks."""
import argparse
import base64
import json
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parent.parent


def configuration():
    config = (ROOT / 'supabase/config.jsonc').read_text()
    project = re.search(r'^\s*"project_id"\s*:\s*"([a-zA-Z0-9_-]+)"', config, re.M)
    if not project:
        raise RuntimeError('invalid local project id')
    status = json.loads(subprocess.check_output(['supabase', 'status', '-o', 'json'], cwd=ROOT, text=True))
    url = urllib.parse.urlparse(status['API_URL'])
    if url.scheme != 'http' or url.hostname not in ('127.0.0.1', 'localhost', '::1'):
        raise RuntimeError('refusing non-local Storage endpoint')
    return 'supabase_db_' + project.group(1), status['API_URL'].rstrip('/'), status['SERVICE_ROLE_KEY']


def sql(db, statement):
    return subprocess.check_output(['docker', 'exec', '-i', db, 'psql', '-X', '-q', '-A', '-t',
                                    '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'],
                                   input=statement, text=True).strip()


def cycle(db, url, service_key, only_name=None):
    filter_sql = ''
    if only_name is not None:
        encoded_name = base64.b64encode(only_name.encode()).decode()
        filter_sql = " and object_name=convert_from(decode('%s','base64'),'UTF8')" % encoded_name
    rows = json.loads(sql(db, "select coalesce(json_agg(object_name), '[]'::json) from "
                             "(select object_name from private.photo_deletion_queue "
                             "where next_attempt_at <= now()" + filter_sql + " order by next_attempt_at limit 100) q;"))
    failures = 0
    for name in rows:
        request = urllib.request.Request(url + '/storage/v1/object/diary-photos',
                                         data=json.dumps({'prefixes': [name]}).encode(), method='DELETE',
                                         headers={'apikey': service_key, 'Authorization': 'Bearer ' + service_key,
                                                  'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                success = 200 <= response.status < 300
        except (urllib.error.URLError, TimeoutError, OSError):
            success = False
        # Rechecking successful tombstones handles uploads which finished after deletion.
        encoded = base64.b64encode(name.encode()).decode()
        safe_name = "convert_from(decode('%s','base64'),'UTF8')" % encoded
        if success:
            assignments = "last_success_at=now(), last_error=null, next_attempt_at=now()+interval '5 minutes'"
        else:
            failures += 1
            assignments = ("last_error='storage delete failed', next_attempt_at=now()+"
                           "make_interval(secs => least(3600, power(2, least(attempts, 11))::int))")
        sql(db, 'update private.photo_deletion_queue set attempts=attempts+1, last_attempt_at=now(), '
                + assignments + ' where object_name=' + safe_name + ';')
    print('Processed %d tombstones; %d failed.' % (len(rows), failures), flush=True)
    return failures


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--watch', action='store_true', help='keep retrying and rechecking until interrupted')
    args = parser.parse_args()
    db, url, key = configuration()
    while True:
        try:
            failures = cycle(db, url, key)
        except (subprocess.SubprocessError, OSError, ValueError) as error:
            print('Queue cycle failed: ' + type(error).__name__, file=sys.stderr, flush=True)
            failures = 1
        if not args.watch:
            return 1 if failures else 0
        time.sleep(5)


if __name__ == '__main__':
    sys.exit(main())
