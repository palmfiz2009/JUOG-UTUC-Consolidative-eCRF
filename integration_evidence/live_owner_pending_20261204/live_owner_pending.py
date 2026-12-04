"""Actual secondary identity cannot read owner's draft or recover owner's pending save.
Dedicated signed bridge sessions; native Google identity evidence is stored separately.
"""
import copy,json,time,uuid
from pathlib import Path
import live_replay_check as live
live.PRECONNECT=True;live.OUTPUT=Path('live_owner_pending_results.json')
primary=dict(principal=live.p,sid=live.sid,started=live.started)
secondary=dict(principal=json.loads(Path('/workspace/shared/juog-secondary-principal.json').read_text()),sid=uuid.uuid4().hex+uuid.uuid4().hex,started=int(time.time()))
def req(actor,label,action,payload):
 ctx=primary if actor=='owner' else secondary
 live.p=ctx['principal'];live.sid=ctx['sid'];live.started=ctx['started']
 response={}
 for retry in range(4):
  live.call(actor+'_'+label+'_'+str(retry),action,payload,uuid.uuid4().hex)
  response=live.results[-1].get('response',{})
  if live.results[-1].get('error_type'):continue
  if response.get('error') not in ['AUTH_EXPIRED','LOCK_TIMEOUT']:return response
 return response
s=next(x for x in json.loads(Path('live_validation_summary.json').read_text()) if x['visit']=='24m')
version=s['expected_version']+1
q=dict(registration_id='JUOG-901',facility_code='TEST01',crf_type='followup',visit='24m')
marker='完全架空UAT：本人専用下書き・未確定保存の他人拒否を実測'
section=dict(q,section='1',data={'fu_correction_reason':{'type':'value','value':marker}},operation_id=uuid.uuid4().hex,expected_revision=0,record_version=version)
payload=copy.deepcopy(s['positive']['payload']);payload['submission_id']=str(uuid.uuid4());payload['correction_reason']=marker
frozen=dict(query=q,section=section,payload=payload,expected_version=version)
Path('live_owner_pending_request.json').write_text(json.dumps(frozen,ensure_ascii=False,indent=2))
checks={}
def check(k,good):
 checks[k]=bool(good);Path('live_owner_pending_checks.json').write_text(json.dumps(checks,indent=2))
 if not good:raise RuntimeError('Unresolved live ownership check: '+k)
try:
 r=req('owner','current_sections','get_sections',q);check('owner_baseline_empty',r.get('ok') is True and r.get('record_version')==version and r.get('sections')=={})
 r=req('owner','save_owned_section','save_section',section);check('owned_section_saved',r.get('ok') is True)
 r=req('owner','read_owned_section','get_sections',q);check('owned_section_readback',r.get('ok') is True and r.get('sections',{}).get('1',{}).get('data')==section['data'])
 for action in ['get_sections','get_draft','read_crf']:
  r=req('secondary','other_'+action,action,q);check('secondary_'+action+'_denied',r.get('ok') is False and r.get('error')=='SUBJECT_FORBIDDEN')
 save=dict(payload=payload,expected_record_version=version,staged_save=True)
 r=req('owner','start_pending','save_crf',save)
 status=req('owner','verify_pending','request_status',dict(q,submission_id=payload['submission_id']))
 check('actual_pending_verified',status.get('ok') is True and status.get('state')=='UNCONFIRMED')
 for action in ['request_status','recovery_status','recovery_retry']:
  r=req('secondary','other_'+action,action,dict(q,submission_id=payload['submission_id']))
  check('secondary_'+action+'_denied',r.get('ok') is False and r.get('error')=='SUBJECT_FORBIDDEN')
 for phase in range(6):
  r=req('owner','finish_same_uuid_'+str(phase),'save_crf',save)
  if r.get('ok') is True:break
  if r.get('error') not in ['SAVE_PENDING','AUTH_EXPIRED','LOCK_TIMEOUT','TRANSACTION_UNCONFIRMED']:break
 check('owner_recovered_same_uuid',r.get('ok') is True and r.get('record_version')==version+1 and r.get('audit_verified') is True and r.get('submission_id')==payload['submission_id'])
 r=req('owner','saved_draft_excluded','get_sections',q)
 check('old_draft_excluded',r.get('ok') is True and r.get('record_version')==version+1 and r.get('sections')=={})
finally:
 for actor in ['owner','secondary']:
  r=req(actor,'revoke','session_revoke',{})
  checks[actor+'_session_revoked']=r.get('revoked') is True
 Path('live_owner_pending_checks.json').write_text(json.dumps(checks,indent=2))
