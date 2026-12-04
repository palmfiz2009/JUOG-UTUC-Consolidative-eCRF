"""Live negative/positive validation at every CRF visit in the isolated workbook."""
import copy,json,uuid
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import live_replay_check as live

live.PRECONNECT=True
live.OUTPUT=Path('live_validation_raw.json')
cases=json.loads(Path('validation_cases_baseline.json').read_text())
source=next(x for x in cases if x['visit']=='30d')
source_version=source['version'];source_uuid=source['payload']['submission_id']
summary=[]

def checkpoint():
 Path('live_validation_summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))

def request(label,payload,version):
 for retry in range(3):
  live.call(label+('_fresh_retry_'+str(retry) if retry else ''),'save_crf',dict(payload=payload,expected_record_version=version,staged_save=True),uuid.uuid4().hex)
  response=live.results[-1].get('response',{})
  if response.get('error') not in ['AUTH_EXPIRED','LOCK_TIMEOUT']:return response
 return response

try:
 for case in cases:
  visit=case['visit'];base=copy.deepcopy(case['payload'])
  base['submitted_at']=datetime.now(ZoneInfo('Asia/Tokyo')).isoformat(timespec='seconds')
  base['submission_kind']='訂正報告'
  base['correction_reason']='完全架空UAT：'+visit+'の不正入力拒否後、元の正常な臨床値で保存する試験。'
  if visit!='30d':
   base['data']['source_30d_linked']=True
   base['data']['source_30d_record_version']=source_version
   base['data']['source_30d_submission_id']=source_uuid
  row=dict(visit=visit,expected_version=case['version'],negative=[],positive=None)
  summary.append(row);checkpoint()
  date_key='day30_visit_date' if visit=='30d' else 'visit_date'
  for kind in ['missing_required','future_date','direct_identifier','reference_mismatch']:
   p=copy.deepcopy(base);p['submission_id']=str(uuid.uuid4())
   if kind=='missing_required':p['data'][date_key]=None;expected={'CLINICAL_VALIDATION_FAILED'}
   elif kind=='future_date':p['data'][date_key]='2099-01-01';expected={'CLINICAL_VALIDATION_FAILED'}
   elif kind=='direct_identifier':p['patient_name']='FICTIONAL_UAT_IDENTIFIER';expected={'DIRECT_IDENTIFIER_NOT_ALLOWED'}
   elif visit=='30d':p['record_key']='JUOG-902|perioperative_30d|30d';expected={'SUBMISSION_METADATA_INVALID','RECORD_KEY_MISMATCH'}
   else:p['data']['source_30d_record_version']=source_version-1;expected={'SOURCE_CRF_UPDATED'}
   response=request(visit+'_'+kind,p,case['version'])
   row['negative'].append(dict(case=kind,uuid=p['submission_id'],expected_errors=sorted(expected),response=response,passed=response.get('ok') is False and response.get('error') in expected))
   checkpoint()
   if not row['negative'][-1]['passed']:raise RuntimeError('Unresolved negative result: '+visit+' '+kind)
  good=copy.deepcopy(base);good['submission_id']=str(uuid.uuid4())
  row['positive']=dict(uuid=good['submission_id'],payload=good,complete=False);checkpoint()
  for phase in range(6):
   response=request(visit+'_valid_phase_'+str(phase+1),good,case['version'])
   row['positive']['response']=response
   row['positive']['complete']=response.get('ok') is True and response.get('record_version')==case['version']+1 and response.get('audit_verified') is True
   checkpoint()
   if row['positive']['complete']:break
   if response.get('error') not in ['AUTH_EXPIRED','SAVE_PENDING','LOCK_TIMEOUT','TRANSACTION_UNCONFIRMED']:break
  if not row['positive']['complete']:raise RuntimeError('Unresolved positive save: '+visit)
  if visit=='30d':source_version=case['version']+1;source_uuid=good['submission_id']
finally:
 live.call('revoke_validation_test_session','session_revoke',{},uuid.uuid4().hex)
