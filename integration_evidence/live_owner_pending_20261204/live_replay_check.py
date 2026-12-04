"""Real isolated endpoint replay checks; no credential values in evidence."""
import base64, hashlib, hmac, http.client, json, time, urllib.request, urllib.parse, uuid
from pathlib import Path
c=json.loads(Path('/workspace/shared/juog-isolated-auth-test-config.json').read_text())
p=json.loads(Path('/workspace/shared/juog-isolated-auth-test-principal.json').read_text())
assert c['spreadsheetId']=='1XaLdVGN39skmXVhiyPN-uOb9B8zjo3rmbNgYZCndJRs' and c['notificationsDisabled'] is True
url='https://script.google.com/macros/s/AKfycbxrn_U2A4PXxyaNcf2eGpIdGrcaeYJ7tpV5O8WukUqunQSczMJ6tAmA8VvJaMKZBg3z/exec'
started=int(time.time());sid=uuid.uuid4().hex+uuid.uuid4().hex;jti=uuid.uuid4().hex
results=[]
OUTPUT=Path('live_replay_results.json')
PRECONNECT=False
def b64(x):return base64.urlsafe_b64encode(x).decode().rstrip('=')
def call(label, action, payload, nonce):
 conn=None
 if PRECONNECT:
  # Keep the configured outbound proxy. Establish TLS before minting the
  # unchanged 15-second assertion, rather than consuming its life in setup.
  proxy=urllib.parse.urlsplit(urllib.request.getproxies()['https'])
  assert proxy.scheme=='http'
  conn=http.client.HTTPSConnection(proxy.hostname,proxy.port or 80,timeout=55)
  headers={}
  if proxy.username:
   credential=urllib.parse.unquote(proxy.username)+':'+urllib.parse.unquote(proxy.password or '')
   headers['Proxy-Authorization']='Basic '+base64.b64encode(credential.encode()).decode()
  conn.set_tunnel('script.google.com',443,headers=headers)
  conn.connect()
 now=int(time.time());request=json.dumps(dict(action=action,payload=payload),separators=(',',':'))
 claim=dict(v=2,iss=c['bridgeIssuer'],aud=c['audience'],oidc_issuer=p['issuer'],sub=p['subject'],iat=now,exp=now+15,request_hash=hashlib.sha256(request.encode()).hexdigest(),session=dict(sid=sid,jti=nonce,token_iat=started,deadline=started+3600,generation=c['sessionStoreGeneration']))
 encoded=b64(json.dumps(claim,separators=(',',':')).encode());assertion=encoded+'.'+b64(hmac.new(c['signingKey'].encode(),encoded.encode(),hashlib.sha256).digest())
 start=time.time()
 try:
  data=json.dumps(dict(request_json=request,identity_assertion=assertion)).encode()
  if conn:
   conn.request('POST',urllib.parse.urlsplit(url).path,body=data,headers={'Content-Type':'application/json'})
   response=conn.getresponse();redirect=response.getheader('Location');status=response.status;raw=response.read();conn.close()
   if status in (301,302,303) and redirect:
    with urllib.request.urlopen(redirect,timeout=55) as r:raw=r.read();status=r.status
   body=json.loads(raw.decode())
  else:
   with urllib.request.urlopen(urllib.request.Request(url,data=data,headers={'Content-Type':'application/json'}),timeout=55) as r:body=json.loads(r.read().decode());status=r.status
  result=dict(label=label,http_status=status,response=body)
 except Exception as e:result=dict(label=label,error_type=type(e).__name__)
 result.update(started_unix=start,elapsed_seconds=round(time.time()-start,3),request_without_credentials=json.loads(request))
 results.append(result);OUTPUT.write_text(json.dumps(results,ensure_ascii=False,indent=2));print(json.dumps(result,ensure_ascii=False),flush=True)
q=dict(registration_id='JUOG-901',facility_code='TEST01',crf_type='perioperative_30d',visit='30d',submission_id='af16acfd-e8aa-4d56-87ef-926b42a20af1')
if __name__=='__main__':
 call('fresh_jti_existing_uuid','request_status',q,jti)
 call('used_jti_fresh_assertion_same_uuid','request_status',q,jti)
 call('new_jti_same_uuid','request_status',q,uuid.uuid4().hex)
 call('revoke_test_session','session_revoke',{},uuid.uuid4().hex)
