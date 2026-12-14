#!/usr/bin/env python3
"""Run only on the disposable GitHub Actions Supabase stack; never print credentials."""
import contextlib
import io
import json
import os
import urllib.request
import uuid
from unittest import mock

import local_preview as preview


class PrivateTerminal(io.StringIO):
    def isatty(self):
        return True


def assert_fixture(db, state, user_id, sentinel, expected):
    # Check the exact fixture IDs, including the additional relationship used
    # to provoke refusal. A successful command alone does not prove deletion.
    query = """select json_build_object(
      'user', (select count(*) from auth.users where id='%s'),
      'diary', (select count(*) from public.diaries where id='%s'),
      'membership', (select count(*) from public.diary_members where diary_id='%s' and user_id='%s'),
      'extra_membership', (select count(*) from public.diary_members where diary_id='%s' and user_id='%s')
    );""" % (user_id, state['diary'], state['diary'], user_id, sentinel, user_id)
    observed = json.loads(preview.database(db, query))
    if observed != expected:
        raise RuntimeError('Fixture records did not match the expected lifecycle state.')


def main():
    if os.environ.get('CI') != 'true' or os.environ.get('PREVIEW_CI_INTEGRATION') != '1':
        raise RuntimeError('This test requires the disposable CI stack.')
    base, key, db = preview.environment()
    if db != 'supabase_db_diary_issue11_retry' or preview.STATE.exists():
        raise RuntimeError('Unexpected CI stack or existing preview state.')
    sentinel = str(uuid.uuid4())
    output = PrivateTerminal()
    state = None
    extra_membership = False
    try:
        preview.database(db, "insert into public.diaries(id,title) values ('%s','unrelated CI sentinel');" % sentinel)
        with contextlib.redirect_stdout(output):
            preview.create()
        state = preview.validate(json.loads(preview.STATE.read_text()))
        user_id = str(uuid.UUID(preview.database(db, "select id from auth.users where email='%s';" %
                                                preview.email_for(state)).strip()))
        password = next(line.split(': ', 1)[1] for line in output.getvalue().splitlines()
                        if line.startswith('パスワード: '))
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        body = json.dumps({'email': preview.email_for(state), 'password': password}).encode()
        req = urllib.request.Request(base + '/auth/v1/token?grant_type=password', body,
                                     {'apikey': key, 'Content-Type': 'application/json'}, method='POST')
        with opener.open(req, timeout=20) as response:
            token = json.load(response)['access_token']
        req = urllib.request.Request(base + '/rest/v1/diaries?select=title',
                                     headers={'apikey': key, 'Authorization': 'Bearer ' + token})
        with opener.open(req, timeout=20) as response:
            titles = [row['title'] for row in json.load(response)]
        if preview.title_for(state) not in titles:
            raise RuntimeError('Fixture diary was not returned to the signed-in user.')
        with mock.patch.object(preview.sys, 'stdout', PrivateTerminal()):
            try:
                preview.create()
            except RuntimeError:
                pass
            else:
                raise RuntimeError('Repeated create was not refused.')
        # A relationship to another diary must prevent all cleanup.
        preview.database(db, "insert into public.diary_members(diary_id,user_id) select '%s',id from auth.users where email='%s';" %
                         (sentinel, preview.email_for(state)))
        extra_membership = True
        try:
            preview.cleanup()
        except RuntimeError:
            pass
        else:
            raise RuntimeError('Cleanup accepted an unrelated membership.')
        if not preview.STATE.exists():
            raise RuntimeError('Failed cleanup lost the recovery state.')
        assert_fixture(db, state, user_id, sentinel,
                       {'user': 1, 'diary': 1, 'membership': 1, 'extra_membership': 1})
        preview.database(db, "delete from public.diary_members where diary_id='%s' and user_id=(select id from auth.users where email='%s');" %
                         (sentinel, preview.email_for(state)))
        extra_membership = False
        preview.cleanup()
        preview.cleanup()
        assert_fixture(db, state, user_id, sentinel,
                       {'user': 0, 'diary': 0, 'membership': 0, 'extra_membership': 0})
        count = preview.database(db, "select count(*) from public.diaries where id='%s';" % sentinel).strip()
        if count != '1':
            raise RuntimeError('Unrelated diary was modified.')
        print('PASS: fixture sign-in, list, refusal, cleanup and unrelated diary')
    finally:
        if state and extra_membership:
            preview.database(db, "delete from public.diary_members where diary_id='%s' and user_id=(select id from auth.users where email='%s');" %
                             (sentinel, preview.email_for(state)))
        if preview.STATE.exists():
            preview.cleanup()
        preview.database(db, "delete from public.diaries where id='%s' and title='unrelated CI sentinel';" % sentinel)


if __name__ == '__main__':
    main()
