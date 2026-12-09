/* Append-only section drafts: each row is both the complete section and its audit.
 * Called only inside juogPr15Entry_'s signed ACL/session/owner-checked ScriptLock.
 * No Registry/CRF/version writes, no legacy token endpoint, no email. */
function pr15Canonical_(v){
 if(v===null||typeof v!=='object')return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(pr15Canonical_).join(',')+']';
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+pr15Canonical_(v[k])).join(',')+'}';
}
function pr15ValidateSectionData_(page,q){
 if(!PR15_SECTIONS_[page]||!PR15_SECTIONS_[page][q.section])throw Error('DRAFT_DATA_INVALID');
 if(!q.data||Array.isArray(q.data)||typeof q.data!=='object'||JSON.stringify(q.data).length>100000||containsDirectIdentifier_(q.data))throw Error('DRAFT_DATA_INVALID');
 const patterns=PR15_SECTIONS_[page][q.section].keys;
 for(const k of Object.keys(q.data)){
  if(!patterns.some(p=>p.endsWith('*')?k.startsWith(p.slice(0,-1)):p===k))throw Error('DRAFT_DATA_INVALID');
  const v=q.data[k];
  if(!v||typeof v!=='object'||!['value','date','datetime'].includes(v.type)||!Object.prototype.hasOwnProperty.call(v,'value')||Object.keys(v).some(x=>!['type','value'].includes(x)))throw Error('DRAFT_DATA_INVALID');
  if(v.type==='date'&&(typeof v.value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.value)||!Number.isFinite(Date.parse(v.value))||new Date(v.value).toISOString().slice(0,10)!==v.value))throw Error('DRAFT_DATA_INVALID');
  if(v.type==='datetime'&&(typeof v.value!=='string'||!Number.isFinite(Date.parse(v.value))))throw Error('DRAFT_DATA_INVALID');
  if(k.endsWith('_reporter_email')&&v.value&&v.value!=='fictional@example.invalid')throw Error('DRAFT_DATA_INVALID');
  if(k.endsWith('_registration_id')&&v.value!==q.registration_id)throw Error('DRAFT_DATA_INVALID');
  if(k==='fu_visit_month'&&v.value!==q.visit.replace('m','ヶ月')+(q.visit==='24m'?'（終了）':''))throw Error('DRAFT_DATA_INVALID');
 }
}
function pr15SectionDraft_(ss,who,q,action,guard,metrics,deadline,measure,retirement){
 const page={perioperative_30d:'peri',day90:'d90',followup:'fu'}[q.crf_type];
 if(!page||!pr15Pair_(q,false))throw Error('VISIT_INVALID');
 const allowed=['registration_id','facility_code','crf_type','visit'];
 if(action==='save_section')allowed.push('section','data','operation_id','expected_revision','record_version');
 if(Object.keys(q).some(k=>!allowed.includes(k)))throw Error('REQUEST_INVALID');
 const key=[q.registration_id,q.crf_type,q.visit].join('|');
 const recordReadStarted=Date.now();
 const version=retirement?retirement.currentVersion:pr15Records_(ss,q.registration_id,measure,undefined,q).versions[key];
 if(metrics)metrics.draft_version_read_ms=Date.now()-recordReadStarted;
 const table=()=>pr15Rows_(ss,'R1_DraftEvents',['event_json','digest']);
 function read(snapshot){
  const state={},events=new Map(),hashes=new Map(),retired=new Map();
  const checkpoint=pr15HistoryCheckpoint_(ss,'R1_DraftEvents',snapshot.rows,
   ['event_json','digest'],'DRAFT_STORE_INVALID',deadline);
  let hashMs=0;
  const hashValue=value=>{
   const start=Date.now(),result=pr15Hash_(value);
   hashMs+=Date.now()-start;
   return result;
  };
  for(let i=0;i<snapshot.rows.length;i++){
   const row=snapshot.rows[i],sealed=i<checkpoint.count;
   if(!sealed&&row.digest!==hashValue(row.event_json))throw Error('DRAFT_STORE_INVALID');
   const e=JSON.parse(row.event_json);
   if(e.action==='SECTION_RETIRE_AFTER_COMMIT'){
    if(!e.submission_id||!e.key||!e.actor||!Number.isInteger(e.record_version)||e.record_version<0||
      !Number.isInteger(e.retired_sections)||e.retired_sections<0||retired.has(e.submission_id))throw Error('DRAFT_STORE_INVALID');
    retired.set(e.submission_id,e);
   }
   if(e.action!=='SECTION_SAVE')continue;
   if(!e.key||!e.actor||!Number.isInteger(e.record_version)||!Number.isInteger(e.revision)||!e.operation_id||!e.data||events.has(e.operation_id))throw Error('DRAFT_STORE_INVALID');
   if(!sealed){
    const canonical=pr15Canonical_(e.data);
    if(!hashes.has(canonical))hashes.set(canonical,hashValue(canonical));
    if(e.digest!==hashes.get(canonical))throw Error('DRAFT_STORE_INVALID');
   }
   events.set(e.operation_id,e);
   if(e.key!==key)continue;
   if(e.actor!==who.id)throw Error('SUBJECT_FORBIDDEN');
   try{pr15ValidateSectionData_(page,Object.assign({},q,{section:e.section,data:e.data}));}catch(_){throw Error('DRAFT_STORE_INVALID');}
   if(e.record_version!==version)continue;
   if(!PR15_SECTIONS_[page][e.section]||e.revision!==(state[e.section]?.revision||0)+1)throw Error('DRAFT_STORE_INVALID');
   if(Object.keys(e.data).some(k=>!PR15_SECTIONS_[page][e.section].keys.includes(k)))throw Error('DRAFT_STORE_INVALID');
   state[e.section]=e;
  }
  checkpoint.sealVerifiedPrefix();
  if(metrics)metrics.draft_ledger_hash_ms=hashMs;
  return {state,events,retired};
 }
 // Request-local snapshots under the existing single-writer lock only.
 // Keep both fresh reads and every authorization guard; avoid redundant full
 // sheet scans while the same locked request has made no intervening write.
 const readStarted=Date.now(),before=table(),readComplete=Date.now(),current=read(before);
 if(metrics){
  metrics.draft_rows=before.rows.length;
  metrics.draft_ledger_read_ms=readComplete-readStarted;
  metrics.draft_ledger_verify_ms=Date.now()-readComplete;
 }
 const response=()=>({ok:true,record_key:key,record_version:version,sections:current.state,audit_verified:true});
 if(action==='get_sections')return response();
 function append(event){
  const json=JSON.stringify(event),rowDigest=pr15Hash_(json);guard('draft_before_append');const count=before.rows.length;
  const appendStarted=Date.now();
  before.sh.appendRow([json,rowDigest]);
  const flushStarted=Date.now();
  SpreadsheetApp.flush();
  if(metrics){
   metrics.draft_sheet_write_ms=flushStarted-appendStarted;
   metrics.draft_flush_ms=Date.now()-flushStarted;
   metrics.draft_append_ms=Date.now()-appendStarted;
  }
  const readbackStarted=Date.now(),after=table();
  if(after.rows.length!==count+1||after.rows[count].event_json!==json||after.rows[count].digest!==rowDigest)throw Error('DRAFT_WRITE_UNCONFIRMED');
  // Keep an independent live readback of both the new row and the verified prefix.
  if(before.rows.some((r,i)=>r.event_json!==after.rows[i].event_json||r.digest!==after.rows[i].digest))throw Error('DRAFT_STORE_INVALID');
  if(metrics)metrics.draft_readback_ms=Date.now()-readbackStarted;
 }
 if(retirement){
  const {submissionId,committedVersion}=retirement,recordVersion=committedVersion-1;
  const retiredSections=new Set([...current.events.values()].filter(e=>e.key===key&&e.actor===who.id&&e.record_version===recordVersion).map(e=>e.section)).size;
  const prior=current.retired.get(submissionId);
  if(prior&&(prior.key!==key||prior.actor!==who.id||prior.record_version!==recordVersion||prior.retired_sections!==retiredSections))throw Error('DRAFT_STORE_INVALID');
  if(!prior)append({action:'SECTION_RETIRE_AFTER_COMMIT',key,actor:who.id,submission_id:submissionId,
   record_version:recordVersion,retired_sections:retiredSections,at:new Date().toISOString()});
  return {ok:true,deleted:retiredSections>0,audit_verified:true,record_key:key,record_version:committedVersion,
   submission_id:submissionId,retired_sections:retiredSections,existing:!!prior};
 }
 if(!PR15_SECTIONS_[page][q.section]||typeof q.operation_id!=='string'||!/^[-a-zA-Z0-9]{16,80}$/.test(q.operation_id)||!Number.isInteger(q.expected_revision)||q.expected_revision<0||q.record_version!==version)throw Error('DRAFT_CONFLICT');
 pr15ValidateSectionData_(page,q);
 if(Object.keys(q.data).some(k=>!PR15_SECTIONS_[page][q.section].keys.includes(k)))throw Error('DRAFT_DATA_INVALID');
 const digest=pr15Hash_(pr15Canonical_(q.data)),e=current.events.get(q.operation_id);
 if(e){
  if(e.actor!==who.id||e.key!==key||e.section!==q.section||e.digest!==digest||e.record_version!==version||e.revision!==q.expected_revision+1)throw Error('DRAFT_CONFLICT');
  if(current.state[q.section]?.operation_id!==q.operation_id)throw Error('DRAFT_CONFLICT');
  return Object.assign(response(),{receipt:e,existing:true});
 }
 if((current.state[q.section]?.revision||0)!==q.expected_revision)throw Error('DRAFT_CONFLICT');
 const event={action:'SECTION_SAVE',key,section:q.section,actor:who.id,record_version:version,revision:q.expected_revision+1,operation_id:q.operation_id,digest,data:q.data,at:new Date().toISOString()};
 append(event);
 current.state[q.section]=event;
 // The entry point's respond() still runs the final ACL/session/owner guard.
 return Object.assign(response(),{receipt:event,existing:false});
}
