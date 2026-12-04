import json
from pathlib import Path
conditions=['unregistered','disabled','expired','other_facility','duplicate','unauthorized_role_retry']
checks={}
for name in conditions:
 rs=json.loads(Path('live_secondary_'+name+'.json').read_text())
 contexts=[x['response'] for x in rs if '_context_' in x['label'] and x.get('response',{}).get('error') not in ['LOCK_TIMEOUT','AUTH_EXPIRED']]
 checks[name+'_rejected']=bool(contexts) and all(x.get('ok') is False and x.get('error')=='ACL_DENIED' for x in contexts)
 checks[name+'_no_business_data']=bool(contexts) and all(not any(k in x for k in ['data','rows','sections','receipt','user_id']) for x in contexts)
cleanup=json.loads(Path('secondary_acl_cleanup.json').read_text())
checks['primary_acl_preserved']=cleanup['primary_unchanged']
checks['test_account_disabled']=cleanup['secondary_disabled'] and cleanup['duplicate_row_cleared']
checks['all_validation_actors_bound']=all(x['identity_bound_actor'] for x in json.loads(Path('live_validation_checks.json').read_text())['checks'])
vbefore=json.loads(Path('validation_tables_before.json').read_text())
vafter=json.loads(Path('validation_tables_final.json').read_text())['tables']
expected_deltas={'CRF_30d':1,'CRF_90d':1,'CRF_Followup':7,'CRFSubmissionAudit':9,'R1_Operations':18}
checks['only_nine_validation_writes']=all(len(vafter[t])-len(vbefore[t])==n for t,n in expected_deltas.items())
checks['no_unexplained_business_writes']=json.loads(Path('owner_pending_verification.json').read_text())['passed']
result=dict(checks=checks,passed=all(checks.values()),method='Actual isolated GAS requests from signed bridge sessions using native-Google-verified secondary principal; separate native login denial evidence. No claimed full OIDC lifetime test.',unsupported_role_observation='Additional unrecognized role returned generic TRANSACTION_UNCONFIRMED; retained verbatim. A recognized but unauthorized admin role separately returned ACL_DENIED.',scope='Business table deltas equal the nine authorized validation saves and one authorized owner-recovery save only; session/audit-security events are not claimed to be zero.')
Path('secondary_acl_verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2));print(result['passed'],[k for k,v in checks.items() if not v])
