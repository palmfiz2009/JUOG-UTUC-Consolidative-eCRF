import json,uuid
from pathlib import Path
import live_replay_check as live
live.OUTPUT=Path('live_existing_uuid_resend_results.json')
payload=json.loads(Path('existing_30d_v2_payload.json').read_text())
assert payload['submission_id']=='af16acfd-e8aa-4d56-87ef-926b42a20af1'
request=dict(payload=payload,expected_record_version=1,staged_save=True)
live.call('same_uuid_exact_payload_resend','save_crf',request,uuid.uuid4().hex)
if live.results[-1].get('response',{}).get('error')=='AUTH_EXPIRED':
 live.call('fresh_assertion_same_uuid_retry','save_crf',request,uuid.uuid4().hex)
live.call('revoke_test_session','session_revoke',{},uuid.uuid4().hex)
