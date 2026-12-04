"""Actual blank correction-reason rejection on otherwise valid fictional CRF."""
import copy,json,uuid
from pathlib import Path
import live_replay_check as live
live.PRECONNECT=True;live.OUTPUT=Path('live_30d_reason_boundary.json')
s=next(x for x in json.loads(Path('live_validation_summary.json').read_text()) if x['visit']=='30d')
p=copy.deepcopy(s['positive']['payload']);p['submission_id']=str(uuid.uuid4());p['correction_reason']=''
for retry in range(4):
 live.call('30d_blank_reason_'+str(retry),'save_crf',dict(payload=p,expected_record_version=s['expected_version']+1,staged_save=True),uuid.uuid4().hex)
 r=live.results[-1].get('response',{})
 if r.get('error') not in ['AUTH_EXPIRED','LOCK_TIMEOUT']:break
for retry in range(3):
 live.call('30d_reason_revoke_'+str(retry),'session_revoke',{},uuid.uuid4().hex)
 if live.results[-1].get('response',{}).get('revoked') is True:break
