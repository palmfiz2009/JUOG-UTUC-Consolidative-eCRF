/* PR15 candidate for the EXISTING undeployed project. Never run setupRegistry.+ * Disabled without separately provisioned approval/configuration and precreated tabs.
 * One project, one outer ScriptLock. Legacy token routing is absent from doPost.
 */
let JUOG_PR15_GUARD_ = null;
// A handle only, never cached cell values or authorization decisions. Lifetime is
// one locked request; getSpreadsheet_ still checks the configured workbook ID.
let JUOG_PR15_WORKBOOK_ = null;
const PR15_SCRIPT_='1_oVuL1i6Kmyu5egp-iDHIku-nN5JxoQ1ySPSluAsNc2gCFXGvBSJGDAR';
const PR15_SHEET_='1XaLdVGN39skmXVhiyPN-uOb9B8zjo3rmbNgYZCndJRs';
const PR15_STAGE_='PR15_ISOLATED_CRFS';
function pr15Hash_(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');}
// Script Properties are outside the sheet's edit boundary. This only replaces
// redundant per-row hashing of an exact, freshly read, previously verified
// prefix. It does not cache authorization, indexes, parsed events or results.
function pr15HistoryCheckpoint_(ss, ledger, rows, columns, error, deadline){
 const block=64, properties=PropertiesService.getScriptProperties();
 const key='JUOG_HISTORY_V1_'+ss.getId()+'_'+ledger;
 const stored=properties.getProperty(key);
 let count=0, root='', checkedBlocks=[];
 function blocksThrough(end){
  for(let start=checkedBlocks.length*block;start<end;start+=block){
   const values=rows.slice(start,start+block).map(row=>columns.map(column=>row[column]));
   checkedBlocks.push(pr15Hash_(JSON.stringify([key,start,values])));
  }
  return pr15Hash_(JSON.stringify([key,end,checkedBlocks]));
 }
 if(stored!==null){
  let head;
  try{head=JSON.parse(stored);}catch(_){throw Error(error);}
  if(!head||!Number.isSafeInteger(head.count)||head.count<block||head.count%block||
     head.count>rows.length||typeof head.root!=='string'||!/^[a-f0-9]{64}$/.test(head.root))throw Error(error);
  count=head.count;root=head.root;
  if(blocksThrough(count)!==root)throw Error(error);
 }
 return {count, sealVerifiedPrefix(){
  const next=rows.length-rows.length%block;
  if(next<=count)return;
  const value=JSON.stringify({count:next,root:blocksThrough(next)});
  if(properties.getProperty(key)!==stored)throw Error(error);
  deadline('ledger_checkpoint_before_publish');
  properties.setProperty(key,value);
  if(properties.getProperty(key)!==value)throw Error(error);
 }};
}
// Reuse service object handles within one locked request only. Every caller
// still reads live cells; never retain ACL, ownership, header or record values.
function pr15WorkbookHandles_(raw){
 const sheets=new Map();
 return {
  getId:()=>raw.getId(), getName:()=>raw.getName(),
  getSheetByName:name=>{
   if(sheets.has(name))return sheets.get(name);
   const sheet=raw.getSheetByName(name);
   if(sheet)sheets.set(name,sheet);
   return sheet;
  }
 };
}
function pr15Rows_(ss,name,required,match,lockedRows){
 const sh=ss.getSheetByName(name);if(!sh)throw Error('SCHEMA_MISSING');
 const rows=sh.getDataRange().getValues(),h=rows[0]||[];
 if(new Set(h).size!==h.length||required.some(k=>!h.includes(k)))throw Error('SCHEMA_INVALID');
 if(lockedRows)lockedRows.set(name,{sh,rows});
 const data=rows.slice(1);
 const index=match?h.indexOf(match.column):-1;
 if(match&&index<0)throw Error('SCHEMA_INVALID');
 return {sh,rows:(match?data.filter(r=>r[index]===match.value):data)
  .map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])))};
}
function pr15Pair_(p,draft){
 return p.crf_type==='perioperative_30d'&&p.visit==='30d'||p.crf_type==='day90'&&p.visit==='90d'||
  p.crf_type==='followup'&&(draft?p.visit==='followup':['6m','9m','12m','15m','18m','21m','24m'].includes(p.visit));
}
function pr15Records_(ss,id,measure=(_,run)=>run(),lockedRows,target){
 const names=[['CRF_30d','version_30d_read_ms'],['CRF_90d','version_90d_read_ms'],['CRF_Followup','version_followup_read_ms']];
 const targetSheet=target&&crfSheetForType_(target.crf_type);
 if(target&&!pr15Pair_(target,false))throw Error('VISIT_INVALID');
 let rows=[];
 for(const [name,stage] of names.filter(([name])=>!target||name===targetSheet))rows=rows.concat(measure(stage,()=>pr15Rows_(ss,name,
  ['submission_id','record_key','record_version','registration_id','facility_code','payload_json'],{column:'registration_id',value:id},lockedRows).rows));
 const versions={};
 const scopes=target?[[target.crf_type,[target.visit]]]:[['perioperative_30d',['30d']],['day90',['90d']],['followup',['6m','9m','12m','15m','18m','21m','24m']]];
 for(const [t,vs] of scopes)for(const v of vs)versions[[id,t,v].join('|')]=0;
 for(const key of Object.keys(versions)){
  const records=rows.filter(r=>r.record_key===key),numbers=records.map(r=>Number(r.record_version)).sort((a,b)=>a-b);
  if(numbers.some((v,i)=>!Number.isInteger(v)||v!==i+1))throw Error('VERSION_STORE_INVALID');
  versions[key]=records.length;
 }
 return {rows,versions};
}
function pr15Owner_(ss,who,p,metrics){
 if(!who||!who.enabled||who.role!=='facility'||JSON.stringify(who.facilities)!=='["TEST01"]')throw Error('ACL_DENIED');
 if(typeof p.registration_id!=='string'||!/^JUOG-\d{3,4}$/.test(p.registration_id))throw Error('SUBJECT_FORBIDDEN');
 if(p.facility_code&&p.facility_code!=='TEST01')throw Error('SUBJECT_FORBIDDEN');
 if(['actor','actor_auth','user_id','role','token'].some(k=>k in p))throw Error('ACTOR_OVERRIDE_DENIED');
 const match={column:'registration_id',value:p.registration_id};
 const ownerAt=Date.now();
 const owners=pr15Rows_(ss,'R1_CaseOwners',['registration_id','facility_code','user_id','enabled'],match).rows;
 if(metrics)metrics.owner_registry_acl_values_ms=(metrics.owner_registry_acl_values_ms||0)+Date.now()-ownerAt;
 if(owners.length!==1||owners[0].user_id!==who.id||owners[0].facility_code!=='TEST01'||![true,'TRUE'].includes(owners[0].enabled))throw Error('SUBJECT_FORBIDDEN');
 const registrationAt=Date.now();
 const reg=pr15Rows_(ss,'Registry',['registration_id','facility_code','status'],match).rows;
 if(metrics)metrics.owner_registry_case_values_ms=(metrics.owner_registry_case_values_ms||0)+Date.now()-registrationAt;
 if(reg.length!==1||reg[0].facility_code!=='TEST01'||reg[0].status!=='ACTIVE')throw Error('SUBJECT_FORBIDDEN');
 return registryInfo_(p.registration_id,reg[0]);
}
function pr15Journal_(ss,guard,metrics,deadline){
 const table=()=>pr15Rows_(ss,'R1_Operations',['sequence','event_json','digest']);
 let verifiedRows=[], sealedCount=0;
 function decode(t){
  const started=Date.now();let hashes=0;
  function sameRow(r,i){
   const prior=verifiedRows[i];
   return prior&&r&&prior.sequence===r.sequence&&prior.event_json===r.event_json&&prior.digest===r.digest;
  }
  const shared=verifiedRows.length&&verifiedRows.every((_,i)=>sameRow(t.rows[i],i));
  const checkpoint=shared?null:pr15HistoryCheckpoint_(ss,'R1_Operations',t.rows,
   ['sequence','event_json','digest'],'OPERATION_STORE_INVALID',deadline);
  if(checkpoint)sealedCount=checkpoint.count;
  const events=t.rows.map((r,i)=>{
  const prior=verifiedRows[i];
  if(shared&&sameRow(r,i))return prior.event;
  if(r.sequence!==i+1)throw Error('OPERATION_STORE_INVALID');
  if(i>=sealedCount){
   hashes++;
   const hashing=Date.now(),rowHash=pr15Hash_(r.event_json);
   if(metrics)metrics.operation_hash_ms+=Date.now()-hashing;
   if(r.digest!==rowHash)throw Error('OPERATION_STORE_INVALID');
  }
  const e=JSON.parse(r.event_json);if(!['INTENT','COMMIT'].includes(e.kind)||!e.uuid||!e.actor||!e.key||!e.digest)throw Error('OPERATION_STORE_INVALID');return e;
  });
  if(checkpoint)checkpoint.sealVerifiedPrefix();
  verifiedRows=t.rows.map((r,i)=>({...r,event:events[i]}));
  if(metrics){metrics.operation_hash_rows+=hashes;metrics.operation_verify_ms+=Date.now()-started;}
  return events;
 }
 function snapshot(){
  const started=Date.now(),t=table();
  if(metrics){metrics.operation_reads++;metrics.operation_sheet_ms+=Date.now()-started;}
  return t;
 }
 function read(lockedSnapshot){return decode(lockedSnapshot||snapshot());}
 function append(e, lockedBefore){
  const stage=e.kind==='INTENT'?'intent':'commit';
  const before=lockedBefore||snapshot(),old=decode(before),seq=old.length+1,json=JSON.stringify(e);
  // Authorize after the long prewrite read, immediately before mutation.
  guard(stage+'_before_append');
  const row=[seq,json,pr15Hash_(json)],writeAt=Date.now();
  before.sh.appendRow(row);
  const flushAt=Date.now();
  SpreadsheetApp.flush();
  if(metrics){
   metrics.operation_sheet_write_ms=(metrics.operation_sheet_write_ms||0)+flushAt-writeAt;
   metrics.operation_flush_ms=(metrics.operation_flush_ms||0)+Date.now()-flushAt;
  }
  const after=snapshot();
  if(after.rows.length!==seq||before.rows.some((r,i)=>r.sequence!==after.rows[i].sequence||
     r.event_json!==after.rows[i].event_json||r.digest!==after.rows[i].digest))throw Error('OPERATION_WRITE_UNCONFIRMED');
  if(JSON.stringify(decode(after)[seq-1])!==json)throw Error('OPERATION_WRITE_UNCONFIRMED');
  guard(stage+'_after_readback');
 }
 return {read,append,snapshot};
}
function pr15GasTrace_(fields){
 try{console.log(JSON.stringify(Object.assign({event:'isolated_gas_timing'},fields)));}catch(_){}
}
function pr15HasPending_(history,key){
 const committed=new Set(history.filter(e=>e.kind==='COMMIT').map(e=>e.uuid));
 return history.some(e=>e.kind==='INTENT'&&e.key===key&&!committed.has(e.uuid));
}
function juogPr15Entry_(envelope,c){
 const arrived=Date.now();
 if(!c||c.enabled!==true||c.stage!==PR15_STAGE_||c.scriptId!==PR15_SCRIPT_||c.spreadsheetId!==PR15_SHEET_||
  ScriptApp.getScriptId()!==PR15_SCRIPT_||c.notificationsDisabled!==true||c.sessionPolicy!=='isolated_gas_session_b2'||
  c.sessionStoreApproved!==true||c.bridgeIssuer!=='JUOG_PR15_FIXTURE'||c.audience!=='JUOG_PR15_GAS'||c.oidcIssuer!=='https://accounts.google.com'||
  !c.sessionStoreGeneration||c.sessionStoreGeneration==='d72bcf33-423d-4c4d-862d-2e2d69bc3edf'||
  ['qaRef','piRef','singleWriterRef','backupRef','b2PolicyRef'].some(k=>typeof c[k]!=='string'||!c[k].trim())||
  PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')!==PR15_SHEET_)return {ok:false,error:'INTEGRATION_NOT_APPROVED'};
 // Keep the writer wait short even when a formal-save assertion has an approved extended budget.
 // Busy requests return without touching storage; retry requires a fresh signature.
 const assertion=envelope&&envelope.identity_assertion;
 const trace=typeof assertion==='string'&&assertion.length<=8192?pr15Hash_(assertion).slice(0,24):null;
 let lock=null,waiting=null,acquired=null;
 const sessionMetrics={reads:0,sheet_ms:0,rows:0,hashed_rows:0,scan_ms:0,guards:0,
  expiry_kind:null,expiry_stage:null,session_appends:0,session_preappend_ms:0,session_append_ms:0,session_readback_ms:0,
  session_hash_ms:0,session_head_ms:0,
  acl_checks:0,acl_ms:0,owner_checks:0,owner_ms:0,operation_reads:0,operation_sheet_ms:0,
  operation_hash_rows:0,operation_hash_ms:0,operation_verify_ms:0};
 const measure=(stage,run)=>{
  const start=Date.now();
  try{return run();}finally{sessionMetrics[stage]=(sessionMetrics[stage]||0)+Date.now()-start;}
 };
 let verifying=null,verified=null,authorized=null,outcome='TRANSACTION_UNCONFIRMED',route=null,assertionExpires=null;
 const gasTiming={};
 try{
  verifying=Date.now();
  const auth=juogV3DecodeBridge_(envelope,c);
  verified=Date.now();
  assertionExpires=auth.expires*1000;
  let a=auth.request.action,p=auth.request.payload;
  const canonicalRetry=a==='recovery_retry';
  if(!p||typeof p!=='object'||Array.isArray(p))throw Error('REQUEST_INVALID');
  if('staged_save' in p && (typeof p.staged_save!=='boolean'||!['save_crf','recovery_retry'].includes(a)))throw Error('REQUEST_INVALID');
  const staged=p.staged_save===true;
  const allowed=['ui_context','session_revoke','backend_info','validate','get_crf_linkage','save_crf','save_draft','get_draft','delete_draft','read_crf','request_status','recovery_status','recovery_retry','get_sections','save_section'];
  if(!allowed.includes(a))throw Error('ROUTE_DENIED');
  route=a;
  lock=LockService.getScriptLock();waiting=Date.now();
  if(!lock.tryLock(1000)){outcome='LOCK_TIMEOUT';return {ok:false,error:outcome};}
  acquired=Date.now();
  // The signature and request hash were verified without holding the writer
  // lock. Recheck the same deadline after waiting, before touching any ledger.
  if(Date.now()>=assertionExpires){
   sessionMetrics.expiry_kind='ASSERTION_DEADLINE';sessionMetrics.expiry_stage='lock_acquired';throw Error('AUTH_EXPIRED');
  }
  const sheetOpenAt=Date.now();
  const ss=pr15WorkbookHandles_(SpreadsheetApp.openById(c.spreadsheetId));
  sessionMetrics.spreadsheet_open_ms=Date.now()-sheetOpenAt;
  JUOG_PR15_WORKBOOK_={id:c.spreadsheetId,ss};
  const gate=juogSessionGateB2_(ss,c,auth,sessionMetrics),who=gate.who;
  const bind=r=>{
   outcome=r.ok===true?'OK':(['AUTH_EXPIRED','AUTH_INVALID','SESSION_INVALID','SESSION_REVOKED','ACL_DENIED',
    'ACL_CHANGED','LOCK_TIMEOUT','SAVE_PENDING','VERSION_CONFLICT','SUBMISSION_ID_CONFLICT',
    'DRAFT_CONFLICT','TRANSACTION_UNCONFIRMED','PENDING_OPERATION'].includes(r.error)?r.error:'REJECTED');
   return Object.assign(r,{spreadsheet_id:c.spreadsheetId,script_id:c.scriptId,integration_stage:PR15_STAGE_,generation:c.sessionStoreGeneration,role:who&&who.role,facility_code:'TEST01',gas_timing:gasTiming});
  };
  if(gate.response)return bind(gate.response);
  if(!who||!who.enabled||who.role!=='facility'||JSON.stringify(who.facilities)!=='["TEST01"]')throw Error('ACL_DENIED');
  authorized=Date.now();
  JUOG_PR15_GUARD_=gate.guard;
  const respond=(r,stage='response')=>{JUOG_PR15_GUARD_(stage);return bind(r);};
  if(a==='ui_context'||a==='backend_info'){
   if(Object.keys(p).length)throw Error('REQUEST_INVALID');
   // The session append readback and live ACL guard already ran. No
   // workbook operation occurs between that guard and this response.
   gate.deadline('context_response');
   return bind({ok:true,backend_version:BACKEND_VERSION,user_id:who.id,facilities:who.facilities,business_writes_allowed:true,environment:'TEST'});
  }
  let q=a==='save_crf'?p.payload:p; if(!q||typeof q!=='object'||Array.isArray(q))throw Error('REQUEST_INVALID');
  function checkOwner(){
   const started=Date.now();sessionMetrics.owner_checks++;
   try{return pr15Owner_(ss,who,q,sessionMetrics);}finally{sessionMetrics.owner_ms+=Date.now()-started;}
  }
  const subject=checkOwner();gate.deadline('initial_owner_check');
  JUOG_PR15_GUARD_=(stage='business_write')=>{
   gate.guard(stage);checkOwner();gate.deadline(stage+'_after_owner');
  };
  if(['save_crf','save_draft'].includes(a)){
   if(q.facility_code!=='TEST01')throw Error('SUBJECT_FORBIDDEN');
   if(q.reporter_email!=='fictional@example.invalid')throw Error('FICTIONAL_CONTACT_REQUIRED');
  }
  const journal=pr15Journal_(ss,JUOG_PR15_GUARD_,sessionMetrics,gate.deadline),journalStarted=Date.now();
  const historySnapshot=staged?journal.snapshot():null;
  const history=journal.read(historySnapshot);
  sessionMetrics.operation_read_ms=Date.now()-journalStarted;
  const sourceKey=[q.registration_id,'perioperative_30d','30d'].join('|');
  if(a==='get_crf_linkage'){
   if(pr15HasPending_(history,sourceKey))throw Error('PENDING_OPERATION');
   return respond(getCrfLinkage_(q));
  }
  if(a==='get_sections'||a==='save_section'){
   const dk=[q.registration_id,q.crf_type,q.visit].join('|');
   if(pr15HasPending_(history,dk))throw Error('PENDING_OPERATION');
   return respond(Object.assign(pr15SectionDraft_(ss,who,q,a,JUOG_PR15_GUARD_,sessionMetrics,gate.deadline,measure),{user_id:who.id}),'draft_response');
  }
  if(a==='request_status'){
   const matches=history.filter(e=>e.uuid===p.submission_id);
   if(!matches.length)return respond({ok:true,state:'UNKNOWN'});
   if(matches.some(e=>e.actor!==who.id||!e.key.startsWith(p.registration_id+'|')))throw Error('SUBJECT_FORBIDDEN');
   const commits=matches.filter(e=>e.kind==='COMMIT');
   if(commits.length>1)throw Error('OPERATION_STORE_INVALID');
   return respond({ok:true,state:commits.length?'COMMITTED_RECHECK_REQUIRED':'UNCONFIRMED',receipt:commits.length?commits[0].receipt:null});
  }
  let recoveryRecords=null,lockedCrfRows;
  if(a==='recovery_status'||a==='recovery_retry'){
   if(Object.keys(p).some(k=>!['registration_id','facility_code','crf_type','visit','submission_id',...(a==='recovery_retry'?['staged_save']:[])].includes(k)))throw Error('REQUEST_INVALID');
   if(!pr15Pair_(q,false))throw Error('VISIT_INVALID');
   // No business write occurs between these reads, reconciliation, and the
   // version baseline below. Reuse only this locked request's fresh snapshot.
   // Authorization guards and postwrite readbacks remain live and uncached.
   if(a==='recovery_retry')lockedCrfRows=new Map();
   recoveryRecords=pr15Records_(ss,q.registration_id,measure,lockedCrfRows,a==='recovery_status'?q:undefined);
   const recovery=measure('crf_recovery_reconcile_ms',()=>pr15Recovery_(ss,journal,who,q,{history,records:recoveryRecords,lockedRows:lockedCrfRows}));
   if(a==='recovery_status')return respond({ok:true,recovery});
   const selected=recovery.operations.filter(x=>x.uuid===p.submission_id);
   if(recovery.state!=='RETRY_ALLOWED'||selected.length!==1||selected[0].state!=='RETRY_ALLOWED')throw Error('RECOVERY_RECONCILIATION_REQUIRED');
   const original=history.filter(e=>e.kind==='INTENT'&&e.uuid===p.submission_id&&e.actor===who.id);
   if(original.length!==1||!original[0].payload||pr15Hash_(JSON.stringify(original[0].payload))!==original[0].digest)throw Error('RECOVERY_RECONCILIATION_REQUIRED');
   const canonical=original[0].payload;
   if(canonical.registration_id!==q.registration_id||canonical.crf_type!==q.crf_type||
      canonical.visit!==q.visit||canonical.facility_code!=='TEST01'||
      ['actor','actor_auth','user_id','role','token'].some(k=>k in canonical))
    throw Error('RECOVERY_RECONCILIATION_REQUIRED');
   // The request target already had a live ownership check. The canonical
   // payload proves the same target; every mutation rechecks live ownership.
   q=JSON.parse(JSON.stringify(canonical));p={payload:q,expected_record_version:original[0].expected,staged_save:staged};a='save_crf';
   gate.deadline('canonical_owner_binding');
  }
  const records=recoveryRecords||(a==='validate'||a==='read_crf'||a==='save_crf'?
   pr15Records_(ss,q.registration_id,measure,undefined,a==='read_crf'?q:undefined):null);
  if(a==='validate'){
   const versions={...records.versions};
   for(const [key,current] of Object.entries(versions)){
    if(!pr15HasPending_(history,key))continue;
    const intents=history.filter(e=>e.kind==='INTENT'&&e.key===key&&
     !history.some(c=>c.kind==='COMMIT'&&c.uuid===e.uuid));
    if(intents.length!==1)throw Error('OPERATION_STORE_INVALID');
    const {expected,uuid}=intents[0],body=records.rows.filter(r=>r.record_key===key&&r.submission_id===uuid);
    if(!Number.isInteger(expected)||expected<0||body.length>1||current!==expected+body.length)
     throw Error('RECOVERY_RECONCILIATION_REQUIRED');
    versions[key]=expected;
   }
   return respond(Object.assign(validateSubject_(q),{record_versions:versions}));
  }
  if(a==='read_crf'){
   if(!pr15Pair_(q,false))throw Error('VISIT_INVALID');
   const key=[q.registration_id,q.crf_type,q.visit].join('|');
   if(pr15HasPending_(history,key))throw Error('PENDING_OPERATION');
   return respond({ok:true,record_key:key,record_version:records.versions[key],records:records.rows.filter(r=>r.record_key===key)});
  }
  if(a==='delete_draft'&&('committed_submission_id' in q||'committed_version' in q)){
   if(!pr15Pair_(q,false)||Object.keys(q).some(k=>!['registration_id','facility_code','crf_type','visit','committed_submission_id','committed_version'].includes(k))||
    q.facility_code!=='TEST01'||typeof q.committed_submission_id!=='string'||!q.committed_submission_id||
    !Number.isInteger(q.committed_version)||q.committed_version<1)throw Error('REQUEST_INVALID');
   const snapshot=pr15Records_(ss,q.registration_id,measure,undefined,q);
   const verified=pr15Recovery_(ss,journal,who,q,{history,records:snapshot});
   const matched=verified.operations.filter(e=>e.uuid===q.committed_submission_id&&e.state==='SAVED'&&e.audit_verified===true&&e.version===q.committed_version);
   const currentVersion=snapshot.versions[verified.record_key];
   if(verified.state!=='SAVED'||matched.length!==1||currentVersion!==q.committed_version)throw Error('RECOVERY_RECONCILIATION_REQUIRED');
   const scope={registration_id:q.registration_id,facility_code:q.facility_code,crf_type:q.crf_type,visit:q.visit};
   return respond(pr15SectionDraft_(ss,who,scope,a,JUOG_PR15_GUARD_,sessionMetrics,gate.deadline,measure,
    {submissionId:q.committed_submission_id,committedVersion:q.committed_version,currentVersion}),'draft_response');
  }
  if(a!=='save_crf'){
   if(!pr15Pair_(q,true))throw Error('VISIT_INVALID');
   // Bind draft to original principal even after a case assignment is transferred.
   if(containsDirectIdentifier_(q))throw Error('DIRECT_IDENTIFIER_NOT_ALLOWED');
   const key=[q.registration_id,q.crf_type,q.visit].join('|');
   if(a==='delete_draft'&&pr15HasPending_(history,key))throw Error('PENDING_OPERATION');
   const owners=pr15Rows_(ss,'R1_DraftOwners',['draft_key','user_id']);
   const own=owners.rows.filter(r=>r.draft_key===key);
   if(own.length>1||own.length===1&&own[0].user_id!==who.id)throw Error('SUBJECT_FORBIDDEN');
   const before=pr15Rows_(ss,'CRF_Drafts',CRF_DRAFT_HEADERS).rows.filter(r=>r.draft_key===key);
   if(before.length>1||before.length&&!own.length)throw Error('UNTRACKED_DRAFT');
   if(!own.length&&a==='save_draft'){
    gate.guard();owners.sh.appendRow([key,who.id]);SpreadsheetApp.flush();
    const check=pr15Rows_(ss,'R1_DraftOwners',['draft_key','user_id']).rows.filter(r=>r.draft_key===key);
    if(check.length!==1||check[0].user_id!==who.id)throw Error('DRAFT_WRITE_UNCONFIRMED');
   }
   JUOG_PR15_GUARD_('legacy_draft_before_mutation');
   const result=({save_draft:saveDraft_UnderLock_,get_draft:getDraft_UnderLock_,delete_draft:deleteDraft_UnderLock_})[a](q);
   if(result.ok&&a!=='get_draft'){
    const after=pr15Rows_(ss,'CRF_Drafts',CRF_DRAFT_HEADERS).rows.filter(r=>r.draft_key===key);
    if(a==='delete_draft'?after.length!==0:after.length!==1||after[0].draft_json!==JSON.stringify(q.draft_state))throw Error('DRAFT_WRITE_UNCONFIRMED');
    const audit=pr15Rows_(ss,'R1_DraftEvents',['event_json','digest']);
    const event=JSON.stringify({action:a,key,actor:who.id,at:new Date().toISOString(),digest:pr15Hash_(JSON.stringify(q))});
    JUOG_PR15_GUARD_('legacy_draft_audit_before_append');audit.sh.appendRow([event,pr15Hash_(event)]);SpreadsheetApp.flush();
    const verified=pr15Rows_(ss,'R1_DraftEvents',['event_json','digest']).rows;
    if(verified.length!==audit.rows.length+1||verified[verified.length-1].event_json!==event)throw Error('DRAFT_AUDIT_UNCONFIRMED');
   }
   return respond(result);
  }
  if(Object.keys(p).some(k=>!['payload','expected_record_version','staged_save'].includes(k)))throw Error('REQUEST_INVALID');
  if(!pr15Pair_(q,false))throw Error('VISIT_INVALID');
  const key=[q.registration_id,q.crf_type,q.visit].join('|'),uuid=q.submission_id;
  if(q.record_key!==key||typeof uuid!=='string'||!uuid.trim()||!Number.isInteger(p.expected_record_version)||p.expected_record_version<0)throw Error('SUBMISSION_METADATA_INVALID');
  if(!['初回報告','訂正報告'].includes(q.submission_kind)||!q.data||typeof q.data!=='object'||Array.isArray(q.data)||!Object.keys(q.data).length)throw Error('PAYLOAD_INVALID');
  if(containsDirectIdentifier_(q))throw Error('DIRECT_IDENTIFIER_NOT_ALLOWED');
  if(q.crf_type!=='perioperative_30d'&&q.data.source_30d_linked===true&&pr15HasPending_(history,sourceKey))
   throw Error('PENDING_OPERATION');
  const clinical=juogClinicalValidate_(q);
  if(!clinical.ok)return respond({ok:false,error:'CLINICAL_VALIDATION_FAILED',validation:clinical});
  const digest=pr15Hash_(JSON.stringify(q)),mine=history.filter(e=>e.uuid===uuid),intents=mine.filter(e=>e.kind==='INTENT'),commits=mine.filter(e=>e.kind==='COMMIT');
  const pending=phase=>({ok:false,error:'SAVE_PENDING',staged_continuation:{
   phase,submission_id:uuid,record_key:key,record_version:p.expected_record_version,digest}});
  if(intents.length>1||commits.length>1||commits.length&&!intents.length)throw Error('OPERATION_STORE_INVALID');
  if(mine.some(e=>e.actor!==who.id||e.key!==key||e.digest!==digest||e.expected!==p.expected_record_version))throw Error('SUBMISSION_ID_CONFLICT');
  if(commits.length&&records.rows.filter(r=>r.submission_id===uuid&&r.record_key===key&&r.payload_json===JSON.stringify(q)).length!==1)throw Error('COMMITTED_RECORD_MISSING');
  if(!intents.length){
   if(records.rows.some(r=>r.submission_id===uuid))throw Error('UNTRACKED_SUBMISSION');
   if(pr15HasPending_(history,key))throw Error('PENDING_OPERATION');
   if(records.versions[key]!==p.expected_record_version)throw Error('VERSION_CONFLICT');
   if(q.submission_kind==='初回報告'&&p.expected_record_version!==0||q.submission_kind==='訂正報告'&&(p.expected_record_version===0||!String(q.correction_reason||'').trim()))throw Error('VERSION_KIND_INVALID');
   const validation=validateCrfHardStops_(q,subject);if(!validation.ok)return respond(validation);
   const linkage=validateDay90SourceLink_(q);if(!linkage.ok)return respond(linkage);
   journal.append({kind:'INTENT',uuid,key,digest,payload:JSON.parse(JSON.stringify(q)),actor:who.id,facility:'TEST01',expected:p.expected_record_version,at:new Date().toISOString()},historySnapshot);
   // No success receipt until body, audit and COMMIT are independently verified.
   // A fresh signed request must resume the server-held canonical UUID.
   // journal.append just read back the committed bytes and ran the same
   // live session/ACL/owner guard. No I/O intervenes before this reply.
   if(staged)return bind(pending('intent_recorded'));
  }
  gate.guard('before_crf_processing');
  // Canonical retries already read all three CRF sheets in this same lock.
  // No CRF mutation intervenes. Keep write guards and readbacks live.
  // Leave margin for the next mutation's guard, audit I/O and verification.
  // This is a scheduling threshold only. Every deadline check still applies.
  const remaining=()=>Math.min(auth.expires,auth.session.deadline)*1000-Date.now();
  const result=saveCrf_UnderLock_({payload:q},measure,lockedCrfRows,subject,
   staged&&!commits.length?()=>remaining()<6000:undefined);
  if(staged&&result.error==='STAGED_BODY_WRITTEN')return respond(pending('body_recorded'),'body_response');
  if(staged&&result.error==='STAGED_AUDIT_WRITTEN')return respond(pending('body_audit_recorded'),'body_audit_response');
  if(!result.ok)return respond(result);
  if(result.record_version!==p.expected_record_version+1||result.audit_verified!==true)throw Error('RECEIPT_MISMATCH');
  if(staged&&!commits.length&&!records.rows.some(r=>r.submission_id===uuid))
   return respond(pending('body_audit_recorded'),'body_audit_response');
  const receipt=Object.assign({},result,canonicalRetry?{canonical_intent_digest:digest}:{},
   staged?{section_draft_cleanup_supported:true}:{});
  if(commits.length)return respond(receipt,'existing_commit_response');
  // A staged canonical retry cannot append an INTENT. Reuse the operation
  // baseline acquired under this same writer lock when only COMMIT remains.
  // The immediate live guard and complete independent readback still run.
  const commitBaseline=result.existing===true?historySnapshot:null;
  journal.append({kind:'COMMIT',uuid,key,digest,actor:who.id,facility:'TEST01',expected:p.expected_record_version,at:new Date().toISOString(),receipt:result},commitBaseline);
  return bind(receipt);
 }catch(e){
  if(e.message==='AUTH_EXPIRED'&&!sessionMetrics.expiry_stage){
   sessionMetrics.expiry_kind='ASSERTION_DEADLINE';sessionMetrics.expiry_stage='signature_verification';
  }
  const safe=['AUTH_REQUIRED','AUTH_INVALID','AUTH_EXPIRED','REQUEST_SIGNATURE_MISMATCH','SESSION_REQUIRED','SESSION_INVALID','SESSION_REVOKED','ASSERTION_REPLAY','SESSION_STORE_UNAVAILABLE','SESSION_STORE_INVALID','SESSION_STORE_FULL','ACL_DENIED','ACL_CHANGED','SUBJECT_FORBIDDEN','ACTOR_OVERRIDE_DENIED','ROUTE_DENIED','REQUEST_INVALID','VISIT_INVALID','SUBMISSION_METADATA_INVALID','PAYLOAD_INVALID','DIRECT_IDENTIFIER_NOT_ALLOWED','SUBMISSION_ID_CONFLICT','VERSION_CONFLICT','VERSION_KIND_INVALID','PENDING_OPERATION','UNTRACKED_SUBMISSION','SCHEMA_MISSING','SCHEMA_INVALID','VERSION_STORE_INVALID','OPERATION_STORE_INVALID','OPERATION_WRITE_UNCONFIRMED','RECEIPT_MISMATCH'];
  outcome=safe.concat(['UNTRACKED_DRAFT','DRAFT_WRITE_UNCONFIRMED','DRAFT_AUDIT_UNCONFIRMED','COMMITTED_RECORD_MISSING','FICTIONAL_CONTACT_REQUIRED','RECOVERY_RECONCILIATION_REQUIRED','DRAFT_STORE_INVALID','DRAFT_CONFLICT','DRAFT_DATA_INVALID']).includes(e.message)?e.message:'TRANSACTION_UNCONFIRMED';
  return verified===null?{ok:false,error:outcome}:{ok:false,error:outcome,gas_timing:gasTiming};
 }finally{
  if(acquired!==null){
   JUOG_PR15_GUARD_=null;JUOG_PR15_WORKBOOK_=null;lock.releaseLock();
  }
  const released=Date.now();
  Object.assign(gasTiming,{trace,wait_ms:waiting===null||acquired===null?null:acquired-waiting,
   signature_ms:verified===null?null:verified-verifying,held_ms:acquired===null?null:released-acquired,
   total_ms:released-arrived,session:sessionMetrics});
  pr15GasTrace_({trace,arrived_ms:arrived,waiting_ms:waiting,acquired_ms:acquired,verifying_ms:verifying,
   verified_ms:verified,authorized_ms:authorized,released_ms:released,returned_ms:Date.now(),
   held_ms:acquired===null?null:released-acquired,outcome,route,assertion_expires_ms:assertionExpires,session:sessionMetrics});
 }
}
