import copy
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import isolated_uat_faults as f


class Faults(unittest.TestCase):
    def setUp(self):
        self.q=dict(registration_id='JUOG-901',facility_code='TEST01',crf_type='followup',visit='6m')
        self.op=dict(self.q,record_version=4,operation_id='fictional-operation')
        self.reply=dict(ok=True,audit_verified=True,receipt={'operation_id':'fictional-operation'})
        self.st=SimpleNamespace(session_state={'_uat_ack_loss':dict(identity='actor-session',query=self.q,version=4,until=200)})
        for name,kwargs in [('isolated_uat_faults.time.monotonic',dict(return_value=100)),('isolated_crf_adapter.context',dict(return_value=(None,{}))),('isolated_autosave_ui._identity',dict(return_value='actor-session'))]:
            p=patch(name,**kwargs);p.start();self.addCleanup(p.stop)

    def test_explicit_arm_drops_only_one_verified_ack(self):
        before=copy.deepcopy((self.op,self.reply))
        self.assertEqual(f.apply_once(self.st,self.op,'actor-session',self.reply),dict(ok=False,error='UAT_ACKNOWLEDGEMENT_DROPPED'))
        self.assertEqual((self.op,self.reply),before)
        self.assertIs(f.apply_once(self.st,self.op,'actor-session',self.reply),self.reply)
        self.assertNotIn('_uat_ack_loss',self.st.session_state)

    def test_unarmed_and_failed_responses_unchanged(self):
        for result in [dict(ok=False,error='ACL_DENIED'),dict(ok=False,error='RESULT_UNCONFIRMED'),dict(ok=True,audit_verified=False)]:
            self.assertIs(f.apply_once(self.st,self.op,'actor-session',result),result)
        self.st.session_state.clear()
        self.assertIs(f.apply_once(self.st,self.op,'actor-session',self.reply),self.reply)

    def test_other_case_facility_visit_version_never_dropped(self):
        for key,value in [('registration_id','JUOG-902'),('facility_code','OTHER'),('visit','9m'),('record_version',5)]:
            op=dict(self.op,**{key:value})
            self.assertIs(f.apply_once(self.st,op,'actor-session',self.reply),self.reply)

    def test_expiry_and_other_identity_clear_arm(self):
        armed=copy.deepcopy(self.st.session_state['_uat_ack_loss'])
        for identity,now in [('other-session',100),('actor-session',200)]:
            self.st.session_state['_uat_ack_loss']=copy.deepcopy(armed)
            with patch('isolated_uat_faults.time.monotonic',return_value=now):
                self.assertIs(f.apply_once(self.st,self.op,identity,self.reply),self.reply)
            self.assertNotIn('_uat_ack_loss',self.st.session_state)

    def test_changed_native_identity_cannot_inherit_arm(self):
        with patch('isolated_autosave_ui._identity',return_value='new-session'):
            self.assertIs(f.apply_once(self.st,self.op,'actor-session',self.reply),self.reply)
        self.assertNotIn('_uat_ack_loss',self.st.session_state)

    def test_disabled_environment_fails_closed(self):
        with patch('isolated_crf_adapter.context',side_effect=PermissionError('INTEGRATION_NOT_APPROVED')):
            with self.assertRaises(PermissionError):
                f.apply_once(self.st,self.op,'actor-session',self.reply)
