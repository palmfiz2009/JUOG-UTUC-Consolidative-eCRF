"""Independent Sheet readback checks, not a simulated backend test."""
import json,hashlib,sys
from pathlib import Path
snapshot=sys.argv[1] if len(sys.argv)>1 else 'validation_tables_mid.json'
a=json.loads(Path(snapshot).read_text());a=a.get('tables',a)
b=json.loads(Path('validation_tables_before.json').read_text())
s=json.loads(Path('live_validation_summary.json').read_text())
def rows(t):return [dict(zip(a[t][0],r)) for r in a[t][1:]]
ops=[dict(json.loads(r['event_json']),_digest=r['digest']) for r in rows('R1_Operations')]
operation_hashes_valid=all(hashlib.sha256(r['event_json'].encode()).hexdigest()==r['digest'] for r in rows('R1_Operations'))
def normalized(row,width):return (row+['']*width)[:width]
base_unchanged={k:[normalized(r,len(v[0])) for r in a[k][:len(v)]]==[normalized(r,len(v[0])) for r in v] for k,v in b.items()}
checks=[]
for case in s:
 visit=case['visit'];positive=case.get('positive') or {};uid=positive.get('uuid')
 table='CRF_30d' if visit=='30d' else 'CRF_90d' if visit=='90d' else 'CRF_Followup'
 negids=[x['uuid'] for x in case['negative']]
 stored=[r for r in rows(table) if r.get('submission_id')==uid]
 audit=[r for r in rows('CRFSubmissionAudit') if r.get('submission_id')==uid]
 events=[r for r in ops if r.get('uuid')==uid]
 c=dict(visit=visit,negative_cases=len(negids),all_four_rejected=len(negids)==4 and all(x['passed'] for x in case['negative']),negative_business_rows_zero=all(not any(n in json.dumps(v) for n in negids) for v in a.values()),receipt_verified=positive.get('complete') is True,one_crf=len(stored)==1,one_audit=len(audit)==1,one_intent=sum(x.get('kind')=='INTENT' for x in events)==1,one_commit=sum(x.get('kind')=='COMMIT' for x in events)==1,old_rows_unchanged=all(base_unchanged.values()))
 if stored and positive:
  c['payload_exact']=json.loads(stored[0]['payload_json'])==positive['payload']
  c['version_increment']=stored[0]['record_version']==case['expected_version']+1
  c['audit_matches']=len(audit)==1 and all(audit[0].get(k)==stored[0].get(k) for k in ['record_key','record_version','submission_id','registration_id','facility_code'])
 c['operation_hashes_valid']=operation_hashes_valid
 c['identity_bound_actor']=len(events)==2 and all(e.get('actor')=='UAT_TEST01_PI_01' for e in events)
 c['passed']=all(v is True for k,v in c.items() if k not in ['visit','negative_cases'])
 checks.append(c)
result=dict(baseline_unchanged=base_unchanged,checks=checks)
Path('live_validation_checks.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
for c in checks:print(c['visit'],c['passed'],[k for k,v in c.items() if v is False])
