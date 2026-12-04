"""Negative-only live expiry checks on pinned isolated fictional UAT. No ACL edits."""
import base64, hashlib, hmac, json, time, uuid, urllib.request
from pathlib import Path
config=json.loads(Path('/workspace/shared/juog-isolated-auth-test-config.json').read_text())
assert config['spreadsheetId']=='1XaLdVGN39skmXVhiyPN-uOb9B8zjo3rmbNgYZCndJRs'
assert config['notificationsDisabled'] is True
url='https://script.google.com/macros/s/AKfycbxrn_U2A4PXxyaNcf2eGpIdGrcaeYJ7tpV5O8WukUqunQSczMJ6tAmA8VvJaMKZBg3z/exec'
raw=json.dumps({'action':'get_sections','payload':{'registration_id':'JUOG-901','facility_code':'TEST01','crf_type':'perioperative_30d','visit':'30d'}},separators=(',',':'))
def b64(v): return base64.urlsafe_b64encode(v).decode().rstrip('=')
results=[]
for case,expected in [('expired_assertion','AUTH_EXPIRED'),('assertion_16_seconds','SESSION_INVALID'),('session_deadline_elapsed','SESSION_INVALID'),('session_duration_3601_seconds','SESSION_INVALID')]:
 now=int(time.time())
 c=dict(v=2,iss=config['bridgeIssuer'],aud=config['audience'],oidc_issuer=config['oidcIssuer'],sub='FICTIONAL_UAT_NEGATIVE_NO_ACCOUNT',iat=now,exp=now+15,request_hash=hashlib.sha256(raw.encode()).hexdigest(),session=dict(sid=uuid.uuid4().hex+uuid.uuid4().hex,jti=uuid.uuid4().hex,token_iat=now,deadline=now+3600,generation=config['sessionStoreGeneration']))
 if case=='expired_assertion': c.update(iat=now-30,exp=now-15)
 if case=='assertion_16_seconds': c['exp']=now+16
 if case=='session_deadline_elapsed': c['session'].update(token_iat=now-3601,deadline=now-1)
 if case=='session_duration_3601_seconds': c['session']['deadline']=now+3601
 encoded=b64(json.dumps(c,separators=(',',':')).encode())
 envelope={'request_json':raw,'identity_assertion':encoded+'.'+b64(hmac.new(config['signingKey'].encode(),encoded.encode(),hashlib.sha256).digest())}
 result={'case':case,'expected':expected,'started_unix':time.time(),'scope':'signed invalid-boundary request; not a real user session refresh test'}
 try:
  with urllib.request.urlopen(urllib.request.Request(url,data=json.dumps(envelope).encode(),headers={'Content-Type':'application/json'}),timeout=45) as response:
   body=json.loads(response.read().decode())
   result.update(http_status=response.status,response=body,check_pass=body=={'ok':False,'error':expected})
 except Exception as e: result.update(error_type=type(e).__name__,check_pass=False)
 result['elapsed_seconds']=round(time.time()-result['started_unix'],3)
 results.append(result)
 Path(__file__).with_name('auth_boundary_results.json').write_text(json.dumps(results,indent=2))
 print(json.dumps(result),flush=True)
