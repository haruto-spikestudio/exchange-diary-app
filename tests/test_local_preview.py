import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import local_preview as preview
import test_local_preview_integration as integration
real_environment = preview.environment
real_signup = preview.signup


class Terminal(io.StringIO):
    def isatty(self):
        return True


class PreviewTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.state = Path(self.tmp.name) / 'state.json'
        self.patches = [mock.patch.object(preview, 'STATE', self.state),
                        mock.patch.object(preview, 'environment', return_value=('http://127.0.0.1:54321', 'key', 'supabase_db_test')),
                        mock.patch.object(preview, 'database_identity', return_value='123456789'),
                        mock.patch.object(preview, 'database', return_value='1'),
                        mock.patch.object(preview, 'signup'),
                        mock.patch.object(sys, 'stdout', Terminal())]
        for patch in self.patches:
            patch.start()
            self.addCleanup(patch.stop)

    def test_create_repeat_and_cleanup(self):
        preview.create()
        state = preview.validate(json.loads(self.state.read_text()))
        self.assertEqual(self.state.stat().st_mode & 0o777, 0o600)
        self.assertNotIn('password', self.state.read_text().lower())
        self.assertEqual(preview.signup.call_count, 1)
        self.assertIn(state['diary'], preview.database.call_args.args[1])
        with self.assertRaises(RuntimeError):
            preview.create()
        preview.cleanup()
        query = preview.database.call_args.args[1]
        self.assertIn(state['diary'], query)
        self.assertIn('fixture has other related data', query)
        self.assertIn('lock table', query)
        self.assertFalse(self.state.exists())
        previous_calls = preview.database.call_count
        preview.cleanup()
        self.assertEqual(preview.database.call_count, previous_calls)

    def test_interrupted_signup_keeps_identifiers_for_cleanup(self):
        preview.signup.side_effect = RuntimeError('uncertain response')
        with self.assertRaises(RuntimeError):
            preview.create()
        state = preview.validate(json.loads(self.state.read_text()))
        preview.cleanup()
        self.assertIn(preview.email_for(state), preview.database.call_args.args[1])
        self.assertFalse(self.state.exists())

    def test_unresolved_signup_is_not_forgotten(self):
        preview.signup.side_effect = RuntimeError('timeout')
        with self.assertRaises(RuntimeError):
            preview.create()
        preview.database.return_value = '0'
        with self.assertRaises(RuntimeError):
            preview.cleanup()
        self.assertTrue(self.state.exists())
        self.assertEqual(preview.database.call_count, 1)

    def test_http_payload_contains_marker_and_failure_has_no_secret(self):
        response = io.BytesIO(b'{"user":{"id":"id"},"access_token":"token"}')
        opener = mock.MagicMock()
        opener.open.return_value.__enter__.return_value = response
        with mock.patch.object(preview.urllib.request, 'build_opener', return_value=opener):
            real_signup('http://127.0.0.1:1', 'key', 'fixture@example.com', 'private-value', 'marker')
        request = opener.open.call_args.args[0]
        payload = json.loads(request.data)
        self.assertEqual(payload['data'][preview.MARKER], 'marker')
        self.assertEqual(payload['password'], 'private-value')
        opener.open.side_effect = preview.urllib.error.URLError('private-value')
        with mock.patch.object(preview.urllib.request, 'build_opener', return_value=opener):
            with self.assertRaises(RuntimeError) as error:
                real_signup('http://127.0.0.1:1', 'key', 'fixture@example.com', 'private-value', 'marker')
        self.assertNotIn('private-value', str(error.exception))

    def test_insert_and_cleanup_failures_keep_state(self):
        preview.database.side_effect = RuntimeError('DB unavailable')
        with self.assertRaises(RuntimeError):
            preview.create()
        self.assertTrue(self.state.exists())
        with self.assertRaises(RuntimeError):
            preview.cleanup()
        self.assertTrue(self.state.exists())

    def test_wrong_database_refused_without_deletion(self):
        preview.create()
        preview.database.reset_mock()
        preview.database_identity.return_value = '987654321'
        with self.assertRaises(RuntimeError):
            preview.cleanup()
        preview.database.assert_not_called()
        self.assertTrue(self.state.exists())

    def test_invalid_state_never_reaches_database(self):
        self.state.write_text(json.dumps({'marker': "';delete from auth.users;--", 'diary': str(uuid.uuid4())}))
        with self.assertRaises(RuntimeError):
            preview.cleanup()
        preview.environment.assert_not_called()
        preview.database.assert_not_called()

    def test_non_terminal_never_creates(self):
        with mock.patch.object(sys, 'stdout', io.StringIO()):
            with self.assertRaises(RuntimeError):
                preview.create()
        preview.environment.assert_not_called()
        self.assertFalse(self.state.exists())

    def test_local_url_restrictions(self):
        for url in ('https://localhost:54321', 'http://localhost:54321', 'http://example.com:54321', 'http://localhost.evil:1',
                    'http://user:pass@localhost:54321', 'http://localhost:54321/path',
                    'http://localhost:54321/?x=1', 'http://localhost:99999'):
            self.assertFalse(preview.local_url(url), url)
        for url in ('http://127.0.0.1:1', 'http://[::1]:1234'):
            self.assertTrue(preview.local_url(url), url)

    def test_remote_docker_context_refused(self):
        with mock.patch.object(preview, 'command', return_value=json.dumps([{'Endpoints': {'docker': {'Host': 'tcp://example.com:2375'}}}])):
            with mock.patch.dict('os.environ', {}, clear=True):
                with self.assertRaises(RuntimeError):
                    real_environment()

    def test_nonlocal_api_refused_before_container_access(self):
        context = json.dumps([{'Endpoints': {'docker': {'Host': 'unix:///tmp/docker.sock'}}}])
        status = json.dumps({'API_URL': 'https://example.com', 'ANON_KEY': 'secret'})
        with mock.patch.object(preview, 'command', side_effect=[context, status]) as command:
            with mock.patch.dict('os.environ', {}, clear=True):
                with self.assertRaises(RuntimeError):
                    real_environment()
        self.assertEqual(command.call_count, 2)

    def test_integration_checks_all_fixture_rows(self):
        state = {'diary': str(uuid.uuid4())}
        user_id, sentinel = str(uuid.uuid4()), str(uuid.uuid4())
        expected = {'user': 1, 'diary': 1, 'membership': 1, 'extra_membership': 1}
        preview.database.return_value = json.dumps(expected)
        integration.assert_fixture('db', state, user_id, sentinel, expected)
        sql = preview.database.call_args.args[1]
        self.assertIn(user_id, sql)
        self.assertIn(state['diary'], sql)
        self.assertIn(sentinel, sql)
        preview.database.return_value = json.dumps(dict(expected, membership=0))
        with self.assertRaises(RuntimeError):
            integration.assert_fixture('db', state, user_id, sentinel, expected)


if __name__ == '__main__':
    unittest.main()
