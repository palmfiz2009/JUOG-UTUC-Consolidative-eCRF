"""Exercise the TEST01 adapter with a synthetic signer context and no network."""

import hashlib
import json
import sys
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
            _integration_bound_principal=('offline-actor','offline','offline-user'),
        )
        self.config = {'url': 'offline', 'generation': 'offline'}
        self.binding = {
            'spreadsheet_id': adapter.SHEET, 'script_id': adapter.SCRIPT,
            'integration_stage': adapter.STAGE, 'generation': 'offline',
            'role': 'facility', 'facility_code': 'TEST01',
        }
        self.query = {k: self.body[k] for k in ('registration_id','facility_code','crf_type','visit')}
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
            self.assertEqual(adapter.call(self.st, 'save_section', self.query)['error'], 'RESULT_UNCONFIRMED')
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
                self.assertEqual(adapter.call(self.st, 'save_section', self.query)['error'], 'DRAFT_DEFERRED')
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

    def test_draft_recovery_integrity_blocks_confirmation_and_following_writes(self):
        if 'streamlit' not in sys.modules:
            sys.modules['streamlit'] = SimpleNamespace(fragment=lambda **_: lambda f: f)
            self.addCleanup(sys.modules.pop,'streamlit',None)
        from isolated_autosave_ui import canonical, reconcile_pending_once

        op = {**self.query, 'section':'1', 'record_version':0, 'expected_revision':0,
              'operation_id':'offline-draft-operation', 'data':{}}
        event = {'action':'SECTION_SAVE','key':self.body['record_key'], 'record_version':0,
                 'section':'1', 'revision':1, 'operation_id':op['operation_id'],'data':{},
                 'actor':'offline-user', 'digest':hashlib.sha256(canonical({}).encode()).hexdigest()}
        response = {**self.binding, 'ok':True, 'audit_verified':True, 'record_version':0,
                    'record_key':self.body['record_key'], 'user_id':'offline-user'}
        cases = [
            ('digest','different'), ('key','different'), ('record_version',2),
            ('actor','another-user'), ('revision',2),
        ]
        fixtures = [{**response,'sections':{'1':{**event,k:v}}} for k,v in cases]
        fixtures += [
            {**response,'sections':{'1':event}, 'facility_code':'OTHER'},
            {**response,'sections':{'1':event}, 'user_id':'another-user'},
        ]
        for reply in fixtures:
            with self.subTest(reply=reply):
                self.st.session_state.pop('_integration_draft_integrity_blocks',None)
                slot = {'status':'error', 'pending':op}
                with patch('isolated_autosave_ui._identity',return_value='offline'), patch.object(
                    adapter,'_request',return_value=reply
                ) as transport:
                    self.assertFalse(reconcile_pending_once(self.st,slot,self.query,'offline'))
                    self.assertEqual(slot['status'],'error')
                    self.assertEqual(slot['pending'],op)
                    for action,payload in (
                        ('save_crf',{'payload':self.body}),
                        ('recovery_retry',self.query),
                        ('delete_draft',self.query),
                    ):
                        self.assertEqual(adapter.call(self.st,action,payload)['error'],'DRAFT_INTEGRITY_MISMATCH')
                    self.assertEqual([c.args[0] for c in transport.call_args_list],['get_sections'])
        self.assertTrue(adapter.draft_writes_blocked(self.st.session_state,self.query))
        with patch.object(adapter,'_request',return_value={**response,'sections':{}}):
            self.assertTrue(adapter.call(self.st,'get_sections',self.query)['ok'])
            self.assertTrue(adapter.draft_writes_blocked(self.st.session_state,self.query))
        with patch('isolated_autosave_ui._identity',return_value='offline'), patch.object(
            adapter,'_request',return_value={**response,'sections':{'1':event}}
        ):
            self.assertTrue(reconcile_pending_once(self.st,slot,self.query,'offline',manual=True))
            self.assertEqual(slot['status'],'saved')
            self.assertFalse(adapter.draft_writes_blocked(self.st.session_state,self.query))

    def test_bound_planned_continuations_skip_only_redundant_status_reads(self):
        # Browser CRF parsing uses a float; GAS reads the same JSON number
        # and writes the canonical payload using integer spelling.
        self.body['data'] = {'WBC': 5.0, 'measurement': {'9': 0.0, '2': 1e-7}}
        gas_body = {**self.body, 'data': {'WBC': 5, 'measurement': {'2': 1e-7, '9': 0}}}
        gas_json = json.dumps(gas_body, ensure_ascii=False, separators=(',', ':')).replace('1e-07','1e-7')
        digest = hashlib.sha256(gas_json.encode()).hexdigest()
        marker = {**{k:self.body[k] for k in ('submission_id','record_key')},
                  'record_version':0, 'digest':digest}
        def pending(phase):
            return {**self.binding, 'ok':False, 'error':'SAVE_PENDING',
                    'staged_continuation':{**marker,'phase':phase}}

        receipt = {**self.binding, 'ok': True, 'canonical_intent_digest': digest,
                   'audit_verified': True, 'record_version': 1, 'existing': True,
                   **{k: self.body[k] for k in ('submission_id', 'record_key', 'crf_type', 'visit')}}
        with patch.object(adapter, '_request', side_effect=[
            pending('intent_recorded'), pending('body_audit_recorded'), receipt
        ]) as transport:
            result = adapter.call(self.st, 'save_crf', {'payload': self.body})
        self.assertEqual(result['save_completion_path'], 'staged_continuation')
        self.assertEqual([c.args[0] for c in transport.call_args_list],
                         ['save_crf','recovery_retry','recovery_retry'])
        self.assertTrue(all(c.args[3]['submission_id']==self.body['submission_id']
                            for c in transport.call_args_list[1:]))
        with patch.object(adapter, '_request', side_effect=[pending('intent_recorded'),
            pending('body_recorded'), pending('body_audit_recorded'), receipt]) as transport:
            split_result = adapter.call(self.st, 'save_crf', {'payload': self.body})
        self.assertEqual(split_result['save_completion_path'], 'staged_continuation')
        self.assertEqual([c.args[0] for c in transport.call_args_list], ['save_crf'] + ['recovery_retry'] * 3)
        self.assertTrue(all(c.args[3]['submission_id'] == self.body['submission_id']
                            for c in transport.call_args_list[1:]))
        bad = pending('intent_recorded')
        bad['staged_continuation']['digest']='different'
        with patch('isolated_recovery_ui._valid_recovery', return_value=False), patch.object(
            adapter, '_request', side_effect=[bad, {'ok':False}]
        ) as transport:
            self.assertFalse(adapter.call(self.st,'save_crf',{'payload':self.body})['ok'])
        self.assertEqual([c.args[0] for c in transport.call_args_list],['save_crf','recovery_status'])

    def test_missing_stale_and_concurrent_draft_snapshots_get_separate_outcomes(self):
        if 'streamlit' not in sys.modules:
            sys.modules['streamlit'] = SimpleNamespace(fragment=lambda **_: lambda f: f)
            self.addCleanup(sys.modules.pop,'streamlit',None)
        from isolated_autosave_ui import prepare, reconcile_pending_once

        op = {**self.query, 'section':'1', 'record_version':3, 'expected_revision':2,
              'operation_id':'offline-draft-operation', 'data':{}}
        event = {'action':'SECTION_SAVE','key':self.body['record_key'], 'record_version':3,
                 'section':'1','operation_id':'previous-operation-id','data':{},
                 'actor':'offline-user','digest':hashlib.sha256(b'{}').hexdigest()}
        reply = {**self.binding,'ok':True,'audit_verified':True,'record_version':3,
                 'record_key':self.body['record_key'],'user_id':'offline-user'}
        scenarios = [
            (TimeoutError(), None, 'error'),
            ({**reply,'sections':{'1':{**event,'revision':2}}}, 'unobserved', 'error'),
            ({**reply,'sections':{'1':{**event,'revision':1}}}, 'stale', 'error'),
            ({**reply,'sections':{'1':{**event,'revision':3}}}, 'conflict', 'conflict'),
            ({**reply,'record_version':4,'sections':{}}, 'conflict', 'conflict'),
            ({**reply,'record_version':2,'sections':{}}, 'stale', 'error'),
        ]
        for result, outcome, status in scenarios:
            with self.subTest(outcome=outcome):
                slot = {'status':'error','pending':op}
                with patch('isolated_autosave_ui._identity',return_value='offline'), patch.object(
                    adapter,'_request',side_effect=[result,result]
                ):
                    read = adapter.call(self.st,'get_sections',self.query,draft_operation=op)
                    self.assertEqual(read.get('draft_reconciliation'),outcome)
                    self.assertFalse(reconcile_pending_once(self.st,slot,self.query,'offline'))
                self.assertEqual(slot['status'],status)
                self.assertEqual(slot['pending'],op)
                self.assertFalse(adapter.draft_writes_blocked(self.st.session_state,self.query))
                if status == 'conflict':
                    self.assertIsNone(prepare(slot,self.query,'1',3,0,force=True))

    def test_block_is_scoped_to_followup_visit_and_principal(self):
        target = {**self.query, 'crf_type':'followup','visit':'6m'}
        other = {**target,'visit':'9m'}
        operation = {**target,'operation_id':'offline-draft-operation'}
        principal = self.st.session_state['_integration_bound_principal']
        adapter._block_draft(self.st.session_state,target,principal,operation)
        with patch.object(adapter,'_request',return_value={**self.binding,'ok':True}) as transport:
            self.assertEqual(adapter.call(self.st,'delete_draft',{**target,'visit':'followup'})['error'],
                             'DRAFT_INTEGRITY_MISMATCH')
            self.assertEqual(adapter.call(self.st,'recovery_retry',target)['error'],'DRAFT_INTEGRITY_MISMATCH')
            self.assertTrue(adapter.call(self.st,'recovery_retry',other)['ok'])
            transport.assert_called_once()
        adapter._clear_verified_draft_block(self.st.session_state,target,(*principal[:2],'other'),operation)
        adapter._clear_verified_draft_block(self.st.session_state,other,principal,operation)
        self.assertTrue(adapter.draft_writes_blocked(self.st.session_state,target))


if __name__ == '__main__':
    unittest.main()
