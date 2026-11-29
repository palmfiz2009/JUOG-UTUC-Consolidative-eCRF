import unittest
from unittest.mock import patch
import isolated_recovery_ui as recovery
class UI:
 def __init__(self,clicked=()):self.session_state={'_recovery_open':True};self.clicked=clicked;self.messages=[]
 def text_input(self,*a,**k):return 'JUOG-901'
 def selectbox(self,*a,**k):return self.__dict__.get('visit_label','30日')
 def button(self,*a,**k):return k['key'] in self.clicked
 def __getattr__(self,name):return lambda message:self.messages.append((name,message))
KEY='JUOG-901|perioperative_30d|30d'
def response(state,ops=None,key=KEY):return {'ok':True,'recovery':{'record_key':key,'state':state,'operations':ops or []}}
def pending(uuid,key=KEY):
 reg,typ,visit=key.split('|');return {'payload':{'submission_id':uuid,'record_key':key,'registration_id':reg,'crf_type':typ,'visit':visit},'status':'uncertain','actor_key':'fixture-actor'}
class RecoveryUI(unittest.TestCase):
 def setUp(self):
  actor=patch.object(recovery,'actor_key',return_value='fixture-actor');actor.start();self.addCleanup(actor.stop)
 def test_unknown_and_transport_failure_block_new(self):
  for reply in ({'ok':False},response('NO_SERVER_RECORD'),response('NEEDS_RECONCILIATION')):
   ui=UI()
   with patch.object(recovery,'call',return_value=reply) as call:recovery.render(ui)
   self.assertTrue(ui.session_state['_recovery_blocks_new']);self.assertEqual(call.call_count,1)
   self.assertFalse(any(kind=='success' for kind,_ in ui.messages))
 def test_retry_sends_only_server_uuid_then_rechecks(self):
  ui=UI(['_recover_original']);op={'state':'RETRY_ALLOWED','uuid':'original'}
  saved={'state':'SAVED','uuid':'original','version':1,'audit_verified':True}
  with patch.object(recovery,'call',side_effect=[response('RETRY_ALLOWED',[op]),{'ok':True},response('SAVED',[saved])]) as call:recovery.render(ui)
  sent=call.call_args_list[1].args
  self.assertEqual(sent[1],'recovery_retry');self.assertEqual(set(sent[2]),{'registration_id','facility_code','crf_type','visit','submission_id'})
  self.assertEqual(sent[2]['submission_id'],'original');self.assertEqual(call.call_count,3)
  self.assertTrue(any(k=='success' for k,_ in ui.messages))
 def test_unverified_retry_never_shows_success(self):
  for reply in ({'ok':False},response('NO_SERVER_RECORD')):
   ui=UI(['_recover_original'])
   with patch.object(recovery,'call',side_effect=[response('RETRY_ALLOWED',[{'state':'RETRY_ALLOWED','uuid':'original'}]),{'ok':True},reply]):recovery.render(ui)
   self.assertTrue(ui.session_state['_recovery_blocks_new']);self.assertFalse(any(k=='success' for k,_ in ui.messages))
 def test_saved_marks_only_matching_attempt_complete(self):
  ui=UI();ui.session_state['_juog_peri_save_attempt']=pending('original');ui.session_state['_juog_d90_save_attempt']=pending('other')
  with patch.object(recovery,'call',return_value=response('SAVED',[{'state':'SAVED','uuid':'original','version':1,'audit_verified':True}])):recovery.render(ui)
  self.assertEqual(ui.session_state['_juog_peri_save_attempt']['status'],'complete');self.assertEqual(ui.session_state['_juog_d90_save_attempt']['status'],'uncertain')

 def test_unverified_saved_receipts_never_clear_block(self):
  for item in ({'state':'SAVED','uuid':'original','version':1,'audit_verified':False},
               {'state':'SAVED','uuid':'original','version':True,'audit_verified':True},
               {'state':'SAVED','uuid':'original','version':1.0,'audit_verified':True},
               {'state':'SAVED','uuid':'original','version':1}):
   ui=UI();ui.session_state['_juog_peri_save_attempt']=pending('original')
   with patch.object(recovery,'call',return_value=response('SAVED',[item])):recovery.render(ui)
   self.assertTrue(ui.session_state['_recovery_blocks_new'])
   self.assertEqual(ui.session_state['_juog_peri_save_attempt']['status'],'uncertain')
   self.assertFalse(any(k=='success' for k,_ in ui.messages))
 def test_wrong_record_or_empty_saved_does_not_unlock(self):
  for reply in (response('SAVED',[]),response('SAVED',[{'state':'SAVED','uuid':'original','version':1,'audit_verified':True}],key='JUOG-902|perioperative_30d|30d')):
   ui=UI()
   with patch.object(recovery,'call',return_value=reply):recovery.render(ui)
   self.assertTrue(ui.session_state['_recovery_blocks_new'])
 def test_same_uuid_other_case_does_not_mark_attempt_complete(self):
  ui=UI();ui.session_state['_juog_peri_save_attempt']=pending('original','JUOG-902|perioperative_30d|30d')
  with patch.object(recovery,'call',return_value=response('SAVED',[{'state':'SAVED','uuid':'original','version':1,'audit_verified':True}])):recovery.render(ui)
  self.assertEqual(ui.session_state['_juog_peri_save_attempt']['status'],'uncertain')
 def test_duplicate_or_inconsistent_saved_results_do_not_unlock(self):
  saved={'state':'SAVED','uuid':'original','version':1,'audit_verified':True}
  for ops in ([saved,saved],[saved,{'state':'RETRY_ALLOWED','uuid':'second'}]):
   ui=UI()
   with patch.object(recovery,'call',return_value=response('SAVED',ops)):recovery.render(ui)
   self.assertTrue(ui.session_state['_recovery_blocks_new'])

class RecoverySavedScreen(unittest.TestCase):
 def setUp(self):
  actor=patch.object(recovery,'actor_key',return_value='fixture-actor');actor.start();self.addCleanup(actor.stop)
 def test_all_visits_restore_saved_screen_without_writes(self):
  for label,(typ,visit) in recovery.PAIRS.items():
   with self.subTest(visit=visit):
    page={'perioperative_30d':'peri','day90':'d90','followup':'fu'}[typ]
    key='|'.join(('JUOG-901',typ,visit));ui=UI();ui.visit_label=label
    attempt=pending('original',key);attempt['had_warnings']=True
    ui.session_state['_juog_'+page+'_save_attempt']=attempt
    saved={'state':'SAVED','uuid':'original','version':2,'audit_verified':True}
    with patch.object(recovery,'call',return_value=response('SAVED',[saved],key)) as call:
     recovery.render(ui)
    self.assertEqual(call.call_count,1);self.assertEqual(call.call_args.args[1],'recovery_status')
    self.assertEqual(attempt['record_version'],'2');self.assertEqual(attempt['status'],'complete')
    self.assertTrue(ui.session_state[page+'_sent'])
    self.assertEqual(ui.session_state[page+'_sent_registration_id'],'JUOG-901')
    self.assertEqual(ui.session_state[page+'_sent_version'],'2')
    self.assertTrue(ui.session_state[page+'_sent_had_warnings'])
    self.assertTrue(ui.session_state[page+'_sent_draft_delete_failed'])
    self.assertFalse(ui.session_state[page+'_sent_email_failed'])
    self.assertFalse(ui.session_state[page+'_sent_email_unconfirmed'])
    if page=='fu':self.assertEqual(ui.session_state['fu_sent_visit'],label)
 def test_other_actor_cannot_inherit_saved_screen(self):
  ui=UI();attempt=pending('original');attempt['actor_key']='other-actor'
  ui.session_state['_juog_peri_save_attempt']=attempt
  with patch.object(recovery,'call',return_value=response('SAVED',[{'state':'SAVED','uuid':'original','version':2,'audit_verified':True}])):
   recovery.render(ui)
  self.assertEqual(attempt['status'],'uncertain');self.assertNotIn('peri_sent',ui.session_state)
 def test_identity_expiry_during_recovery_keeps_screen_blocked(self):
  ui=UI();ui.session_state['_juog_peri_save_attempt']=pending('original')
  with patch.object(recovery,'actor_key',side_effect=PermissionError('AUTH_EXPIRED')),patch.object(recovery,'call',return_value=response('SAVED',[{'state':'SAVED','uuid':'original','version':2,'audit_verified':True}])):
   recovery.render(ui)
  self.assertTrue(ui.session_state['_recovery_blocks_new']);self.assertNotIn('peri_sent',ui.session_state)
  self.assertEqual(ui.session_state['_juog_peri_save_attempt']['status'],'uncertain')
 def test_previous_cleanup_confirmation_not_overwritten(self):
  ui=UI();attempt=pending('original');attempt['status']='complete'
  ui.session_state.update(_juog_peri_save_attempt=attempt,peri_sent=True,peri_sent_registration_id='JUOG-901',peri_sent_version='2',peri_sent_draft_delete_failed=False)
  with patch.object(recovery,'call',return_value=response('SAVED',[{'state':'SAVED','uuid':'original','version':2,'audit_verified':True}])):
   recovery.render(ui)
  self.assertFalse(ui.session_state['peri_sent_draft_delete_failed'])

class RecoveryDiagnostics(unittest.TestCase):
 def test_safe_codes_without_server_detail(self):
  self.assertEqual(recovery._failure_code({'error':'AUTH_EXPIRED','detail':'private'}),'AUTH_EXPIRED')
  for reply in ({'error':'private-payload'}, {'error':['private']}, None, {'ok':True}):
   self.assertEqual(recovery._failure_code(reply),'RESULT_UNCONFIRMED')
 def test_failed_retry_stays_blocked_and_reports_expiry(self):
  ui=UI(['_recover_original'])
  with patch.object(recovery,'call',side_effect=[response('RETRY_ALLOWED',[{'state':'RETRY_ALLOWED','uuid':'original'}]),{'ok':False,'error':'AUTH_EXPIRED'},response('RETRY_ALLOWED',[{'state':'RETRY_ALLOWED','uuid':'original'}])]):
   recovery.render(ui)
  self.assertTrue(ui.session_state['_recovery_blocks_new'])
  self.assertFalse(any(k=='success' for k,_ in ui.messages))
  self.assertTrue(any('AUTH_EXPIRED' in text for _,text in ui.messages))

