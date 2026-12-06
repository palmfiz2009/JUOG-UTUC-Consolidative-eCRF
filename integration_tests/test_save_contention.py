"""Exercise the TEST01 adapter with a synthetic signer context and no network."""

import hashlib
import json
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import isolated_crf_adapter as adapter


class SaveContentionTests(unittest.TestCase):
    def setUp(self):
        self.st = SimpleNamespace(session_state={})
        self.body = {
            'registration_id': 'JUOG-999', 'facility_code': 'TEST01',
            'crf_type': 'perioperative_30d', 'visit': '30d',
            'record_key': 'JUOG-999|perioperative_30d|30d',
            'submission_id': 'synthetic-operation', 'data': {},
            'reporter_email': 'fictional@example.invalid',
        }
        self.st.session_state.update(
            _integration_edit_subject='JUOG-999',
            _integration_versions={self.body['record_key']: 0},
        )
        self.config = {'url': 'offline', 'generation': 'offline'}
        self.binding = {
            'spreadsheet_id': adapter.SHEET, 'script_id': adapter.SCRIPT,
            'integration_stage': adapter.STAGE, 'generation': 'offline',
            'role': 'facility', 'facility_code': 'TEST01',
        }
        for mock in (
            patch.object(adapter, 'context', return_value=(object(), self.config)),
            patch.object(adapter, 'actor_key', return_value='offline-actor'),
            patch.object(adapter, '_timing'),
        ):
            mock.start()
            self.addCleanup(mock.stop)

    def test_uncertain_section_releases_actor_before_a_later_confirmation(self):
        with patch.object(adapter, '_request', side_effect=[
            TimeoutError(), {**self.binding, 'ok': True, 'business_writes_allowed': True}
        ]) as transport:
            self.assertEqual(adapter.call(self.st, 'save_section')['error'], 'RESULT_UNCONFIRMED')
            self.assertTrue(adapter.call(self.st, 'ui_context')['ok'])
        self.assertEqual([c.args[0] for c in transport.call_args_list], ['save_section', 'ui_context'])

    def test_section_defers_without_signing_while_formal_save_holds_actor(self):
        active, release = threading.Event(), threading.Event()

        def send(*args):
            active.set()
            if not release.wait(5):
                raise TimeoutError()
            return {**self.binding, 'ok': True}

        with patch.object(adapter, '_request', side_effect=send) as transport:
            thread = threading.Thread(target=adapter.call,
                                      args=(self.st, 'save_crf', {'payload': self.body}))
            thread.start()
            try:
                self.assertTrue(active.wait(5))
                self.assertEqual(adapter.call(self.st, 'save_section')['error'], 'DRAFT_DEFERRED')
                transport.assert_called_once()
            finally:
                release.set()
                thread.join(5)
            self.assertFalse(thread.is_alive())

    def test_verified_canonical_receipt_avoids_two_status_round_trips(self):
        digest = hashlib.sha256(json.dumps(
            self.body, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
        pending = {'ok': False, 'error': 'SAVE_PENDING'}
        status = {**self.binding, 'ok': True, 'recovery': {
            'state': 'RETRY_ALLOWED', 'operations': [{
                'uuid': self.body['submission_id'], 'digest': digest, 'state': 'RETRY_ALLOWED',
            }],
        }}
        receipt = {**self.binding, 'ok': True, 'canonical_intent_digest': digest,
                   'audit_verified': True, 'record_version': 1, 'existing': True,
                   **{k: self.body[k] for k in ('submission_id', 'record_key', 'crf_type', 'visit')}}
        with patch('isolated_recovery_ui._valid_recovery', return_value=True), patch.object(
            adapter, '_request', side_effect=[pending, status, pending, status, receipt]
        ) as transport:
            result = adapter.call(self.st, 'save_crf', {'payload': self.body})
        self.assertEqual(result['save_completion_path'], 'staged_continuation')
        self.assertTrue(result['audit_verified'])
        self.assertEqual([c.args[0] for c in transport.call_args_list],
                         ['save_crf', 'recovery_status', 'recovery_retry',
                          'recovery_status', 'recovery_retry'])
        for c in transport.call_args_list[2::2]:
            submitted = c.args[3]
            self.assertEqual(submitted['submission_id'], self.body['submission_id'])
            self.assertNotIn('payload', submitted)


if __name__ == '__main__':
    unittest.main()
