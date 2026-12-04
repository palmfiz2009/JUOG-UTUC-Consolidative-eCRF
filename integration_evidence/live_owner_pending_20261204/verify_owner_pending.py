import json,hashlib
from pathlib import Path
before=json.loads(Path('validation_tables_final.json').read_text())['tables']
after=json.loads(Path('owner_tables_after.json').read_text())['tables']
intermediate=json.loads(Path('owner_pending_intermediate.json').read_text())['tables']
req=json.loads(Path('live_owner_pending_request.json').read_text());uid=req['payload']['submission_id']
runtime=json.loads(Path('live_owner_pending_checks.json').read_text())
def records(t):return [dict(zip(after[t][0],r)) for r in after[t][1:]]
def normalize(r,w):return (r+['']*w)[:w]
required_runtime={'owner_baseline_empty','owned_section_saved','owned_section_readback','secondary_get_sections_denied','secondary_get_draft_denied','secondary_read_crf_denied','actual_pending_verified','secondary_request_status_denied','secondary_recovery_status_denied','secondary_recovery_retry_denied','owner_recovered_same_uuid','old_draft_excluded','owner_session_revoked','secondary_session_revoked'}
checks={'live_request_checks':required_runtime.issubset(runtime) and all(runtime.values())}
for t,b in before.items():
 checks[t+'_old_rows_unchanged']=[normalize(r,len(b[0])) for r in after[t][:len(b)]]==[normalize(r,len(b[0])) for r in b]
 expected=1 if t in ['CRF_Followup','CRFSubmissionAudit'] else 2 if t=='R1_Operations' else 0
 checks[t+'_expected_delta']=len(after[t])-len(b)==expected
body=[r for r in records('CRF_Followup') if r['submission_id']==uid]
audit=[r for r in records('CRFSubmissionAudit') if r['submission_id']==uid]
events=[json.loads(r['event_json']) for r in records('R1_Operations') if json.loads(r['event_json']).get('uuid')==uid]
checks['one_exact_payload']=len(body)==1 and json.loads(body[0]['payload_json'])==req['payload']
checks['version_increment']=len(body)==1 and body[0]['record_version']==req['expected_version']+1
checks['one_matching_audit']=len(audit)==1 and len(body)==1 and all(audit[0][k]==body[0][k] for k in ['submission_id','record_key','record_version','registration_id','facility_code'])
checks['one_intent_one_commit']=sorted(e['kind'] for e in events)==['COMMIT','INTENT']
checks['owner_actor_only']=len(events)==2 and all(e['actor']=='UAT_TEST01_PI_01' for e in events)
checks['all_operation_hashes']=all(hashlib.sha256(r['event_json'].encode()).hexdigest()==r['digest'] for r in records('R1_Operations'))
mid=[json.loads(r[1]) for r in intermediate['R1_Operations'][1:] if json.loads(r[1]).get('uuid')==uid]
checks['actual_uncommitted_intent_snapshot']=len(mid)==1 and mid[0]['kind']=='INTENT' and not any(r[2]==uid for r in intermediate['CRF_Followup'][1:]) and not any(r[4]==uid for r in intermediate['CRFSubmissionAudit'][1:])
draft_before=json.loads(Path('owner_draft_before.json').read_text())['rows'];draft_after=after['R1_DraftEvents']
checks['old_draft_rows_unchanged']=draft_after[:len(draft_before)]==draft_before
checks['one_draft_event']=len(draft_after)==len(draft_before)+1
new=json.loads(draft_after[-1][0]);checks['owned_draft_exact']=new.get('operation_id')==req['section']['operation_id'] and new.get('data')==req['section']['data'] and new.get('actor')=='UAT_TEST01_PI_01'
checks['all_draft_hashes']=all(hashlib.sha256(r[0].encode()).hexdigest()==r[1] for r in draft_after[1:])
result={'uuid':uid,'checks':checks,'passed':all(checks.values()),'limitations':['Backend owner guards exercised through dedicated signed bridge sessions bound to natively verified Google identities; native secondary login rejection is separate live UI evidence.','No general claim that all browser network failures or all visit-specific draft restoration cases passed.']}
Path('owner_pending_verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2));print('passed',result['passed']);print([k for k,v in checks.items() if not v])
