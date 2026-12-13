/* Full PR15 GAS + actual auth/session verifier. Google services are in-memory;
 * all values fictional. No network, no credentials, no external writes. */
const fs=require('fs'),vm=require('vm'),crypto=require('crypto'),assert=require('assert/strict'),path=require('path');
const root=path.resolve(__dirname,'..');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const copy=x=>JSON.parse(JSON.stringify(x));
const files=['05_registry_google_apps_script.gs','isolated_auth_bridge.gs','isolated_session_store.gs','isolated_crf_endpoint.gs','isolated_recovery.gs','clinical_contract_generated.gs','clinical_validation.gs','autosave_sections_generated.gs','isolated_autosave.gs'];
function fixture(){
 let now=Date.parse('2026-11-16T00:00:00Z'),locked=false,drop='',expireOn='',nextJti=0;
 const props={},tables={},metrics={opens:0,reads:{},lookups:{}};
 class Sheet{
  constructor(name,rows){this.name=name;this.rows=copy(rows);}
  getDataRange(){metrics.reads[this.name]=(metrics.reads[this.name]||0)+1;return {getValues:()=>{const width=this.getLastColumn();return copy(this.rows.map(r=>Array.from({length:width},(_,i)=>r[i]??'')))}}};
  getLastColumn(){return Math.max(0,...this.rows.map(r=>r.length))}
  getLastRow(){return this.rows.length}
  getRange(r,c,n=1,m=1){return {getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>this.rows[r-1+i]?.[c-1+j]??'')),setValues:values=>{values.forEach((line,i)=>line.forEach((v,j)=>{this.rows[r-1+i]??=[];this.rows[r-1+i][c-1+j]=v;}));},setValue:v=>{this.rows[r-1]??=[];this.rows[r-1][c-1]=v;}}}
  appendRow(r){if(drop!==this.name)this.rows.push(copy(r));if(expireOn===this.name)now+=16000;}
  deleteRow(n){if(drop!==this.name)this.rows.splice(n-1,1)}
  setFrozenRows(){}
  getProtections(){return [{isWarningOnly:()=>false,canDomainEdit:()=>false,getUnprotectedRanges:()=>[]}]}
 }
 const ss={getId:()=>c.spreadsheetId,getName:()=> 'TEST_OFFLINE',getSheetByName:n=>{metrics.lookups[n]=(metrics.lookups[n]||0)+1;return tables[n]||null},insertSheet:()=>{throw Error('UNEXPECTED_CREATION')}};
 const x={Date:class extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}},
  ScriptApp:{getScriptId:()=>c.scriptId},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]??null,setProperty:(k,v)=>props[k]=v})},
  LockService:{getScriptLock:()=>({tryLock:ms=>{metrics.lockWait=ms;if(locked){now+=ms;return false;}locked=true;return true},releaseLock:()=>locked=false})},
  SpreadsheetApp:{ProtectionType:{SHEET:'SHEET'},openById:id=>{metrics.opens++;assert.equal(id,c.spreadsheetId);return ss},flush:()=>{}},
  Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,s)=>[...crypto.createHash('sha256').update(s).digest()],computeHmacSha256Signature:(s,k)=>[...crypto.createHmac('sha256',k).update(s).digest()],base64DecodeWebSafe:s=>[...Buffer.from(s,'base64url')],base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),newBlob:b=>({getDataAsString:()=>Buffer.from(b).toString()}),getUuid:()=>crypto.randomUUID(),formatDate:(d,tz,format)=>format==='yyyy-MM-dd'?new Date(d).toISOString().slice(0,10):new Date(d).toISOString()},
  console};
 const c={enabled:true,stage:'PR15_ISOLATED_CRFS',scriptId:'1_oVuL1i6Kmyu5egp-iDHIku-nN5JxoQ1ySPSluAsNc2gCFXGvBSJGDAR',spreadsheetId:'1XaLdVGN39skmXVhiyPN-uOb9B8zjo3rmbNgYZCndJRs',notificationsDisabled:true,sessionPolicy:'isolated_gas_session_b2',sessionStoreApproved:true,sessionStoreGeneration:'OFFLINE_ONLY',bridgeIssuer:'JUOG_PR15_FIXTURE',audience:'JUOG_PR15_GAS',oidcIssuer:'https://accounts.google.com',signingKey:'fictional-offline-key-not-a-credential',qaRef:'OFFLINE_TEST_NOT_APPROVAL',piRef:'OFFLINE_TEST_NOT_APPROVAL',singleWriterRef:'OFFLINE_TEST_NOT_APPROVAL',backupRef:'OFFLINE_TEST_NOT_APPROVAL',b2PolicyRef:'OFFLINE_TEST_NOT_APPROVAL'};
 vm.createContext(x);for(const f of files)vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),x,{filename:f});
 const add=(name,rows)=>tables[name]=new Sheet(name,rows);
 for(const [name,headers] of [['Registry','REGISTRY_HEADERS'],['CRF_30d','CRF_BASE_HEADERS'],['CRF_90d','CRF_BASE_HEADERS'],['CRF_Followup','CRF_BASE_HEADERS'],['CRFSubmissionAudit','CRF_AUDIT_HEADERS'],['CRF_Drafts','CRF_DRAFT_HEADERS']])add(name,[vm.runInContext(headers,x)]);
 const row=(name,obj)=>tables[name].appendRow(tables[name].rows[0].map(k=>obj[k]??''));
 row('Registry',{registration_id:'JUOG-901',facility_code:'TEST01',facility_name:'FICTIONAL',status:'ACTIVE',registered_at:'2026-01-01',consent_date:'2026-01-01'});
 add('V3_Users',[['issuer','subject','user_id','enabled','role','facility_ids_json','valid_until'],[c.oidcIssuer,'fictional-sub','fictional-user',true,'facility','["TEST01"]','2026-12-01']]);
 add('V3_SessionEvents',[['sequence','event_json','chain_sha256']]);
 add('R1_CaseOwners',[['registration_id','facility_code','user_id','enabled'],['JUOG-901','TEST01','fictional-user',true]]);
 add('R1_Operations',[['sequence','event_json','digest']]);add('R1_DraftOwners',[['draft_key','user_id']]);add('R1_DraftEvents',[['event_json','digest']]);
 props.SPREADSHEET_ID=c.spreadsheetId;props['JUOG_B2_HEAD_'+c.spreadsheetId]='0:'+hash('JUOG-B2|'+c.spreadsheetId+'|'+c.sessionStoreGeneration);
 const origin=Math.floor(now/1000);
 function envelope(action,payload,changes={}){
  const request_json=JSON.stringify({action,payload}),time=Math.floor(now/1000);
  const claims={v:2,iss:c.bridgeIssuer,aud:c.audience,oidc_issuer:c.oidcIssuer,sub:'fictional-sub',iat:time,exp:Math.min(time+15,origin+3600),request_hash:hash(request_json),session:{sid:hash('offline-session'),jti:hash(String(++nextJti)).slice(0,32),generation:c.sessionStoreGeneration,token_iat:origin,deadline:origin+3600},...changes};
  const data=Buffer.from(JSON.stringify(claims)).toString('base64url');
  return {request_json,identity_assertion:data+'.'+crypto.createHmac('sha256',c.signingKey).update(data).digest('base64url')};
 }
 const call=(a,p={})=>copy(x.juogPr15Entry_(envelope(a,p),c));
 const clinicalFixtures=JSON.parse(fs.readFileSync(path.join(root,'clinical_contract/valid_fixtures.json'),'utf8'));
 const payload=(type='perioperative_30d',visit='30d',uuid='offline-v1')=>{const p=copy(clinicalFixtures[type]);p.visit=visit;if(type==='followup')p.data.visit_month=visit.replace('m','ヶ月')+(visit==='24m'?'（終了）':'');p.record_key=['JUOG-901',type,visit].join('|');p.submission_id=uuid;return p;};

 const save=(p,expected=0)=>call('save_crf',{payload:p,expected_record_version:expected});
 return {x,c,tables,props,metrics,call,save,payload,envelope,row,add,now:()=>now,drop:n=>drop=n,expireOn:n=>expireOn=n,advance:ms=>now+=ms,lock:v=>locked=v};
}
const tests=[];function test(name,fn){const f=fixture();fn(f);tests.push(name);console.log('PASS '+name)}
test('request-local sheet handles retain fresh cells and miss checks',f=>{
 let lookups=0;const raw={getId:()=> 'fixture',getName:()=> 'fixture',getSheetByName:n=>{lookups++;return f.tables[n]||null}};
 const ss=f.x.pr15WorkbookHandles_(raw),a=ss.getSheetByName('V3_Users');
 assert.equal(ss.getSheetByName('V3_Users'),a);assert.equal(lookups,1);
 a.rows[1][3]=false;
 assert.equal(ss.getSheetByName('V3_Users').getDataRange().getValues()[1][3],false);
 assert.equal(ss.getSheetByName('missing'),null);assert.equal(ss.getSheetByName('missing'),null);
 assert.equal(lookups,3);
 const next=f.x.pr15WorkbookHandles_(raw);next.getSheetByName('V3_Users');assert.equal(lookups,4);
});
test('full save resolves each sheet once but authorization reads stay live',f=>{
 const baseline=fixture();baseline.x.pr15WorkbookHandles_=raw=>raw;
 assert.equal(baseline.save(baseline.payload()).ok,true);
 assert.equal(f.save(f.payload()).ok,true);
 assert.ok(Object.values(f.metrics.lookups).every(n=>n===1));
 assert.deepEqual(f.metrics.reads,baseline.metrics.reads);
 const count=m=>Object.values(m.lookups).reduce((a,b)=>a+b,0);
 assert.ok(count(f.metrics)<count(baseline.metrics));
 console.log('HANDLE_LOOKUPS '+JSON.stringify({before:count(baseline.metrics),after:count(f.metrics),reads:f.metrics.reads}));
});
test('header no-op is read-only; changed headers and append recheck after reads',f=>{
 const sh=f.tables.CRF_30d,original=copy(sh.rows);
 vm.runInContext('JUOG_PR15_GUARD_=()=>{throw Error("SESSION_REVOKED")}',f.x);
 f.x.ensureDynamicHeaders_(sh,original[0]);
 assert.deepEqual(sh.rows,original);
 assert.throws(()=>f.x.ensureDynamicHeaders_(sh,['new_column']),/SESSION_REVOKED/);
 assert.deepEqual(sh.rows,original);
 let revoked=false;
 const getRange=sh.getRange.bind(sh);
 sh.getRange=(...args)=>{const r=getRange(...args);return {...r,getValues:()=>{const v=r.getValues();revoked=true;return v}}};
 f.x.guardAfterHeaderRead=()=>{if(revoked)throw Error('SESSION_REVOKED')};
 vm.runInContext('JUOG_PR15_GUARD_=guardAfterHeaderRead',f.x);
 assert.throws(()=>f.x.appendByHeaders_(sh,{submission_id:'fictional-blocked'}),/SESSION_REVOKED/);
 assert.deepEqual(sh.rows,original);
 vm.runInContext('JUOG_PR15_GUARD_=null',f.x);
 assert.throws(()=>f.x.appendByHeaders_(sh,{required_missing_column:'fictional'},undefined,true),/CRF_BODY_SCHEMA_CHANGED/);
 assert.deepEqual(sh.rows,original);
});
test('locked request opens workbook once without retaining handle',f=>{
 assert.equal(f.save(f.payload()).ok,true);assert.equal(f.metrics.opens,1);
 assert.equal(vm.runInContext('JUOG_PR15_WORKBOOK_',f.x),null);
 assert.equal(f.save(f.payload()).existing,true);assert.equal(f.metrics.opens,2);
});
test('workbook handle cleared after rejection and configured ID rechecked',f=>{
 const p=f.payload();p.data={};assert.equal(f.save(p).ok,false);
 assert.equal(vm.runInContext('JUOG_PR15_WORKBOOK_',f.x),null);
 vm.runInContext('JUOG_PR15_WORKBOOK_={id:"DIFFERENT",ss:{}}',f.x);
 assert.throws(()=>f.x.getSpreadsheet_(),/CONFIG_BINDING_MISMATCH/);
 vm.runInContext('JUOG_PR15_WORKBOOK_=null',f.x);
 assert.equal(f.save(f.payload()).ok,true);
});
test('journal append uses two fresh reads and both guards',f=>{
 const ss=f.x.getSpreadsheet_();let guards=0;
 const j=f.x.pr15Journal_(ss,()=>guards++),before=f.metrics.reads.R1_Operations||0;
 j.append({kind:'INTENT',uuid:'offline-journal',key:'key',actor:'fictional-user',digest:'digest'});
 assert.equal(f.metrics.reads.R1_Operations-before,2);assert.equal(guards,2);
 f.tables.R1_Operations.rows[1][2]='corrupt';
 assert.throws(()=>j.append({kind:'COMMIT',uuid:'offline-journal',key:'key',actor:'fictional-user',digest:'digest'}),/OPERATION_STORE_INVALID/);
 assert.equal(f.tables.R1_Operations.rows.length,2);
});
test('live-shaped expiry after audit requires same UUID recovery and keeps Version 1',f=>{
 const p=f.payload(),q={registration_id:p.registration_id,facility_code:p.facility_code,crf_type:p.crf_type,visit:p.visit};
 f.expireOn('CRFSubmissionAudit');assert.equal(f.save(p).error,'AUTH_EXPIRED');
 assert.equal(f.tables.CRF_30d.rows.length,2);assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 assert.equal(f.tables.R1_Operations.rows.length,2);
 const original=copy(f.tables.CRF_30d.rows);
 f.expireOn('');assert.equal(f.call('recovery_status',q).recovery.state,'RETRY_ALLOWED');
 assert.equal(f.call('validate',q).record_versions[p.record_key],0);
 assert.equal(f.call('read_crf',q).error,'PENDING_OPERATION');
 assert.equal(f.call('get_crf_linkage',q).error,'PENDING_OPERATION');
 assert.equal(f.call('delete_draft',q).error,'PENDING_OPERATION');
 const r=f.call('recovery_retry',{...q,submission_id:p.submission_id});
 assert.equal(r.ok,true);assert.equal(r.record_version,1);assert.equal(r.existing,true);
 assert.deepEqual(f.tables.CRF_30d.rows,original);assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 assert.equal(f.tables.R1_Operations.rows.length,3);
 assert.equal(f.call('validate',q).record_versions[p.record_key],1);
 assert.equal(f.call('read_crf',q).record_version,1);
 assert.equal(f.call('get_crf_linkage',q).record_version,1);
});
test('B2 request-local hash reuse still reads live cells and head',f=>{
 f.call('ui_context');
 const store=f.x.juogSessionStoreB2_(f.x.getSpreadsheet_(),f.c);
 let hashes=0;const digest=f.x.Utilities.computeDigest;
 f.x.Utilities.computeDigest=(...args)=>{hashes++;return digest(...args)};
 store.read();const first=hashes,reads=f.metrics.reads.V3_SessionEvents;
 store.read();assert.equal(hashes,first);assert.equal(f.metrics.reads.V3_SessionEvents,reads+1);
 f.props['JUOG_B2_HEAD_'+f.c.spreadsheetId]='corrupt';
 assert.throws(()=>store.read(),/SESSION_STORE_INVALID/);
});
test('B2 prefix reuse rejects old row tamper and truncation',f=>{
 f.call('ui_context');const sh=f.tables.V3_SessionEvents,store=f.x.juogSessionStoreB2_(f.x.getSpreadsheet_(),f.c);
 store.read();const old=sh.rows[1][1];sh.rows[1][1]=old.replace('OPEN','REVOKE');
 assert.throws(()=>store.read(),/SESSION_STORE_INVALID/);sh.rows[1][1]=old;
 store.read();sh.rows.pop();assert.throws(()=>store.read(),/SESSION_STORE_INVALID/);
});
test('B2 prefix reuse observes correctly chained new revocation',f=>{
 f.call('ui_context');const store=f.x.juogSessionStoreB2_(f.x.getSpreadsheet_(),f.c);
 const before=store.read(),open=before.events[0];
 store.append({...open,kind:'REVOKE',jti:'offline-new-revocation'});
 assert.equal(store.read().events.at(-1).kind,'REVOKE');
 assert.equal(f.call('ui_context').error,'SESSION_REVOKED');
});
test('default disabled, wrong script/workbook and old generation deny',f=>{for(const [k,v] of [['enabled',false],['scriptId','other'],['spreadsheetId','other'],['qaRef',''],['sessionStoreGeneration','d72bcf33-423d-4c4d-862d-2e2d69bc3edf']]){const old=f.c[k];f.c[k]=v;assert.equal(f.call('backend_info').error,'INTEGRATION_NOT_APPROVED');f.c[k]=old;}});
test('no legacy token bypass, bad signature and payload tamper',f=>{assert.equal(f.x.juogPr15Entry_({token:'legacy',action:'save_crf'},f.c).error,'AUTH_REQUIRED');let e=f.envelope('backend_info',{});e.identity_assertion+='x';assert.equal(f.x.juogPr15Entry_(e,f.c).error,'AUTH_INVALID');e=f.envelope('backend_info',{});e.request_json+=' ';assert.equal(f.x.juogPr15Entry_(e,f.c).error,'REQUEST_SIGNATURE_MISMATCH');});
test('valid native-derived signed context and assert replay',f=>{const e=f.envelope('ui_context',{});assert.equal(f.x.juogPr15Entry_(e,f.c).ok,true);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'ASSERTION_REPLAY');});
test('ACL disabled expired wrong role other facility and duplicate principal',f=>{const r=f.tables.V3_Users.rows[1];for(const [i,v] of [[3,false],[4,'admin'],[4,'INVALID'],[5,'["OTHER"]'],[6,'2000-01-01']]){const old=r[i];r[i]=v;assert.equal(f.call('ui_context').ok,false);r[i]=old;}f.tables.V3_Users.rows.push(copy(r));assert.equal(f.call('ui_context').ok,false);assert.equal(f.tables.CRF_30d.rows.length,1);});
test('signature expiry and 60min deadline nonrenewal',f=>{const e=f.envelope('ui_context',{});f.advance(15000);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'AUTH_EXPIRED');f.advance(3585000);assert.equal(f.call('ui_context').ok,false);});
test('logout rejects pending signature and future requests',f=>{const e=f.envelope('ui_context',{});assert.equal(f.call('session_revoke').revoked,true);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'SESSION_REVOKED');assert.equal(f.call('ui_context').error,'SESSION_REVOKED');});
test('case ownership, facility injection and forbidden routes deny',f=>{const p=f.payload();p.facility_code='OTHER';assert.equal(f.save(p).error,'SUBJECT_FORBIDDEN');p.facility_code='TEST01';p.role='admin';assert.equal(f.save(p).error,'ACTOR_OVERRIDE_DENIED');f.tables.R1_CaseOwners.rows[1][2]='other';assert.equal(f.call('validate',{registration_id:'JUOG-901'}).error,'SUBJECT_FORBIDDEN');assert.equal(f.call('register',{}).error,'ROUTE_DENIED');});
test('all nine visits v1 v2 immutable replay audit and actor',f=>{
 for(const [type,visits] of [['perioperative_30d',['30d']],['day90',['90d']],['followup',['6m','9m','12m','15m','18m','21m','24m']]])for(const visit of visits){
  let p=f.payload(type,visit,type==='perioperative_30d'?'offline-v1':'offline-'+visit);if(type!=='perioperative_30d'){p.data.source_30d_record_version=2;p.data.source_30d_submission_id='offline-v1-v2';}
  let r=f.save(p);assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.record_version,1);
  const initial=copy(f.tables[type==='perioperative_30d'?'CRF_30d':type==='day90'?'CRF_90d':'CRF_Followup'].rows[1]);
  assert.equal(f.save(p).existing,true);let q=copy(p);q.submission_kind='訂正報告';q.correction_reason='FICTIONAL';q.submission_id+='-v2';q.data.note='corrected';r=f.save(q,1);assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.record_version,2);assert.equal(f.save(q,1).existing,true);
  assert.deepEqual(f.tables[type==='perioperative_30d'?'CRF_30d':type==='day90'?'CRF_90d':'CRF_Followup'].rows[1],initial);
 }
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,19);const events=f.tables.R1_Operations.rows.slice(1).map(r=>JSON.parse(r[1]));assert.equal(events.filter(e=>e.kind==='COMMIT').length,18);assert(events.every(e=>e.actor==='fictional-user'));
});
test('same UUID different content rejected and version conflict',f=>{const p=f.payload();assert.equal(f.save(p).ok,true);const mutated=copy(p);mutated.data.note='different';assert.equal(f.save(mutated).error,'SUBMISSION_ID_CONFLICT');const correction=copy(p);correction.submission_kind='訂正報告';correction.correction_reason='FICTIONAL';correction.submission_id='c1';assert.equal(f.save(correction,1).ok,true);correction.submission_id='c2';assert.equal(f.save(correction,1).error,'VERSION_CONFLICT');assert.equal(f.tables.CRF_30d.rows.length,3);});
test('single writer lock contention fails before storage',f=>{f.lock(true);assert.equal(f.save(f.payload()).error,'LOCK_TIMEOUT');assert.equal(f.tables.R1_Operations.rows.length,1);});
test('lost audit append blocks success then same UUID repairs',f=>{const p=f.payload();f.drop('CRFSubmissionAudit');assert.equal(f.save(p).ok,false);assert.equal(f.tables.CRF_30d.rows.length,2);const other=copy(p);other.submission_id='other';assert.equal(f.save(other).error,'PENDING_OPERATION');f.drop('');assert.equal(f.save(p).ok,true);assert.equal(f.tables.CRF_30d.rows.length,2);assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);});
test('silent CRF append and operation append never success',f=>{const p=f.payload();f.drop('R1_Operations');assert.equal(f.save(p).ok,false);assert.equal(f.tables.CRF_30d.rows.length,1);f.drop('CRF_30d');assert.equal(f.save(p).ok,false);f.drop('');assert.equal(f.save(p).ok,true);assert.equal(f.tables.CRF_30d.rows.length,2);});
test('expiry between body and audit no successful receipt',f=>{f.expireOn('CRF_30d');assert.equal(f.save(f.payload()).ok,false);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);f.expireOn('');assert.equal(f.save(f.payload()).ok,true);assert.equal(f.tables.CRF_30d.rows.length,2);});
test('corrupt session head closes gate',f=>{f.props['JUOG_B2_HEAD_'+f.c.spreadsheetId]='corrupt';assert.equal(f.save(f.payload()).error,'SESSION_STORE_INVALID');assert.equal(f.tables.CRF_30d.rows.length,1);});
test('committed missing CRF is not recreated as success',f=>{const p=f.payload();assert.equal(f.save(p).ok,true);f.tables.CRF_30d.rows.pop();assert.equal(f.save(p).error,'COMMITTED_RECORD_MISSING');});
test('draft save resume delete plus principal binding',f=>{const p={registration_id:'JUOG-901',facility_code:'TEST01',crf_type:'perioperative_30d',visit:'30d',reporter_email:'fictional@example.invalid',draft_state:{zero:0,flag:false}};assert.equal(f.call('save_draft',p).ok,true);assert.deepEqual(f.call('get_draft',p).draft_state,p.draft_state);f.tables.R1_DraftOwners.rows[1][1]='another';assert.equal(f.call('delete_draft',p).error,'SUBJECT_FORBIDDEN');f.tables.R1_DraftOwners.rows[1][1]='fictional-user';assert.equal(f.call('delete_draft',p).ok,true);assert.equal(f.call('get_draft',p).source_found,false);assert.equal(f.tables.R1_DraftEvents.rows.length,3);});
test('direct identifier and empty clinical payload rejected',f=>{let p=f.payload();p.data.patient_name='FICTIONAL';assert.equal(f.save(p).error,'DIRECT_IDENTIFIER_NOT_ALLOWED');p.data={};assert.equal(f.save(p).error,'PAYLOAD_INVALID');assert.equal(f.tables.CRF_30d.rows.length,1);});
test('read status is owner scoped and never asserts unverified success',f=>{const p=f.payload();assert.equal(f.save(p).ok,true);assert.equal(f.call('request_status',{registration_id:'JUOG-901',submission_id:p.submission_id}).state,'COMMITTED_RECHECK_REQUIRED');f.tables.R1_CaseOwners.rows[1][2]='OTHER';assert.equal(f.call('request_status',{registration_id:'JUOG-901',submission_id:p.submission_id}).error,'SUBJECT_FORBIDDEN');});
test('privacy regression encoded JSON NFKC camelcase free text',f=>{for(const data of [{regBirthDate:'1980-01-02'},{nested:'{"ＭＲＮ":"FICTIONAL"}'},{text:'生年月日1980年1月2日'}]){const p=f.payload();p.data=data;assert.equal(f.save(p).error,'DIRECT_IDENTIFIER_NOT_ALLOWED');}assert.equal(f.tables.CRF_30d.rows.length,1);});
test('missing schema and UUID/audit corruption fail closed',f=>{const p=f.payload();assert.equal(f.save(p).ok,true);f.tables.CRFSubmissionAudit.rows.push(copy(f.tables.CRFSubmissionAudit.rows[1]));assert.equal(f.save(p).ok,false);delete f.tables.R1_CaseOwners;assert.equal(f.call('validate',{registration_id:'JUOG-901'}).error,'SCHEMA_MISSING');});
test('actual fixture Python signer accepted by actual GAS verifier',f=>{
 const script=`import json,time
from types import SimpleNamespace
from unittest.mock import patch
from uat_b2_auth_bridge import signed_request
class User(dict):is_logged_in=True
u=User(iss='https://accounts.google.com',sub='fictional-sub',aud='offline-client',iat=1794787200,exp=1794794400,nonce='offline-nonce')
c=dict(oidc_issuer=u['iss'],oidc_client_id=u['aud'],signing_key='fictional-offline-key-not-a-credential',bridge_issuer='JUOG_PR15_FIXTURE',audience='JUOG_PR15_GAS',session_policy='isolated_gas_session_b2',session_environment='JUOG_AUTH04_ISOLATED_TEST01',session_store_generation='OFFLINE_ONLY',session_b_safety_review_approved=True,session_b_limited_execution_approved=True)
with patch('time.time',return_value=1794787200):print(json.dumps(signed_request(SimpleNamespace(user=u,secrets={'juog_identity_bridge':c}),'ui_context',{})))
`;
 const envelope=JSON.parse(require('child_process').execFileSync(process.env.PR15_PYTHON||'python',['-c',script],{cwd:root,encoding:'utf8'}));
 const result=f.x.juogPr15Entry_(envelope,f.c);assert.equal(result.ok,true,JSON.stringify(result));
});
test('recovery lists saved UUID version and audit after browser loss',f=>{const p=f.payload();assert.equal(f.save(p).ok,true);const q={registration_id:p.registration_id,facility_code:'TEST01',crf_type:p.crf_type,visit:p.visit};const r=f.call('recovery_status',q);assert.equal(r.recovery.state,'SAVED');assert.equal(r.recovery.operations[0].uuid,p.submission_id);assert.equal(r.recovery.operations[0].version,1);assert.equal(r.recovery.operations[0].audit_verified,true);assert.equal(f.call('recovery_retry',{...q,submission_id:p.submission_id}).ok,false);assert.equal(f.tables.CRF_30d.rows.length,2);});
test('recovery retries stored payload same UUID using new signed request',f=>{const p=f.payload();f.drop('CRFSubmissionAudit');assert.equal(f.save(p).ok,false);f.drop('');const q={registration_id:p.registration_id,facility_code:'TEST01',crf_type:p.crf_type,visit:p.visit};const r=f.call('recovery_status',q);assert.equal(r.recovery.state,'RETRY_ALLOWED');assert(!JSON.stringify(r).includes('day30_labs_raw'));const saved=f.call('recovery_retry',{...q,submission_id:p.submission_id});assert.equal(saved.ok,true,JSON.stringify(saved));assert.equal(saved.record_version,1);assert.equal(f.call('recovery_status',q).recovery.state,'SAVED');assert.equal(f.tables.CRF_30d.rows.length,2);assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);});
test('recovery cannot substitute payload or invent UUID or mix visit',f=>{const p=f.payload();f.drop('CRF_30d');assert.equal(f.save(p).ok,false);f.drop('');const q={registration_id:p.registration_id,crf_type:p.crf_type,visit:p.visit};assert.equal(f.call('recovery_retry',{...q,submission_id:p.submission_id,payload:{}}).error,'REQUEST_INVALID');assert.equal(f.call('recovery_retry',{...q,submission_id:'guessed'}).ok,false);assert.equal(f.call('recovery_retry',{...q,crf_type:'day90',visit:'90d',submission_id:p.submission_id}).ok,false);assert.equal(f.tables.CRF_30d.rows.length,1);});
test('recovery missing canonical payload or corrupted digest stops',f=>{const p=f.payload();f.drop('CRF_30d');f.save(p);f.drop('');const row=f.tables.R1_Operations.rows[1],event=JSON.parse(row[1]);delete event.payload;row[1]=JSON.stringify(event);row[2]=hash(row[1]);const q={registration_id:p.registration_id,crf_type:p.crf_type,visit:p.visit};assert.equal(f.call('recovery_status',q).recovery.state,'NEEDS_RECONCILIATION');assert.equal(f.call('recovery_retry',{...q,submission_id:p.submission_id}).ok,false);});
test('recovery owner revocation and expired assertion deny',f=>{const p=f.payload();f.save(p);const q={registration_id:p.registration_id,crf_type:p.crf_type,visit:p.visit};f.tables.R1_CaseOwners.rows[1][2]='other';assert.equal(f.call('recovery_status',q).error,'SUBJECT_FORBIDDEN');f.tables.R1_CaseOwners.rows[1][2]='fictional-user';const e=f.envelope('recovery_status',q);f.advance(15000);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'AUTH_EXPIRED');assert.equal(f.call('session_revoke').revoked,true);assert.equal(f.call('recovery_status',q).error,'SESSION_REVOKED');});
test('clinical rejection cannot append body version audit or operation intent',f=>{const p=f.payload();delete p.data.day30_visit_date;const before=['CRF_30d','CRFSubmissionAudit','R1_Operations'].map(n=>JSON.stringify(f.tables[n].rows));const r=f.save(p);assert.equal(r.error,'CLINICAL_VALIDATION_FAILED');assert.deepEqual(['CRF_30d','CRFSubmissionAudit','R1_Operations'].map(n=>JSON.stringify(f.tables[n].rows)),before);});
test('clinically complete operated fixture saves v1 and correction with old version retained',f=>{const p=JSON.parse(fs.readFileSync(path.join(root,'clinical_contract/operated_fixture.json'),'utf8'));assert.equal(f.save(p).ok,true);const q=copy(p);q.submission_id='operated-v2';q.submission_kind='訂正報告';q.correction_reason='fictional correction';q.data.blood_loss_ml=10;assert.equal(f.save(q,1).ok,true);assert.equal(f.tables.CRF_30d.rows.length,3);assert.equal(f.tables.CRFSubmissionAudit.rows.length,3);});
test('all visit clinical failures leave CRF audit intent and notification state unchanged',f=>{for(const [type,visit] of [['perioperative_30d','30d'],['day90','90d'],...['6m','9m','12m','15m','18m','21m','24m'].map(v=>['followup',v])]){const p=f.payload(type,visit);p.data.vital_status=null;const names=['CRF_30d','CRF_90d','CRF_Followup','CRFSubmissionAudit','R1_Operations'];const before=names.map(n=>JSON.stringify(f.tables[n].rows));assert.equal(f.save(p).error,'CLINICAL_VALIDATION_FAILED');assert.deepEqual(names.map(n=>JSON.stringify(f.tables[n].rows)),before);}});
test('recovery payload digest mismatch and untracked rows prevent retry',f=>{const p=f.payload();f.drop('CRF_30d');f.save(p);f.drop('');const q={registration_id:p.registration_id,crf_type:p.crf_type,visit:p.visit};const row=f.tables.R1_Operations.rows[1],event=JSON.parse(row[1]);event.payload.data.day30_visit_date='2026-02-10';row[1]=JSON.stringify(event);row[2]=hash(row[1]);assert.equal(f.call('recovery_status',q).recovery.state,'NEEDS_RECONCILIATION');assert.equal(f.call('recovery_retry',{...q,submission_id:p.submission_id}).ok,false);assert.equal(f.tables.CRF_30d.rows.length,1);});
test('recovery jti replay fails while fresh signature can reconcile',f=>{const p=f.payload();f.save(p);const q={registration_id:p.registration_id,crf_type:p.crf_type,visit:p.visit};const e=f.envelope('recovery_status',q);assert.equal(f.x.juogPr15Entry_(e,f.c).ok,true);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'ASSERTION_REPLAY');assert.equal(f.call('recovery_status',q).recovery.state,'SAVED');});

function sectionQ(type='perioperative_30d',visit='30d') {return {registration_id:'JUOG-901',facility_code:'TEST01',crf_type:type,visit};}
function sectionOp(id='fictional-section-uuid-0001',changes={}) {return {...sectionQ(),section:'1',record_version:0,expected_revision:0,operation_id:id,data:{peri_registration_id:{type:'value',value:'JUOG-901'}},...changes};}
test('section draft debounce target is a single audited append with immutable replay',f=>{
 const q=sectionOp();let r=f.call('save_section',q);assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.receipt.revision,1);assert.equal(r.audit_verified,true);
 assert.equal(f.call('save_section',q).existing,true);assert.equal(f.tables.R1_DraftEvents.rows.length,2);
 assert.equal(f.tables.Registry.rows.length,2);assert.equal(f.tables.CRF_30d.rows.length,1);assert.equal(f.tables.R1_Operations.rows.length,1);
 const resumed=f.call('get_sections',sectionQ());assert.deepEqual(resumed.sections['1'].data,q.data);
});
test('section stale-tab conflicts and same UUID different payload deny without audit append',f=>{
 const q=sectionOp();f.call('save_section',q);const count=f.tables.R1_DraftEvents.rows.length;
 assert.equal(f.call('save_section',sectionOp('different-operation-0002')).error,'DRAFT_CONFLICT');
 q.data.peri_reporter_email={type:'value',value:'fictional@example.invalid'};
 assert.equal(f.call('save_section',q).error,'DRAFT_CONFLICT');assert.equal(f.tables.R1_DraftEvents.rows.length,count);
});
test('section silent append failure safe same UUID retry with fresh assertion',f=>{
 const q=sectionOp();f.drop('R1_DraftEvents');assert.equal(f.call('save_section',q).error,'DRAFT_WRITE_UNCONFIRMED');f.drop('');
 const e=f.envelope('save_section',q);assert.equal(f.x.juogPr15Entry_(e,f.c).ok,true);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'ASSERTION_REPLAY');assert.equal(f.call('save_section',q).existing,true);
});
test('section lost response after append expiry resumes canonical server data',f=>{
 const q=sectionOp();f.expireOn('R1_DraftEvents');assert.equal(f.call('save_section',q).ok,false);assert.equal(f.tables.R1_DraftEvents.rows.length,2);f.expireOn('');
 assert.equal(f.call('get_sections',sectionQ()).sections['1'].operation_id,q.operation_id);assert.equal(f.call('save_section',q).existing,true);
});
test('section all nine visits are isolated and no wrong field or arbitrary session restore',f=>{
 for(const [t,v,p] of [['perioperative_30d','30d','peri'],['day90','90d','d90'],...['6m','9m','12m','15m','18m','21m','24m'].map(v=>['followup',v,'fu'])]){
  const q=sectionOp('fictional-section-'+v,{...sectionQ(t,v),data:{[p+'_registration_id']:{type:'value',value:'JUOG-901'}}});assert.equal(f.call('save_section',q).ok,true,JSON.stringify(q));
  assert.equal(Object.keys(f.call('get_sections',sectionQ(t,v)).sections).length,1);
 }
 const q=sectionOp('fictional-bad-field',{section:'2',data:{auth_connect_halted:{type:'value',value:false}}});assert.equal(f.call('save_section',q).error,'DRAFT_DATA_INVALID');
});
test('section ownership ACL session revocation and transferred cases reject',f=>{
 const q=sectionOp();f.call('save_section',q);f.tables.R1_CaseOwners.rows[1][2]='someone-else';assert.equal(f.call('get_sections',sectionQ()).error,'SUBJECT_FORBIDDEN');f.tables.R1_CaseOwners.rows[1][2]='fictional-user';
 const row=f.tables.R1_DraftEvents.rows[1],e=JSON.parse(row[0]);e.actor='previous-owner';row[0]=JSON.stringify(e);row[1]=hash(row[0]);assert.equal(f.call('get_sections',sectionQ()).error,'SUBJECT_FORBIDDEN');
 f.call('session_revoke');assert.equal(f.call('save_section',q).error,'SESSION_REVOKED');
});
test('section old drafts never resurrect after official version and journal corruption fails',f=>{
 const q=sectionOp();f.call('save_section',q);assert.equal(f.save(f.payload()).ok,true);assert.deepEqual(f.call('get_sections',sectionQ()).sections,{});assert.equal(f.call('save_section',q).error,'DRAFT_CONFLICT');
 f.tables.R1_DraftEvents.rows[1][1]='corrupt';assert.equal(f.call('get_sections',sectionQ()).error,'DRAFT_STORE_INVALID');
});
test('section pending official transaction blocks new draft and preserves zero false null',f=>{
 const q=sectionOp();q.data.peri_reporter_email={type:'value',value:''};assert.equal(f.call('save_section',q).ok,true);
 const q2=sectionOp('fictional-section-null',{section:'2',data:{peri_op_completed:{type:'value',value:null},peri_bleeding:{type:'value',value:0}}});assert.equal(f.call('save_section',q2).ok,true);
 f.drop('CRF_30d');assert.equal(f.save(f.payload()).ok,false);f.drop('');assert.equal(f.call('get_sections',sectionQ()).error,'PENDING_OPERATION');
});

test('section date identity fields and expired signatures fail before any draft append',f=>{
 const before=f.tables.R1_DraftEvents.rows.length;
 for(const data of [{peri_op_date:{type:'date',value:'2026-02-30'}},{auth_connect_halted:{type:'value',value:false}}])assert.equal(f.call('save_section',sectionOp('invalid-data-operation',{section:'2',data})).error,'DRAFT_DATA_INVALID');
 assert.equal(f.call('save_section',sectionOp('invalid-case-operation',{data:{peri_registration_id:{type:'value',value:'JUOG-902'}}})).error,'DRAFT_DATA_INVALID');
 const e=f.envelope('save_section',sectionOp());f.advance(15000);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'AUTH_EXPIRED');assert.equal(f.tables.R1_DraftEvents.rows.length,before);
});
test('draft read and retry reject structurally invalid stored values without append',f=>{
 const q=sectionOp();assert.equal(f.call('save_section',q).ok,true);
 const original=copy(f.tables.R1_DraftEvents.rows[1]);
 for(const data of [
  {peri_registration_id:{type:'value',value:'JUOG-902'}},
  {peri_reporter_email:{type:'value',value:'other@example.invalid'}},
  {peri_correction_reason:{type:'value',value:'患者氏名 テスト太郎'}},
  {peri_registration_id:{type:'date',value:'2026-02-30'}},
  {peri_registration_id:{type:'unsupported',value:'JUOG-901'}}
 ]){
  const e=JSON.parse(original[0]);e.data=data;e.digest=hash(f.x.pr15Canonical_(data));
  const json=JSON.stringify(e);f.tables.R1_DraftEvents.rows[1]=[json,hash(json)];
  assert.equal(f.call('get_sections',sectionQ()).error,'DRAFT_STORE_INVALID');
  assert.equal(f.call('save_section',q).error,'DRAFT_STORE_INVALID');
  assert.equal(f.tables.R1_DraftEvents.rows.length,2);assert.equal(f.tables.CRF_30d.rows.length,1);
  assert.equal(f.tables.R1_Operations.rows.length,1);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
 }
 f.tables.R1_DraftEvents.rows[1]=original;
 assert.equal(f.call('get_sections',sectionQ()).ok,true);
 assert.equal(f.call('save_section',q).existing,true);
});
test('space-separated explicit identifier labels denied before clinical or draft writes',f=>{
 for(const text of ['患者氏名 テスト太郎','カルテ番号 FAKE123','生年月日 1980年1月2日','患者氏名　テスト太郎']){
  const p=f.payload();p.data.free_text=text;assert.equal(f.save(p).error,'DIRECT_IDENTIFIER_NOT_ALLOWED');
  const q=sectionOp();q.data.peri_correction_reason={type:'value',value:text};
  assert.equal(f.call('save_section',q).error,'DRAFT_DATA_INVALID');
 }
 assert.equal(f.tables.R1_DraftEvents.rows.length,1);assert.equal(f.tables.R1_Operations.rows.length,1);
 assert.equal(f.tables.CRF_30d.rows.length,1);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
});
test('pending recovery scans its CRF once and observes changes on the next request',f=>{
 const p=f.payload();f.expireOn('R1_Operations');assert.equal(f.save(p).error,'AUTH_EXPIRED');f.expireOn('');
 const q={registration_id:p.registration_id,facility_code:'TEST01',crf_type:p.crf_type,visit:p.visit};
 const before=copy(f.metrics.reads),writes=f.tables.R1_Operations.rows.length;
 assert.equal(f.call('recovery_status',q).recovery.state,'RETRY_ALLOWED');
 assert.equal(f.metrics.reads.CRF_30d-before.CRF_30d,1);
 for(const name of ['CRF_90d','CRF_Followup'])assert.equal(f.metrics.reads[name],before[name]);
 assert.equal(f.metrics.reads.R1_Operations-before.R1_Operations,1);
 assert.equal(f.tables.R1_Operations.rows.length,writes);
 assert.equal(f.tables.CRF_30d.rows.length,1);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
 // A later request must see new/corrupt cells, never a previous record snapshot.
 f.row('CRF_30d',{submission_id:'untracked',registration_id:p.registration_id,record_key:p.record_key,record_version:1,facility_code:'TEST01',payload_json:'{}'});
 assert.equal(f.call('recovery_status',q).recovery.state,'NEEDS_RECONCILIATION');
 assert.equal(f.call('recovery_retry',{...q,submission_id:p.submission_id}).ok,false);
 assert.equal(f.tables.CRF_30d.rows.length,2);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
});
test('recovery retry reuses only prewrite record snapshots and preserves postwrite checks',f=>{
 const p=f.payload(),q={registration_id:p.registration_id,facility_code:'TEST01',crf_type:p.crf_type,visit:p.visit,submission_id:p.submission_id,staged_save:true};
 const projected=new Map();
 for(const name of ['CRF_90d','CRF_Followup']){
  f.row(name,{submission_id:'different-'+name,registration_id:'JUOG-999'});
  const sh=f.tables[name], original=sh.getRange.bind(sh), ranges=[];
  projected.set(name,ranges);
  sh.getRange=(...args)=>{ranges.push(args);return original(...args);};
 }
 assert.equal(f.call('save_crf',{payload:p,expected_record_version:0,staged_save:true}).error,'SAVE_PENDING');
 f.row('CRF_90d',{submission_id:p.submission_id,registration_id:'JUOG-999'});
 assert.equal(f.call('recovery_retry',q).error,'CRF_UUID_CROSS_TYPE_CONFLICT');
 assert.equal(f.tables.CRF_30d.rows.length,1);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
 f.tables.CRF_90d.rows.pop();
 for(const ranges of projected.values())ranges.length=0;
 const before=copy(f.metrics.reads);
 assert.equal(f.call('recovery_retry',q).error,'SAVE_PENDING');
 // One fresh baseline per other CRF table, including its global UUID column.
 for(const [name,ranges] of projected){
  assert.equal(f.metrics.reads[name]-before[name],1);
  const column=f.tables[name].rows[0].indexOf('submission_id')+1;
  assert.ok(!ranges.some(args=>args[0]===2&&args[1]===column&&args[3]===1));
 }
 assert.equal(f.metrics.reads.R1_Operations-before.R1_Operations,1);
 assert.equal(f.tables.CRF_30d.rows.length,2);assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 // New requests must not reuse the previous valid row or acknowledgement.
 f.tables.CRF_30d.rows[1][f.tables.CRF_30d.rows[0].indexOf('payload_json')]='{}';
 assert.equal(f.call('recovery_retry',q).error,'RECOVERY_RECONCILIATION_REQUIRED');
 assert.equal(f.tables.R1_Operations.rows.length,2);
});
test('staged save requires fresh authenticated intent, body/audit and commit phases',f=>{
 const p=f.payload(),q={registration_id:p.registration_id,facility_code:'TEST01',crf_type:p.crf_type,visit:p.visit,submission_id:p.submission_id,staged_save:true};
 const initial=f.envelope('save_crf',{payload:p,expected_record_version:0,staged_save:true});
 assert.equal(f.x.juogPr15Entry_(initial,f.c).error,'SAVE_PENDING');
 assert.equal(f.tables.R1_Operations.rows.length,2);assert.equal(f.tables.CRF_30d.rows.length,1);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
 assert.equal(f.x.juogPr15Entry_(initial,f.c).error,'ASSERTION_REPLAY');
 f.advance(16000); // old phase signature expires; fresh assertion is still required
 const second=f.envelope('recovery_retry',q);
 assert.equal(f.x.juogPr15Entry_(second,f.c).error,'SAVE_PENDING');
 assert.equal(f.tables.CRF_30d.rows.length,2);assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);assert.equal(f.tables.R1_Operations.rows.length,2);
 assert.equal(f.x.juogPr15Entry_(second,f.c).error,'ASSERTION_REPLAY');
 f.advance(16000);
 const journalReads=f.metrics.reads.R1_Operations;
 const result=f.call('recovery_retry',q);assert.equal(result.ok,true);assert.equal(result.record_version,1);assert.equal(result.audit_verified,true);
 assert.equal(f.metrics.reads.R1_Operations-journalReads,2); // locked baseline and post-COMMIT readback
 assert.equal(Object.hasOwn(result.gas_timing.session,'crf_subject_read_ms'),false);
 assert.equal(result.canonical_intent_digest,hash(JSON.stringify(p)));
 assert.equal(f.tables.CRF_30d.rows.length,2);assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);assert.equal(f.tables.R1_Operations.rows.length,3);
 assert.equal(f.call('recovery_retry',q).ok,false);assert.equal(f.tables.CRF_30d.rows.length,2);
});
test('expired post-COMMIT guard returns no receipt and fresh signed read resolves the same UUID',f=>{
 const p=f.payload(),query={registration_id:p.registration_id,facility_code:'TEST01',crf_type:p.crf_type,visit:p.visit};
 const next={...query,submission_id:p.submission_id,staged_save:true};
 assert.equal(f.call('save_crf',{payload:p,expected_record_version:0,staged_save:true}).error,'SAVE_PENDING');
 assert.equal(f.call('recovery_retry',next).error,'SAVE_PENDING');
 f.expireOn('R1_Operations');
 const expired=f.call('recovery_retry',next);
 assert.equal(expired.error,'AUTH_EXPIRED');
 assert.equal(expired.gas_timing.session.expiry_stage,'commit_after_readback_before_read');
 assert.equal(Object.hasOwn(expired,'submission_id'),false);
 assert.equal(f.tables.R1_Operations.rows.length,3);
 assert.equal(f.tables.CRF_30d.rows.length,2);
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 f.expireOn('');
 const confirmed=f.call('recovery_status',query);
 assert.equal(confirmed.recovery.state,'SAVED');
 assert.equal(confirmed.recovery.operations[0].uuid,p.submission_id);
 assert.equal(confirmed.recovery.operations[0].audit_verified,true);
});
test('a slow staged body is verified before returning a fresh-assertion audit phase',f=>{
 const p=f.payload(),q={...sectionQ(),submission_id:p.submission_id,staged_save:true};
 const initial=f.call('save_crf',{payload:p,expected_record_version:0,staged_save:true});
 assert.equal(initial.staged_continuation.phase,'intent_recorded');
 const body=f.tables.CRF_30d,append=body.appendRow.bind(body);
 body.appendRow=row=>{append(row);f.advance(9500);};
 const staged=f.call('recovery_retry',q);
 assert.equal(staged.staged_continuation.phase,'body_recorded');
 assert.equal(staged.staged_continuation.submission_id,p.submission_id);
 assert.equal(body.rows.length,2);
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
 assert.equal(f.tables.R1_Operations.rows.length,2);
 assert.equal(f.call('read_crf',sectionQ()).error,'PENDING_OPERATION');
 assert.equal(f.call('recovery_retry',q).staged_continuation.phase,'body_audit_recorded');
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 assert.equal(f.tables.R1_Operations.rows.length,2);
 assert.equal(f.call('recovery_retry',q).audit_verified,true);
 assert.equal(body.rows.length,2);
 assert.equal(f.tables.R1_Operations.rows.length,3);
});
test('scoped read-only recovery and section draft do not read unrelated CRF sheets',f=>{
 for(const action of ['get_sections','recovery_status','read_crf']){
  const before=copy(f.metrics.reads);
  const response=f.call(action,sectionQ());
  assert.equal(response.ok,true);
  assert.equal(response.gas_timing.session.acl_checks,3);
  assert.equal(response.gas_timing.session.owner_checks,2);
  assert.equal(f.metrics.reads.CRF_90d,before.CRF_90d);
  assert.equal(f.metrics.reads.CRF_Followup,before.CRF_Followup);
 }
});
test('60-second TEST01 option is restricted by approval, route, replay and deadline',f=>{
 const payload=f.payload(),q=sectionQ(),long=()=>({exp:Math.floor(f.now()/1000)+60});
 const request=f.envelope('save_crf',{payload,expected_record_version:0,staged_save:true},long());
 f.c.formalSaveAssertionTtlSeconds=60;
 assert.equal(f.x.juogPr15Entry_(request,f.c).error,'SESSION_INVALID');
 f.c.formalSaveAssertionApprovalRef='OFFLINE_FIXTURE_ONLY';
 assert.equal(f.x.juogPr15Entry_(f.envelope('get_sections',q,long()),f.c).error,'SESSION_INVALID');
 assert.equal(f.x.juogPr15Entry_(f.envelope('delete_draft',q,long()),f.c).error,'SESSION_INVALID');
 const aged=f.envelope('recovery_retry',{...q,submission_id:payload.submission_id,staged_save:true},long());
 f.advance(16000);
 assert.equal(f.x.juogPr15Entry_(request,f.c).staged_continuation.phase,'intent_recorded');
 assert.equal(f.x.juogPr15Entry_(request,f.c).error,'ASSERTION_REPLAY');
 f.tables.V3_Users.rows[1][3]=false;
 assert.equal(f.x.juogPr15Entry_(aged,f.c).error,'ACL_DENIED');
 f.tables.V3_Users.rows[1][3]=true;
 f.advance(44000);
 assert.equal(f.x.juogPr15Entry_(aged,f.c).error,'AUTH_EXPIRED');
 assert.equal(f.tables.R1_Operations.rows.length,2);
 assert.equal(f.tables.CRF_30d.rows.length,1);
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
});
test('approved formal request survives 16-second body append through audit, commit and draft cleanup',f=>{
 f.c.formalSaveAssertionTtlSeconds=60;
 f.c.formalSaveAssertionApprovalRef='OFFLINE_FIXTURE_ONLY';
 const p=f.payload(),q=sectionQ();
 assert.equal(f.call('save_section',sectionOp()).ok,true);
 const submit=(action,params)=>f.x.juogPr15Entry_(f.envelope(action,params,{exp:Math.floor(f.now()/1000)+60}),f.c);
 assert.equal(submit('save_crf',{payload:p,expected_record_version:0,staged_save:true}).staged_continuation.phase,'intent_recorded');
 const retry={...q,submission_id:p.submission_id,staged_save:true};
 f.expireOn('CRF_30d');
 assert.equal(submit('recovery_retry',retry).staged_continuation.phase,'body_audit_recorded');
 const committed=submit('recovery_retry',retry);
 assert.equal(committed.submission_id,p.submission_id);
 assert.equal(committed.audit_verified,true);
 const target={...q,committed_submission_id:p.submission_id,committed_version:1};
 const cleaned=submit('delete_draft',target);
 assert.equal(cleaned.retired_sections,1);
 assert.equal(cleaned.audit_verified,true);
 assert.equal(submit('delete_draft',target).existing,true);
 assert.equal(f.tables.CRF_30d.rows.length,2);
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 assert.equal(f.tables.R1_Operations.rows.length,3);
});
test('extended formal assertion binds operation, case and identity and stops at the exact second',f=>{
 f.c.formalSaveAssertionTtlSeconds=60;
 f.c.formalSaveAssertionApprovalRef='OFFLINE_FIXTURE_ONLY';
 const p=f.payload(),payload={payload:p,expected_record_version:0,staged_save:true};
 const issued=Math.floor(f.now()/1000);
 const signed=f.envelope('save_crf',payload,{exp:issued+60});
 const check=request=>f.x.juogPr15Entry_({...signed,request_json:JSON.stringify(request)},f.c);
 f.advance(59000);
 assert.equal(check({action:'get_sections',payload:sectionQ()}).error,'REQUEST_SIGNATURE_MISMATCH');
 assert.equal(check({action:'save_crf',payload:{...payload,payload:{...p,registration_id:'JUOG-999'}}}).error,'REQUEST_SIGNATURE_MISMATCH');
 const [body,mac]=signed.identity_assertion.split('.');
 const other={...JSON.parse(Buffer.from(body,'base64url')),sub:'another-offline-principal'};
 const changedBody=Buffer.from(JSON.stringify(other)).toString('base64url');
 assert.equal(f.x.juogPr15Entry_({...signed,identity_assertion:changedBody+'.'+mac},f.c).error,'AUTH_INVALID');
 assert.equal(f.tables.R1_Operations.rows.length,1);
 assert.equal(f.tables.CRF_30d.rows.length,1);
 assert.equal(f.x.juogPr15Entry_(signed,f.c).staged_continuation.phase,'intent_recorded');
 f.advance(1000);
 assert.equal(f.x.juogPr15Entry_(signed,f.c).error,'AUTH_EXPIRED');
 assert.equal(f.tables.R1_Operations.rows.length,2);
});
test('extended formal assertion cannot exceed the nonrenewing 60-minute session',f=>{
 f.c.formalSaveAssertionTtlSeconds=60;
 f.c.formalSaveAssertionApprovalRef='OFFLINE_FIXTURE_ONLY';
 const started=Math.floor(f.now()/1000),deadline=started+3600;
 f.advance(3590000);
 const p=f.payload(),payload={payload:p,expected_record_version:0,staged_save:true};
 const outside=f.envelope('save_crf',payload,{exp:deadline+50});
 assert.equal(f.x.juogPr15Entry_(outside,f.c).error,'SESSION_INVALID');
 const capped=f.envelope('save_crf',payload,{exp:deadline});
 assert.equal(f.tables.R1_Operations.rows.length,1);
 f.advance(10000);
 assert.equal(f.x.juogPr15Entry_(capped,f.c).error,'AUTH_EXPIRED');
 assert.equal(f.tables.R1_Operations.rows.length,1);
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
});
test('normal staged save verifies one commit, deletes the existing draft and audits deletion',f=>{
 const p=f.payload(),q={registration_id:p.registration_id,facility_code:'TEST01',crf_type:p.crf_type,visit:p.visit};
 assert.equal(f.call('save_draft',{...q,reporter_email:'fictional@example.invalid',draft_state:{zero:0}}).ok,true);
 assert.equal(f.call('save_crf',{payload:p,expected_record_version:0,staged_save:true}).error,'SAVE_PENDING');
 const continuation={...q,submission_id:p.submission_id,staged_save:true};
 assert.equal(f.call('recovery_retry',continuation).error,'SAVE_PENDING');
 const receipt=f.call('recovery_retry',continuation);
 assert.equal(receipt.canonical_intent_digest,hash(JSON.stringify(p)));
 assert.equal(receipt.audit_verified,true);
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 assert.equal(f.tables.R1_Operations.rows.length,3);
 const removed=f.call('delete_draft',q);
 assert.equal(removed.ok,true);assert.equal(removed.deleted,true);
 assert.equal(f.call('get_draft',{...q,reporter_email:'fictional@example.invalid'}).source_found,false);
 const events=f.tables.R1_DraftEvents.rows.slice(1).map(r=>JSON.parse(r[0]));
 assert.equal(events.filter(e=>e.action==='delete_draft').length,1);
});
test('committed cleanup retires only the prior section version and audits once',f=>{
 const p=f.payload(),q=sectionQ(),s={...q,submission_id:p.submission_id,staged_save:true};
 const cleanup={...q,committed_submission_id:p.submission_id,committed_version:1};
 const ledger=f.tables.R1_DraftEvents.rows;
 assert.equal(f.call('save_section',sectionOp()).ok,true);
 const original=copy(ledger[1]);
 assert.equal(f.call('delete_draft',cleanup).error,'RECOVERY_RECONCILIATION_REQUIRED');
 assert.equal(f.call('save_crf',{payload:p,expected_record_version:0,staged_save:true}).error,'SAVE_PENDING');
 assert.equal(f.call('recovery_retry',s).error,'SAVE_PENDING');
 assert.equal(f.call('delete_draft',cleanup).error,'RECOVERY_RECONCILIATION_REQUIRED');
 assert.equal(f.call('recovery_retry',s).section_draft_cleanup_supported,true);
 assert.equal(f.call('save_section',sectionOp('new-version-draft-operation',{record_version:1})).ok,true);
 const result=f.call('delete_draft',cleanup);
 assert.equal(result.audit_verified,true);
 assert.equal(result.retired_sections,1);
 assert.equal(result.submission_id,p.submission_id);
 assert.equal(f.call('delete_draft',cleanup).existing,true);
 assert.equal(f.call('delete_draft',{...cleanup,...sectionQ('followup','6m')}).error,'RECOVERY_RECONCILIATION_REQUIRED');
 assert.equal(f.call('get_sections',q).sections['1'].operation_id,'new-version-draft-operation');
 assert.deepEqual(ledger[1],original);
 assert.equal(ledger.filter(r=>r[0].includes('SECTION_RETIRE_AFTER_COMMIT')).length,1);
});
test('staged intent cannot continue after owner ACL or session revocation',f=>{
 const p=f.payload(),q={registration_id:p.registration_id,facility_code:'TEST01',crf_type:p.crf_type,visit:p.visit,submission_id:p.submission_id,staged_save:true};
 assert.equal(f.call('save_crf',{payload:p,expected_record_version:0,staged_save:true}).error,'SAVE_PENDING');
 f.tables.R1_CaseOwners.rows[1][2]='other';assert.equal(f.call('recovery_retry',q).error,'SUBJECT_FORBIDDEN');f.tables.R1_CaseOwners.rows[1][2]='fictional-user';
 f.tables.V3_Users.rows[1][3]=false;assert.equal(f.call('recovery_retry',q).error,'ACL_DENIED');f.tables.V3_Users.rows[1][3]=true;
 const expired=f.envelope('recovery_retry',q);f.advance(15000);assert.equal(f.x.juogPr15Entry_(expired,f.c).error,'AUTH_EXPIRED');
 assert.equal(f.call('session_revoke').revoked,true);assert.equal(f.call('recovery_retry',q).error,'SESSION_REVOKED');
 assert.equal(f.tables.CRF_30d.rows.length,1);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);assert.equal(f.tables.R1_Operations.rows.length,2);
});
test('section save uses two fresh scans and detects tampering on next request',f=>{
 const q=sectionOp(),before=f.metrics.reads.R1_DraftEvents||0;
 assert.equal(f.call('save_section',q).ok,true);
 assert.equal(f.metrics.reads.R1_DraftEvents-before,2);
 const first=f.tables.R1_DraftEvents.rows[1];first[1]='tampered';
 const count=f.tables.R1_DraftEvents.rows.length;
 assert.equal(f.call('get_sections',sectionQ()).error,'DRAFT_STORE_INVALID');
 assert.equal(f.call('save_section',q).error,'DRAFT_STORE_INVALID');
 assert.equal(f.tables.R1_DraftEvents.rows.length,count);
});
test('section postwrite snapshot verifies full prefix',f=>{
 const q=sectionOp();assert.equal(f.call('save_section',q).ok,true);
 const sh=f.tables.R1_DraftEvents,append=sh.appendRow.bind(sh);
 sh.appendRow=r=>{append(r);sh.rows[1][1]='tampered-during-write';};
 const q2=sectionOp('fictional-second-section',{expected_revision:1});
 assert.equal(f.call('save_section',q2).error,'DRAFT_STORE_INVALID');
 assert.equal(f.tables.CRF_30d.rows.length,1);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
});
test('section final guard rejects ACL revoked during append',f=>{
 const sh=f.tables.R1_DraftEvents,append=sh.appendRow.bind(sh);
 sh.appendRow=r=>{append(r);f.tables.V3_Users.rows[1][3]=false;};
 assert.equal(f.call('save_section',sectionOp()).error,'ACL_DENIED');
 assert.equal(f.tables.CRF_30d.rows.length,1);assert.equal(f.tables.CRFSubmissionAudit.rows.length,1);
});
test('busy lock leaves no writes or consumed jti and allows fresh retry',f=>{
 const before=copy(f.tables.V3_SessionEvents.rows),e=f.envelope('ui_context',{});
 f.lock(true);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'LOCK_TIMEOUT');
 assert(f.metrics.lockWait<=1000);assert.deepEqual(f.tables.V3_SessionEvents.rows,before);assert.equal(f.metrics.opens,0);
 f.lock(false);assert.equal(f.call('ui_context').ok,true);
 f.advance(15000);assert.equal(f.x.juogPr15Entry_(e,f.c).error,'AUTH_EXPIRED');
});
test('assertion expiring during lock acquisition leaves every ledger untouched',f=>{
 const before=copy(f.tables.V3_SessionEvents.rows),e=f.envelope('ui_context',{});
 let released=false;
 f.advance(14700);
 f.x.LockService.getScriptLock=()=>({
  tryLock:()=>{f.advance(400);return true;},
  releaseLock:()=>{released=true;},
 });
 assert.equal(f.x.juogPr15Entry_(e,f.c).error,'AUTH_EXPIRED');
 assert(released);
 assert.equal(f.metrics.opens,0);
 assert.deepEqual(f.tables.V3_SessionEvents.rows,before);
});
test('expiration after the session append readback cannot touch business ledgers',f=>{
 assert.equal(f.call('ui_context').ok,true);
 f.expireOn('V3_SessionEvents');
 const result=f.call('save_crf',{payload:f.payload(),expected_record_version:0,staged_save:true});
 assert.equal(result.error,'AUTH_EXPIRED');
 assert.equal(result.gas_timing.session.expiry_stage,'session_use_after_readback');
 assert.equal(f.tables.R1_Operations.rows.length,1);
 assert.equal(f.tables.CRF_30d.rows.length,1);
});
test('readmitted request removes the adjacent session full-read while checking ACL live',f=>{
 assert.equal(f.call('ui_context').ok,true);
 const result=f.call('ui_context');
 assert.equal(result.ok,true);
 assert.equal(result.gas_timing.session.reads,3);
 assert.equal(result.gas_timing.session.acl_checks,2);
 assert.equal(result.gas_timing.session.session_appends,1);
});
function activateSessionJournal(f,generation='fixture-generation-0001'){
 const config={...f.c,sessionStoreGeneration:generation,sessionStoreLayout:'segmented_v4'};
 const names=f.x.juogSessionV4Names_(config);
 f.add(names.tail,[['session_tail_json'],['[]']]);
 f.add(names.archive,[['block','previous_sha256','first_ms','last_ms','events_json','sha256']]);
 f.props.JUOG_PR15_CONFIG=JSON.stringify(f.c);
 const old=f.x.juogIsolatedSessionArchiveAudit();
 f.props.JUOG_V4_ROTATION_PLAN=JSON.stringify({from:f.c.sessionStoreGeneration,to:generation,
  predecessorProofSha256:old.proofSha256,approvalRef:'OFFLINE_FIXTURE'});
 const result=f.x.juogActivateApprovedIsolatedSessionGeneration();
 return {config,names,result};
}
function v4Request(f,config,actor,action='ui_context',payload={},jti=crypto.randomUUID().replaceAll('-','')){
 const time=Math.floor(f.now()/1000), token_iat=actor.issued??time;
 const deadline=token_iat+3600;
 return f.envelope(action,payload,{sub:actor.subject||'fictional-sub',iat:time,exp:Math.min(time+15,deadline),
  session:{sid:hash(actor.sid),jti,generation:config.sessionStoreGeneration,token_iat,deadline}});
}
function v4ActiveRows(f,config,names,{historical=0,active=0,actors=1}={}){
 const state=JSON.parse(f.props[names.anchor]),records=[];
 const at=f.now(),base=at-7200000,live=at-60000,size=128;
 for(let i=0;i<historical;i++){
  const sid=hash('old-'+(i%actors)),owner=hash('owner-'+(i%actors));
  records.push([base+i,'USE',sid,owner,Math.floor((base+i)/1000)+900,hash('hist-'+i).slice(0,32)]);
 }
 for(let i=0;i<active;i++){
  const a=i%actors,sid=hash('viewer-'+a),owner=hash(JSON.stringify([config.oidcIssuer,a?'user-'+a:'fictional-sub']));
  records.push([live+i,i<actors?'OPEN':'USE',sid,owner,Math.floor(live/1000)+3600,i<actors?'':hash('recent-'+i).slice(0,32)]);
 }
 let offset=0;
 for(;offset+size<=records.length;offset+=size){
  const entries=records.slice(offset,offset+size),raw=JSON.stringify(entries),first=entries[0][0],last=entries.at(-1)[0];
  const prior=state.archived,index=++state.blocks;
  state.archived=f.x.juogSessionV4Digest_(config.sessionStoreGeneration,index,prior,first,last,raw);
  f.tables[names.archive].appendRow([index,prior,first,last,raw,state.archived]);
 }
 const tail=JSON.stringify(records.slice(offset));
 f.tables[names.tail].rows[1][0]=tail;state.tail=hash(tail);state.last=records.at(-1)?.[0]??0;
 f.props[names.anchor]=JSON.stringify(state);
 return {issued:Math.floor(live/1000)};
}

test('segmented generation keeps original staged operation and denies all old sessions',f=>{
 const p=f.payload(),q={registration_id:p.registration_id,facility_code:p.facility_code,crf_type:p.crf_type,visit:p.visit};
 assert.equal(f.call('save_crf',{payload:p,expected_record_version:0,staged_save:true}).error,'SAVE_PENDING');
 const original=copy(f.tables.R1_Operations.rows),oldEnvelope=f.envelope('ui_context',{});
 const {config,names,result}=activateSessionJournal(f);
 assert.equal(f.x.juogPr15Entry_(oldEnvelope,f.c).error,'SESSION_STORE_UNAVAILABLE');
 assert.equal(f.x.juogPr15Entry_(oldEnvelope,config).error,'SESSION_INVALID');
 assert.equal(f.x.juogPr15Entry_(v4Request(f,config,{sid:'old-cookie'}),config).error,'SESSION_INVALID');
 assert.deepEqual(f.tables.R1_Operations.rows,original);
 assert.equal(result.previousEventCount,2);
 f.advance(1000);
 const actor={sid:'fresh-cookie',issued:Math.floor(f.now()/1000)};
 const call=(action,payload)=>f.x.juogPr15Entry_(v4Request(f,config,actor,action,payload),config);
 let reply=call('recovery_retry',{...q,submission_id:p.submission_id,staged_save:true});
 if(!reply.ok)reply=call('recovery_retry',{...q,submission_id:p.submission_id,staged_save:true});
 assert.equal(reply.ok,true,JSON.stringify(reply));
 assert.equal(reply.record_version,1);assert.equal(reply.audit_verified,true);
 const status=call('recovery_status',q).recovery;
 assert.equal(status.operations[0].uuid,p.submission_id);assert.equal(status.operations[0].version,1);
 assert.equal(call('recovery_retry',{...q,submission_id:p.submission_id}).error,'RECOVERY_RECONCILIATION_REQUIRED');
 assert.equal(f.tables.CRF_30d.rows.length,2);assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 assert.equal(f.tables.R1_Operations.rows.length,3);
 assert.equal(call('delete_draft',q).ok,true);
 assert.ok(f.x.juogSessionStoreV4_(f.x.getSpreadsheet_(),config).audit().events>0);
 assert.ok(f.tables[names.tail].rows[1][0].length>2);
});
test('active block seal preserves replay, logout and fresh ACL',f=>{
 const {config,names}=activateSessionJournal(f);f.advance(61000);
 const {issued}=v4ActiveRows(f,config,names,{active:127});
 const actor={sid:'viewer-0',issued},make=()=>v4Request(f,config,actor);
 const replay=make();
 assert.equal(f.x.juogPr15Entry_(replay,config).ok,true);
 assert.equal(f.tables[names.archive].rows.length,2);assert.equal(f.tables[names.tail].rows[1][0],'[]');
 assert.equal(f.x.juogPr15Entry_(replay,config).error,'ASSERTION_REPLAY');
 f.tables.V3_Users.rows[1][3]=false;
 assert.equal(f.x.juogPr15Entry_(make(),config).error,'ACL_DENIED');
 f.tables.V3_Users.rows[1][3]=true;
 const revoke=v4Request(f,config,actor,'session_revoke');
 assert.equal(f.x.juogPr15Entry_(revoke,config).revoked,true);
 assert.equal(f.x.juogPr15Entry_(make(),config).error,'SESSION_REVOKED');
 const stale=make();f.advance(15000);
 assert.equal(f.x.juogPr15Entry_(stale,config).error,'AUTH_EXPIRED');
});
test('segmented journal fails closed for active edits, gaps, rollback and incomplete seals',f=>{
 const {config,names}=activateSessionJournal(f);f.advance(61000);
 const {issued}=v4ActiveRows(f,config,names,{active:127}),actor={sid:'viewer-0',issued};
 const call=()=>f.x.juogPr15Entry_(v4Request(f,config,actor),config);
 const active=f.tables[names.tail],old=active.rows[1][0];active.rows[1][0]='[]';
 assert.equal(call().error,'SESSION_STORE_INVALID');active.rows[1][0]=old;
 active.rows.push(['unexpected']);
 assert.equal(call().error,'SESSION_STORE_INVALID');active.rows.pop();
 active.rows[1].push('unexpected');
 assert.equal(call().error,'SESSION_STORE_INVALID');active.rows[1].pop();
 const oldAnchor=f.props[names.anchor];assert.equal(call().ok,true);
 const archive=f.tables[names.archive],block=archive.rows.pop();
 assert.equal(call().error,'SESSION_STORE_INVALID');archive.rows.push(block);
 const saved=block[4];block[4]=saved.replace('"OPEN"','"REVOKE"');
 assert.equal(call().error,'SESSION_STORE_INVALID');block[4]=saved;
 const committed=f.props[names.anchor];f.props[names.anchor]=oldAnchor;
 assert.equal(call().error,'SESSION_STORE_INVALID');f.props[names.anchor]=committed;
 active.getRange=(r,...args)=>{const rr=Object.getPrototypeOf(active).getRange.call(active,r,...args);
  return r===2?{...rr,setValue:()=>{}}:rr;};
 assert.equal(call().error,'SESSION_STORE_INVALID');
 assert.equal(JSON.parse(f.props[names.anchor]).mode,'pending');
 assert.equal(call().error,'SESSION_STORE_INVALID');
 assert.equal(f.tables.R1_Operations.rows.length,1);
});
test('archive audit catches cold edits while hot reads use the trusted live-hour boundary',f=>{
 const {config,names}=activateSessionJournal(f);f.advance(61000);
 const {issued}=v4ActiveRows(f,config,names,{historical:12032,active:128,actors:4});
 const store=f.x.juogSessionStoreV4_(f.x.getSpreadsheet_(),config);
 assert.equal(store.audit().events,12160);
 f.tables[names.archive].rows[1][4]='[]';
 assert.equal(store.read().events.length,128);
 assert.throws(()=>store.audit(),/SESSION_STORE_INVALID/);
 assert.equal(f.x.juogPr15Entry_(v4Request(f,config,{sid:'viewer-0',issued}),config).ok,true);
 assert.throws(()=>f.x.juogIsolatedSessionArchiveAudit(),/SESSION_STORE_INVALID/);
 assert.equal(JSON.parse(f.props[names.anchor]).mode,'audit_hold');
 assert.equal(f.x.juogPr15Entry_(v4Request(f,config,{sid:'viewer-0',issued}),config).error,'SESSION_STORE_INVALID');
});

test('segmented-to-segmented rotation keeps an independently verifiable predecessor',f=>{
 const one=activateSessionJournal(f);f.advance(1000);
 const actor={sid:'once-used',issued:Math.floor(f.now()/1000)};
 assert.equal(f.x.juogPr15Entry_(v4Request(f,one.config,actor),one.config).ok,true);
 const oldTail=copy(f.tables[one.names.tail].rows),oldArchive=copy(f.tables[one.names.archive].rows);
 Object.assign(f.c,one.config);
 const two=activateSessionJournal(f,'fixture-generation-0002');
 f.advance(1000);
 assert.equal(f.x.juogPr15Entry_(v4Request(f,one.config,actor),one.config).error,'SESSION_STORE_UNAVAILABLE');
 assert.equal(f.x.juogPr15Entry_(v4Request(f,two.config,actor),two.config).error,'SESSION_INVALID');
 f.props.JUOG_V4_AUDIT_GENERATION=one.config.sessionStoreGeneration;
 assert.equal(f.x.juogAuditApprovedIsolatedSessionPredecessor().events,2);
 assert.deepEqual(f.tables[one.names.tail].rows,oldTail);
 assert.deepEqual(f.tables[one.names.archive].rows,oldArchive);
 f.props.JUOG_V4_AUDIT_GENERATION='OFFLINE_ONLY';
 assert.equal(f.x.juogAuditApprovedIsolatedSessionPredecessor().events,0);
 f.tables[one.names.tail].rows[1][0]='[]';
 f.props.JUOG_V4_AUDIT_GENERATION=one.config.sessionStoreGeneration;
 assert.throws(()=>f.x.juogAuditApprovedIsolatedSessionPredecessor(),/SESSION_STORE_INVALID/);
 assert.equal(JSON.parse(f.props[two.names.anchor]).mode,'audit_hold');
});
test('segmented admission load retains TEST01 ACL isolation and no 10,000-event ceiling',f=>{
 const facilities=4,actors=24;
 const {config,names}=activateSessionJournal(f);f.advance(7261000);
 const report={mode:'OFFLINE_NODE_IN_MEMORY_NO_NETWORK',facilities,actorsPerFacility:actors,
  historicalEvents:48000,liveEvents:4096,sessionBlockCapacity:128,scenarios:{}};
 function measure(build,ff,cc,issued){
  const load=[],outcomes={};
  const startDigest=ff.x.Utilities.computeDigest;
  for(let loadIndex=0;loadIndex<facilities*actors;loadIndex++){
   const person=loadIndex%actors,facility=Math.floor(loadIndex/actors);
   const sub=facility?'other-'+facility+'-'+person:person?'user-'+person:'fictional-sub';
   const actor={sid:facility?'other-'+facility+'-'+person:'viewer-'+person,issued,subject:sub};
   const registration='JUOG-'+(910+person), facilityCode=facility?'OTHER'+facility:'TEST01';
   if(sub!=='fictional-sub')ff.addAcl(sub,facility);
   if(!facility){
    ff.row('Registry',{registration_id:registration,facility_code:'TEST01',facility_name:'FICTIONAL',status:'ACTIVE',consent_date:'2026-01-01'});
    ff.tables.R1_CaseOwners.appendRow([registration,'TEST01',person?sub:'fictional-user',true]);
   }
   // Include equal proportions of admitted drafts, ACL denials and explicit
   // competing requests. The test lock is deterministic, not wall-clock load.
   const competing=loadIndex%13===12;
   if(competing)ff.lock(true);
   const p=sectionOp('load-fixture-case-'+loadIndex,{registration_id:registration,facility_code:facilityCode,
    data:{peri_registration_id:{type:'value',value:registration}}});
   let digests=0;
   ff.x.Utilities.computeDigest=(...args)=>{digests++;return startDigest(...args);};
   const t=performance.now();
   const response=ff.x.juogPr15Entry_(v4Request(ff,cc,actor,'save_section',p),cc);
   const elapsed=performance.now()-t;
   ff.lock(false);ff.x.Utilities.computeDigest=startDigest;
   const code=response.ok?'OK':response.error;
   outcomes[code]=(outcomes[code]||0)+1;
   if(facility&&!competing)assert.equal(code,'ACL_DENIED');
   if(competing)assert.equal(code,'LOCK_TIMEOUT');
   if(response.ok)load.push({elapsed,digests});
  }
  assert.ok(load.length>=1,JSON.stringify(outcomes));
  const percentile=(key,p)=>{const data=load.map(r=>r[key]).sort((a,b)=>a-b);
   return Math.round(data[Math.ceil(data.length*p)-1]*1000)/1000;};
  report.scenarios[build]={outcomes,successfulDrafts:load.length,
   syntheticNodeMsMedian:percentile('elapsed',0.5),syntheticNodeMsP95:percentile('elapsed',0.95),
   digestCallsMedian:percentile('digests',0.5),digestCallsP95:percentile('digests',0.95)};
 }
 function allow(ff){
  ff.addAcl=(subject,facility)=>ff.tables.V3_Users.appendRow(
   [ff.c.oidcIssuer,subject,subject,true,'facility',
    JSON.stringify([facility?'OTHER'+facility:'TEST01']),'2026-12-01']);
 }
 const baseline=fixture();baseline.advance(7261000);allow(baseline);allow(f);
 const seedBaseline=(history,active)=>{
  const ss=baseline.x.getSpreadsheet_(),store=baseline.x.juogSessionStoreB2_(ss,baseline.c);
  const rows=baseline.tables.V3_SessionEvents.rows,ttl=Math.floor(baseline.now()/1000)+3540;
  let chain=store.read().chain;
  for(let i=0;i<history+active;i++){
   const a=i%actors,isActive=i>=history,first=i<history+actors;
   const owner=hash(JSON.stringify([baseline.c.oidcIssuer,a?'user-'+a:'fictional-sub']));
   const e={kind:isActive&&first?'OPEN':'USE',sid:hash(isActive?'viewer-'+a:'old-'+a),
    owner,deadline:ttl,jti:isActive&&first?'':hash('legacy-'+i).slice(0,32)};
   const raw=JSON.stringify(e),seq=i+1;
   chain=store.hash(chain+'|'+seq+'|'+raw);rows.push([seq,raw,chain]);
  }
  baseline.props['JUOG_B2_HEAD_'+baseline.c.spreadsheetId]=(history+active)+':'+chain;
 };
 // Use a single same-size workload for an apples-to-apples call-count contrast.
 seedBaseline(8800,700);
 const comparison=fixture(),next=activateSessionJournal(comparison);comparison.advance(7261000);allow(comparison);
 const alike=v4ActiveRows(comparison,next.config,next.names,{historical:8800,active:700,actors});
 measure('legacy_9500',baseline,baseline.c,alike.issued);
 measure('segmented_9500',comparison,next.config,alike.issued);
 const atScale=v4ActiveRows(f,config,names,{historical:report.historicalEvents,active:report.liveEvents,actors});
 measure('segmented_52096',f,config,atScale.issued);
 const store=f.x.juogSessionStoreV4_(f.x.getSpreadsheet_(),config),verified=store.audit();
 assert.ok(verified.events>52096);
 report.verifiedAuditEvents=verified.events;
 report.physicalArchiveRows=f.tables[names.archive].rows.length-1;
 assert.ok(report.scenarios.segmented_9500.digestCallsMedian<report.scenarios.legacy_9500.digestCallsMedian/10);
 fs.writeFileSync(path.join(root,'..','v4-session-journal-load.json'),JSON.stringify(report,null,2)+'\n');
});

test('segmented normal stages finish without status fallback and remove a stored draft',f=>{
 const {config}=activateSessionJournal(f);f.advance(1000);
 const actor={sid:'normal-save',issued:Math.floor(f.now()/1000)};
 const call=(action,payload)=>f.x.juogPr15Entry_(v4Request(f,config,actor,action,payload),config);
 const p=f.payload(),q={registration_id:p.registration_id,facility_code:p.facility_code,crf_type:p.crf_type,visit:p.visit};
 assert.equal(call('save_draft',{...q,reporter_email:'fictional@example.invalid',draft_state:{zero:0}}).ok,true);
 const staged=call('save_crf',{payload:p,expected_record_version:0,staged_save:true});
 assert.equal(staged.error,'SAVE_PENDING');
 const timings=staged.gas_timing.session;
 assert.deepEqual(copy(timings.session_read_stages.map(x=>x.stage)),
  ['session_initial','session_use_baseline','session_use_readback','intent_before_append','intent_after_readback']);
 assert.equal(timings.session_read_stages.reduce((total,x)=>total+x.reads,0),timings.reads);
 const continued=call('recovery_retry',{...q,submission_id:p.submission_id,staged_save:true});
 assert.equal(continued.error,'SAVE_PENDING');
 const committed=call('recovery_retry',{...q,submission_id:p.submission_id,staged_save:true});
 assert.equal(committed.audit_verified,true);assert.equal(committed.record_version,1);
 const removed=call('delete_draft',q);
 assert.equal(removed.ok,true);assert.equal(removed.deleted,true);
 assert.equal(call('get_draft',{...q,reporter_email:'fictional@example.invalid'}).source_found,false);
 assert.equal(JSON.parse(f.tables.R1_DraftEvents.rows.at(-1)[0]).action,'delete_draft');
 assert.equal(f.tables.CRFSubmissionAudit.rows.length,2);
 assert.equal(f.tables.R1_Operations.rows.length,3);
});
test('protected history checkpoints reduce hashes and reject edited prefixes and bad suffixes',f=>{
 const target={registration_id:'JUOG-901',facility_code:'TEST01',crf_type:'perioperative_30d',visit:'30d'};
 const drafts=f.tables.R1_DraftEvents.rows,ops=f.tables.R1_Operations.rows;
 for(let i=0;i<784;i++){
  const data={peri_correction_reason:{type:'value',value:'fictional history '+i}};
  const event={action:'SECTION_SAVE',key:'JUOG-999|perioperative_30d|30d',section:'1',
   actor:'fictional-user',record_version:0,revision:i+1,operation_id:'fictional-operation-'+i,
   data,digest:hash(JSON.stringify(data))};
  const draft=JSON.stringify(event);
  const intent=JSON.stringify({kind:'INTENT',uuid:'unrelated-'+i,actor:'fictional-user',
   key:'JUOG-999|perioperative_30d|30d',digest:hash(String(i))});
  drafts.push([draft,hash(draft)]);
  ops.push([i+1,intent,hash(intent)]);
 }
 let calls=0;
 const real=f.x.Utilities.computeDigest;
 f.x.Utilities.computeDigest=(...args)=>{calls++;return real(...args);};
 assert.equal(f.call('get_sections',target).ok,true);
 const unsealedCalls=calls;calls=0;
 assert.equal(f.call('get_sections',target).ok,true);
 assert.ok(calls<unsealedCalls/3);
 console.log(JSON.stringify({fixtureRowsPerLedger:784,initialDigestCalls:unsealedCalls,checkpointDigestCalls:calls}));
 const savedDraft=drafts[1].slice(),editedDraft=JSON.parse(savedDraft[0]);
 editedDraft.data.peri_correction_reason.value='fictional changed history';
 editedDraft.digest=hash(JSON.stringify(editedDraft.data));
 const changed=JSON.stringify(editedDraft);
 drafts[1]=[changed,hash(changed)];
 assert.equal(f.call('get_sections',target).error,'DRAFT_STORE_INVALID');
 drafts[1]=savedDraft;
 const tail=drafts.at(-1).slice();
 drafts.at(-1)[1]='wrong-digest';
 assert.equal(f.call('get_sections',target).error,'DRAFT_STORE_INVALID');
 drafts[drafts.length-1]=tail;
 const savedOp=ops[1].slice(),changedOp=JSON.parse(savedOp[1]);
 changedOp.digest=hash('rewritten');
 const changedJson=JSON.stringify(changedOp);
 ops[1]=[savedOp[0],changedJson,hash(changedJson)];
 assert.equal(f.call('get_sections',target).error,'OPERATION_STORE_INVALID');
 ops[1]=savedOp;
 const removed=drafts.splice(765);
 assert.equal(f.call('get_sections',target).error,'DRAFT_STORE_INVALID');
 drafts.push(...removed);
 assert.equal(f.call('get_sections',target).ok,true);
});
test('expired assertion cannot initialize a history checkpoint',f=>{
 const rows=f.tables.R1_Operations.rows;
 for(let i=1;i<=64;i++){
  const raw=JSON.stringify({kind:'INTENT',uuid:'pending-other-'+i,actor:'fictional-user',
   key:'JUOG-999|perioperative_30d|30d',digest:hash(String(i))});
  rows.push([i,raw,hash(raw)]);
 }
 const real=f.x.Utilities.computeDigest;
 f.x.Utilities.computeDigest=(algorithm,value,...rest)=>{
  if(value===rows[64][1])f.advance(15000);
  return real(algorithm,value,...rest);
 };
 const target={registration_id:'JUOG-901',facility_code:'TEST01',crf_type:'perioperative_30d',visit:'30d'};
 assert.equal(f.call('get_sections',target).error,'AUTH_EXPIRED');
 assert.ok(!Object.keys(f.props).some(key=>key.startsWith('JUOG_HISTORY_V1_')));
});
console.log('ALL '+tests.length+' GROUPS PASSED');
fs.writeFileSync(path.join(root,'integration_evidence/endpoint_results.json'),JSON.stringify({mode:'OFFLINE_IN_MEMORY_REAL_SOURCE',test_groups:tests.length,tests,formal_uat_pass_delta:0,independent_qa_assessed_by_this_run:false},null,2)+'\n');
