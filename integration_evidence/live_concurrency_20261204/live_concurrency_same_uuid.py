"""Two independent signed sessions, real simultaneous POSTs, fictional case only."""
import concurrent.futures, importlib.util, json, threading, uuid
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

def client(name):
    spec=importlib.util.spec_from_file_location(name,'live_replay_check.py')
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    module.OUTPUT=Path('live_concurrency_'+name+'.json')
    return module

a,b=client('a'),client('b')
assert a.sid!=b.sid
p=json.loads(Path('current_30d_v5_payload.json').read_text())
p['submission_id']=str(uuid.uuid4())
p['submitted_at']=datetime.now(ZoneInfo('Asia/Tokyo')).isoformat(timespec='seconds')
p['correction_reason']='完全架空UAT：独立2セッションから同一UUIDを同時送信。臨床値はVersion5から変更なし。'
request=dict(payload=p,expected_record_version=5,staged_save=True)
Path('live_concurrency_request.json').write_text(json.dumps(request,ensure_ascii=False,indent=2))
barrier=threading.Barrier(2)
def send(m,name):
    barrier.wait()
    m.call(name,'save_crf',request,uuid.uuid4().hex)
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    list(pool.map(lambda args:send(*args),[(a,'simultaneous_a'),(b,'simultaneous_b')]))
for i in range(6):
    responses=[r.get('response',{}) for m in (a,b) for r in m.results]
    if any(r.get('ok') is True and r.get('record_version')==6 and r.get('audit_verified') is True for r in responses):
        break
    if any(r.get('error') not in (None,'AUTH_EXPIRED','SAVE_PENDING','LOCK_TIMEOUT','TRANSACTION_UNCONFIRMED') for r in responses):
        break
    a.call('canonical_same_uuid_phase_'+str(i+1),'save_crf',request,uuid.uuid4().hex)
for m in (a,b):
    m.call('revoke_test_session','session_revoke',{},uuid.uuid4().hex)
Path('live_concurrency_results.json').write_text(json.dumps({'independent_sessions':True,'same_uuid':p['submission_id'],'requests':a.results+b.results},ensure_ascii=False,indent=2))
