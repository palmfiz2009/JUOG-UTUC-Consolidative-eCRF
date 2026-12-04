import json
from pathlib import Path
before=json.loads(Path('owner_tables_after.json').read_text())['tables'];after=json.loads(Path('reason_tables_after.json').read_text())['tables']
raw=json.loads(Path('live_30d_reason_boundary.json').read_text());negative=next(x for x in raw if x['label'].startswith('30d_blank_reason') and x.get('response',{}).get('error')=='CLINICAL_VALIDATION_FAILED')
neguid=negative['request_without_credentials']['payload']['payload']['submission_id']
old=json.loads(Path('existing_30d_v2_payload.json').read_text());uid=old['submission_id']
def rows(t):return [dict(zip(after[t][0],r)) for r in after[t][1:]]
body=[r for r in rows('CRF_30d') if r['submission_id']==uid]
audit=[r for r in rows('CRFSubmissionAudit') if r['submission_id']==uid]
events=[json.loads(r['event_json']) for r in rows('R1_Operations') if json.loads(r['event_json']).get('uuid')==uid]
receipts=json.loads(Path('live_existing_uuid_resend_results.json').read_text())
checks={'sole_missing_field_is_reason':negative['response']['validation']['missing']==['訂正理由'] and negative['response']['validation']['errors']==[], 'negative_uuid_no_business_rows':all(neguid not in json.dumps(v) for v in after.values()),'all_business_tables_unchanged':all(v==before[t] for t,v in after.items()),'version2_exact_stored_payload':len(body)==1 and body[0]['record_version']==2 and json.loads(body[0]['payload_json'])==old,'nonempty_original_reason':bool(old['correction_reason'].strip()),'one_version2_audit':len(audit)==1 and audit[0]['record_version']==2,'expected_version1_intent_commit':len(events)==2 and sorted(x['kind'] for x in events)==['COMMIT','INTENT'] and all(x['expected']==1 for x in events),'historical_live_receipt_verified':any(x.get('response',{}).get('ok') is True and x['response'].get('submission_id')==uid and x['response'].get('record_version')==2 and x['response'].get('audit_verified') is True for x in receipts),'version1_unchanged_during_current_measurements':json.loads(Path('live_validation_checks.json').read_text())['baseline_unchanged']['CRF_30d'] and all(v==before[t] for t,v in after.items())}
result={'checks':checks,'passed':all(checks.values()),'interpretation':'Reuses actual historical Version2 receipt, stored payload and expected1 INTENT/COMMIT; the new live test isolates blank correction reason as the sole validation failure. No repeated historical Version2 save or fabricated first-version event. Earlier Version1 remains unchanged in observed snapshots, whose baseline includes full payload_json.'}
Path('30d_v2_reuse_verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2));print(result['passed'],[k for k,v in checks.items() if not v])
