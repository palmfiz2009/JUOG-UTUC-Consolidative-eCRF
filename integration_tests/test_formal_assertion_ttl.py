import base64
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import isolated_crf_adapter as adapter
from uat_b2_auth_bridge import signed_request


class User(dict):
    is_logged_in = True


class FormalAssertionTtlTests(unittest.TestCase):
    def setUp(self):
        profile = {key: 'offline-approved-fixture' for key in (
            'qa_ref', 'pi_ref', 'single_writer_ref', 'backup_ref', 'b2_policy_ref',
            'principal_fingerprint', 'generation',
        )}
        self.profile = dict(profile, enabled=True, stage=adapter.STAGE, script_id=adapter.SCRIPT,
                            spreadsheet_id=adapter.SHEET, url='https://script.google.com/macros/s/offline/exec')
        self.secret = {key: self.profile[key] for key in ('url', 'generation', 'script_id', 'spreadsheet_id')}
        self.secret['signing_key'] = 'fictional-offline-key-for-tests-only'
        self.st = SimpleNamespace(user=User(iss='https://accounts.google.com', sub='fictional', aud='offline-client',
                                           iat=1000, exp=9000, nonce='offline-session'),
                                  secrets={'auth': {'google': {'client_id': 'offline-client'}},
                                           'registry': {'expected_spreadsheet_id': adapter.SHEET},
                                           'isolated_crf': self.secret})
        for mock in (patch.object(adapter, 'load_profile', return_value=self.profile),
                     patch.object(adapter, 'identity_proposal', return_value={
                         'principal_fingerprint': self.profile['principal_fingerprint'],
                     })):
            mock.start()
            self.addCleanup(mock.stop)

    def enable(self):
        for config in (self.profile, self.secret):
            config.update(formal_save_assertion_ttl_seconds=60, formal_save_assertion_approval_ref='OFFLINE_ONLY')

    def claims(self, action, now, payload=None):
        with patch('uat_b2_auth_bridge.time.time', return_value=now):
            native, _ = adapter.context(self.st)
            envelope = signed_request(native, action, payload or {})
        encoded = envelope['identity_assertion'].split('.')[0]
        return json.loads(base64.urlsafe_b64decode(encoded + '=' * (-len(encoded) % 4)))

    def test_default_and_approval_binding(self):
        self.assertEqual(self.claims('save_crf', 1100)['exp'], 1115)
        self.enable()
        self.assertEqual(self.claims('save_crf', 1100)['exp'], 1160)
        for value in (15, 60.0, '60'):
            self.secret['formal_save_assertion_ttl_seconds'] = value
            with self.assertRaisesRegex(PermissionError, 'CONFIG_BINDING_MISMATCH'):
                self.claims('save_crf', 1100)

    def test_read_and_legacy_routes_remain_short(self):
        self.enable()
        for action in ('get_sections', 'save_section', 'recovery_status', 'delete_draft', 'session_revoke'):
            with self.subTest(action=action):
                self.assertEqual(self.claims(action, 1100)['exp'], 1115)
        cleanup = {'committed_submission_id': 'offline-operation', 'committed_version': 1}
        self.assertEqual(self.claims('delete_draft', 1100, cleanup)['exp'], 1160)

    def test_fresh_jti_keeps_the_original_session_and_its_deadline(self):
        self.enable()
        initial = self.claims('save_crf', 4570)
        retry = self.claims('recovery_retry', 4574)
        self.assertEqual(initial['exp'], 4600)
        self.assertEqual(retry['exp'], 4600)
        self.assertEqual(initial['session']['sid'], retry['session']['sid'])
        self.assertNotEqual(initial['session']['jti'], retry['session']['jti'])
        with self.assertRaisesRegex(PermissionError, 'APP_SESSION_EXPIRED'):
            self.claims('recovery_retry', 4600)
