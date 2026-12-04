"""Real isolated GAS ACL checks for the natively verified secondary test principal.
No assertion, signing key, or raw Google subject is written to evidence.
"""
import json,sys,uuid
from pathlib import Path
import live_replay_check as live
live.p=json.loads(Path('/workspace/shared/juog-secondary-principal.json').read_text())
live.PRECONNECT=True
stage=sys.argv[1]
live.OUTPUT=Path('live_secondary_'+stage+'.json')
queries=[('context','ui_context',{})]
if stage=='owner_denial':
 q=dict(registration_id='JUOG-901',facility_code='TEST01',crf_type='perioperative_30d',visit='30d')
 queries=[('other_case_read','read_crf',q),('other_sections','get_sections',q),('other_recovery','recovery_status',q),('other_pending','request_status',dict(q,submission_id='515226af-3403-4b5a-a5a1-50638f6526ef'))]
for name,action,payload in queries:
 for retry in range(3):
  live.call(stage+'_'+name+'_'+str(retry),action,payload,uuid.uuid4().hex)
  if live.results[-1].get('response',{}).get('error') not in ('AUTH_EXPIRED','LOCK_TIMEOUT'):break
for retry in range(3):
 live.call(stage+'_revoke_'+str(retry),'session_revoke',{},uuid.uuid4().hex)
 if live.results[-1].get('response',{}).get('revoked') is True:break
