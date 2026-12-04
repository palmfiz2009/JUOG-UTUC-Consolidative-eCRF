import json,uuid
from pathlib import Path
import live_replay_check as live
live.PRECONNECT=True
live.OUTPUT=Path('live_concurrency_finish_results.json')
request=json.loads(Path('live_concurrency_request.json').read_text())
assert request['payload']['submission_id']=='515226af-3403-4b5a-a5a1-50638f6526ef'
for attempt in range(3):
 live.call('tls_ready_same_uuid_phase_'+str(attempt+1),'save_crf',request,uuid.uuid4().hex)
 response=live.results[-1].get('response',{})
 if response.get('ok') is True and response.get('audit_verified') is True:break
 if response.get('error') not in ('AUTH_EXPIRED','SAVE_PENDING','LOCK_TIMEOUT','TRANSACTION_UNCONFIRMED'):break
live.call('revoke_test_session','session_revoke',{},uuid.uuid4().hex)
