/* Review-only durable session/replay guard. Called ONLY inside the unified ScriptLock.
 * Exactly one GAS project owns this store. No direct Sheets/alternate-project writers.
 * Provision header and head property separately; NEVER recreate at runtime.
 */
function juogSessionStoreB2_(ss,c,metrics) {
 const header=['sequence','event_json','chain_sha256'];
 const sh=ss.getSheetByName('V3_SessionEvents');
 if(!sh||!c.sessionStoreGeneration||c.sessionStoreApproved!==true)throw Error('SESSION_STORE_UNAVAILABLE');
 const props=PropertiesService.getScriptProperties(),key='JUOG_B2_HEAD_'+c.spreadsheetId;
 const hash=s=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');
 const genesis=hash('JUOG-B2|'+c.spreadsheetId+'|'+c.sessionStoreGeneration);
 // Request-local verified prefix only. Every read still fetches all live cells
 // and the head property. Reuse hashing work only for byte-identical rows;
 // any changed cell invalidates the suffix. Never cache an ACL/session verdict.
 let verified=[];
 function read(){
  const started=Date.now();
  const rows=sh.getDataRange().getValues();
  if(metrics){metrics.reads++;metrics.sheet_ms+=Date.now()-started;metrics.rows=rows.length-1;}
  if(JSON.stringify(rows[0])!==JSON.stringify(header)||rows.length>10001)throw Error('SESSION_STORE_INVALID');
  const scanning=Date.now();
  let chain=genesis;const events=[],next=[];let unchanged=true;
  for(let i=1;i<rows.length;i++){
   const r=rows[i];if(r.length!==3||r[0]!==i||typeof r[1]!=='string')throw Error('SESSION_STORE_INVALID');
   const prior=verified[i-1];
   unchanged=unchanged&&!!prior&&prior.json===r[1]&&prior.chain===r[2];
   const e=unchanged?prior.event:JSON.parse(r[1]);
   if(!unchanged){
    if(metrics)metrics.hashed_rows++;
    if(!e||!['OPEN','USE','REVOKE'].includes(e.kind)||!/^[a-f0-9]{64}$/.test(e.sid)||!/^[a-f0-9]{64}$/.test(e.owner)||!Number.isInteger(e.deadline)||typeof e.jti!=='string')throw Error('SESSION_STORE_INVALID');
   }
   if(unchanged)chain=prior.chain;
   else{
    const hashing=Date.now();
    chain=hash(chain+'|'+i+'|'+r[1]);
    if(metrics)metrics.session_hash_ms+=Date.now()-hashing;
   }
   if(chain!==r[2])throw Error('SESSION_STORE_INVALID');
   events.push(e);
   next.push(unchanged?prior:{json:r[1],chain,event:e});
  }
  const headStarted=Date.now(),storedHead=props.getProperty(key);
  if(metrics)metrics.session_head_ms+=Date.now()-headStarted;
  if(storedHead!==(events.length+':'+chain))throw Error('SESSION_STORE_INVALID');
  if(metrics)metrics.scan_ms+=Date.now()-scanning;
  verified=next;
  return {events,chain};
 }
 function append(e,deadline,stage){
  const started=Date.now();
  const old=read(),seq=old.events.length+1,json=JSON.stringify(e),chain=hash(old.chain+'|'+seq+'|'+json);
  if(metrics){metrics.session_preappend_ms+=Date.now()-started;metrics.session_appends++;}
  if(seq>10000)throw Error('SESSION_STORE_FULL');
  if(deadline)deadline(stage+'_before_append');
  // Reserve the expected head BEFORE the append. An uncertain write permanently
  // closes the gate until an explicit administrator recovery, never permits reuse.
  const writing=Date.now();
  props.setProperty(key,seq+':'+chain);
  sh.appendRow([seq,json,chain]);SpreadsheetApp.flush();
  if(metrics)metrics.session_append_ms+=Date.now()-writing;
  const reading=Date.now(),after=read();
  if(metrics)metrics.session_readback_ms+=Date.now()-reading;
  if(after.events.length!==seq||after.chain!==chain)throw Error('SESSION_STORE_INVALID');
  if(deadline)deadline(stage+'_after_readback');
  return after;
 }
 return {read,append,hash};
}
function juogSessionGateB2_(ss,c,auth,metrics) {
 const a=auth.session,now=()=>Math.floor(Date.now()/1000);
 if(!a||auth.version!==2||c.sessionPolicy!=='isolated_gas_session_b2')throw Error('SESSION_REQUIRED');
 const props=PropertiesService.getScriptProperties();
 if(c.sessionStoreLayout&&c.sessionStoreLayout!=='segmented_v4')throw Error('SESSION_STORE_UNAVAILABLE');
 const activeGeneration=props.getProperty('JUOG_V4_ACTIVE_GENERATION_'+c.spreadsheetId);
 if(activeGeneration&&c.sessionStoreLayout!=='segmented_v4')throw Error('SESSION_STORE_UNAVAILABLE');
 const store=c.sessionStoreLayout==='segmented_v4'?juogSessionStoreV4_(ss,c,metrics):juogSessionStoreB2_(ss,c,metrics);
 const owner=store.hash(JSON.stringify([auth.principal.issuer,auth.principal.subject]));
 const initial=store.read('session_initial');
 if(initial.state&&a.token_iat<initial.state.activatedAt)throw Error('SESSION_INVALID');
 const events=initial.events.filter(e=>e.sid===a.sid);
 if(events.some(e=>e.owner!==owner||e.deadline!==a.deadline))throw Error('SESSION_INVALID');
 if(events.filter(e=>e.kind==='OPEN').length>1)throw Error('SESSION_STORE_INVALID');
 const revoke=auth.request.action==='session_revoke';
 if(events.some(e=>e.jti===a.jti))throw Error('ASSERTION_REPLAY');
 if(events.some(e=>e.kind==='REVOKE')){
  if(revoke)return {response:{ok:true,revoked:true},guard:()=>{throw Error('SESSION_REVOKED');},who:readAcl()};
  throw Error('SESSION_REVOKED');
 }
 function deadline(stage){
  const t=now();
  if(t>=a.deadline||t>=auth.expires){
   if(metrics){metrics.expiry_kind=t>=a.deadline?'SESSION_DEADLINE':'ASSERTION_DEADLINE';metrics.expiry_stage=stage;}
   throw Error('AUTH_EXPIRED');
  }
 }
 function readAcl(){
  const started=Date.now();
  if(metrics)metrics.acl_checks++;
  try{return juogV3ReadIndividualAcl_(ss,auth.principal.issuer,auth.principal.subject);}
  finally{if(metrics)metrics.acl_ms+=Date.now()-started;}
 }
 function requireAcl(u){
  if(!u||!u.enabled||!['facility','admin','recovery_admin','radiology','medical_oncology','urology'].includes(u.role)||u.facilities.length!==1||u.facilities[0]!=='TEST01')throw Error('ACL_DENIED');
 }
 // Acquire the admission baseline once, after the initial session scan and
 // before any session write. Keep the independent post-append ACL read.
 const who=readAcl();
 if(!revoke)requireAcl(who);
 deadline('session_initial_acl');
 if(!events.length)store.append({kind:'OPEN',sid:a.sid,owner,deadline:a.deadline,jti:''},deadline,'session_open');
 const after=store.append({kind:revoke?'REVOKE':'USE',sid:a.sid,owner,deadline:a.deadline,jti:a.jti},
                          deadline,revoke?'session_revoke':'session_use');
 function checkGuard(stage,snapshot){
  if(metrics)metrics.guards++;
  deadline(stage+'_before_read');
  const current=(snapshot||store.read(stage)).events.filter(e=>e.sid===a.sid);
  deadline(stage+'_after_session_read');
  if(!current.some(e=>e.kind==='OPEN')||current.some(e=>e.kind==='REVOKE'))throw Error('SESSION_REVOKED');
  const u=readAcl();requireAcl(u);
  if(!who||u.id!==who.id||u.role!==who.role||JSON.stringify(u.facilities)!==JSON.stringify(who.facilities))throw Error('ACL_CHANGED');
  deadline(stage+'_after_acl');
 }
 const guard=(stage='guard')=>checkGuard(stage);
 if(revoke)return {response:{ok:true,revoked:true},guard,who};
 // The append's fresh readback is immediately adjacent to this guard under
 // the same lock. Subsequent guards still re-read the whole live chain.
 checkGuard('session_admission',after);return {guard,deadline,who};
}

/* Isolated session journal, layout v4. One ScriptLock and one authorized writer.
 * The active sheet contains a bounded tail. Sealed blocks are append-only
 * snapshots. Script Properties hold the trusted head, never a cached ACL verdict.
 * All readers validate the live tail and the relevant sealed blocks. A separate
 * full audit validates the cold prefix. Keep archive and anchor backups separate.
 */
const JUOG_SESSION_V4_BLOCK_SIZE_=128;
const JUOG_SESSION_V4_TAIL_HEADER_='session_tail_json';
const JUOG_SESSION_V4_ARCHIVE_HEADERS_=['block','previous_sha256','first_ms','last_ms','events_json','sha256'];

function juogSessionV4Hash_(value){
 return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,value,Utilities.Charset.UTF_8)
  .map(b=>(b&255).toString(16).padStart(2,'0')).join('');
}

function juogSessionV4Names_(c){
 const suffix=juogSessionV4Hash_(JSON.stringify([c.spreadsheetId,c.sessionStoreGeneration])).slice(0,24);
 return {tail:'V4_SessionActive_'+suffix,archive:'V4_SessionAudit_'+suffix,
  anchor:'JUOG_V4_HEAD_'+suffix,live:'JUOG_V4_ACTIVE_GENERATION_'+c.spreadsheetId};
}

function juogSessionV4Json_(raw){
 try{return JSON.parse(raw);}catch(_){throw Error('SESSION_STORE_INVALID');}
}

function juogSessionV4Event_(event){
 if(!Array.isArray(event)||event.length!==6||
    !Number.isSafeInteger(event[0])||event[0]<0||
    !['OPEN','USE','REVOKE'].includes(event[1])||
    !/^[a-f0-9]{64}$/.test(event[2])||!/^[a-f0-9]{64}$/.test(event[3])||
    !Number.isSafeInteger(event[4])||event[4]*1000<=event[0]||
    (event[1]==='OPEN'?event[5]!=='':!/^[a-f0-9]{32}$/.test(event[5])))throw Error('SESSION_STORE_INVALID');
}

function juogSessionV4Digest_(generation,block,previous,first,last,json){
 return juogSessionV4Hash_(JSON.stringify(['JUOG-SESSION-V4',generation,block,previous,first,last,json]));
}

function juogSessionV4Genesis_(c,predecessor){
 return juogSessionV4Hash_(JSON.stringify(['JUOG-SESSION-V4-GENESIS',c.spreadsheetId,c.sessionStoreGeneration,predecessor]));
}

function juogSessionStoreV4_(ss,c,metrics,archiveOnly=false){
 const names=juogSessionV4Names_(c),props=PropertiesService.getScriptProperties();
 const active=ss.getSheetByName(names.tail),archive=ss.getSheetByName(names.archive);
 const generation=c.sessionStoreGeneration,digest=juogSessionV4Hash_;
 if(!active||!archive||(!archiveOnly&&props.getProperty(names.live)!==generation))throw Error('SESSION_STORE_UNAVAILABLE');
 if(JSON.stringify(archive.getRange(1,1,1,6).getValues()[0])!==JSON.stringify(JUOG_SESSION_V4_ARCHIVE_HEADERS_))
  throw Error('SESSION_STORE_INVALID');
 const measured=(count,started,rows)=>{
  if(metrics){metrics.reads+=count;metrics.sheet_ms+=Date.now()-started;metrics.rows=rows;}
 };
 // Reuse digest/parse work only after comparing all live block cells inside this request.
 const verified=new Map();
 function take(cutoff,collect=true,pending=null){
  const start=Date.now(),stored=props.getProperty(names.anchor);
  if(pending&&stored!==pending.anchor)throw Error('SESSION_STORE_INVALID');
  const state=pending?pending.next:juogSessionV4Json_(stored);
  if(!state||state.mode!=='committed'||state.generation!==generation||
     !Number.isSafeInteger(state.blocks)||state.blocks<0||
     !Number.isSafeInteger(state.last)||state.last<0||
     !Number.isSafeInteger(state.activatedAt)||state.activatedAt<=0||
     !/^[a-f0-9]{64}$/.test(state.archived)||!/^[a-f0-9]{64}$/.test(state.tail)||
     !/^[a-f0-9]{64}$/.test(state.predecessor))throw Error('SESSION_STORE_INVALID');
  if(metrics)metrics.session_head_ms+=Date.now()-start;
  // The protected tail contains exactly two cells. Read its shape and values together.
  const reading=Date.now(),r=active.getDataRange().getValues();
  if(metrics)metrics.session_active_values_ms=(metrics.session_active_values_ms||0)+Date.now()-reading;
  const dimensionRead=Date.now(),last=archive.getLastRow();
  if(metrics)metrics.session_sheet_dimensions_ms=(metrics.session_sheet_dimensions_ms||0)+Date.now()-dimensionRead;
  measured(1,reading,state.blocks*JUOG_SESSION_V4_BLOCK_SIZE_);
  if(r.length!==2||r.some(row=>row.length!==1)||r[0][0]!==JUOG_SESSION_V4_TAIL_HEADER_||
     typeof r[1][0]!=='string'||last!==state.blocks+1)throw Error('SESSION_STORE_INVALID');
  const hashing=Date.now(),raw=r[1][0],tail=juogSessionV4Json_(raw);
  if(!Array.isArray(tail)||tail.length>=JUOG_SESSION_V4_BLOCK_SIZE_||digest(raw)!==state.tail)
   throw Error('SESSION_STORE_INVALID');
  if(tail.length&&tail[tail.length-1][0]!==state.last)throw Error('SESSION_STORE_INVALID');
  if(metrics){metrics.hashed_rows+=tail.length;metrics.session_hash_ms+=Date.now()-hashing;}
  const events=[];
  let later=state.last,expected=state.archived;
  function include(block){
   for(let i=block.length-1;i>=0;i--){
    const e=block[i];juogSessionV4Event_(e);
    if(e[0]>later)throw Error('SESSION_STORE_INVALID');
    later=e[0];
    if(collect&&e[0]>=cutoff)events.push({kind:e[1],sid:e[2],owner:e[3],deadline:e[4],jti:e[5]});
   }
  }
  include(tail);
  let complete=true,idx=state.blocks;
  while(idx>0){
   const n=Math.min(idx,16),first=idx-n+1,readAt=Date.now();
   const blocks=archive.getRange(first+1,1,n,6).getValues();
   measured(1,readAt,state.blocks*JUOG_SESSION_V4_BLOCK_SIZE_+tail.length);
   if(metrics)metrics.session_archive_values_ms=(metrics.session_archive_values_ms||0)+Date.now()-readAt;
   for(let i=n-1;i>=0;i--){
    const [number,previous,min,max,json,sha]=blocks[i],hashAt=Date.now();
    if(number!==idx||!/^[a-f0-9]{64}$/.test(previous)||!Number.isSafeInteger(min)||
       !Number.isSafeInteger(max)||min>max||max>later||typeof json!=='string'||sha!==expected)
     throw Error('SESSION_STORE_INVALID');
    const cached=collect?verified.get(number):null;
    const unchanged=cached&&blocks[i].every((cell,column)=>cell===cached.row[column]);
    if(!unchanged){
     if(sha!==juogSessionV4Digest_(generation,number,previous,min,max,json))throw Error('SESSION_STORE_INVALID');
     if(metrics){
      metrics.hashed_rows+=JUOG_SESSION_V4_BLOCK_SIZE_;
      metrics.session_hash_ms+=Date.now()-hashAt;
      metrics.checkpoint_blocks_hashed=(metrics.checkpoint_blocks_hashed||0)+1;
     }
    }
    if(number===state.blocks&&!tail.length&&max!==state.last)throw Error('SESSION_STORE_INVALID');
    expected=previous;idx--;
    if(max<cutoff){
     if(collect&&!unchanged)verified.set(number,{row:blocks[i],entries:null});
     complete=false;break;
    }
    const entries=unchanged&&cached.entries?cached.entries:juogSessionV4Json_(json);
    if(!Array.isArray(entries)||entries.length!==JUOG_SESSION_V4_BLOCK_SIZE_||
       !Array.isArray(entries[0])||!Array.isArray(entries[entries.length-1])||
       entries[0][0]!==min||entries[entries.length-1][0]!==max)throw Error('SESSION_STORE_INVALID');
    include(entries);
    if(collect&&(!unchanged||!cached.entries))verified.set(number,{row:blocks[i],entries});
   }
   if(!complete)break;
  }
  if(complete&&expected!==juogSessionV4Genesis_(c,state.predecessor))throw Error('SESSION_STORE_INVALID');
  if(!state.blocks&&!tail.length&&state.last!==0)throw Error('SESSION_STORE_INVALID');
  return {events:events.reverse(),state,tail};
 }
 function tracked(stage,run){
  if(!metrics||!stage)return run();
  const reads=metrics.reads,sheetMs=metrics.sheet_ms;
  try{return run();}finally{
   const stages=metrics.session_read_stages||(metrics.session_read_stages=[]);
   stages.push({stage,reads:metrics.reads-reads,sheet_ms:metrics.sheet_ms-sheetMs});
  }
 }
 function read(stage){
  if(archiveOnly)throw Error('SESSION_STORE_UNAVAILABLE');
  return tracked(stage,()=>take(Math.floor(Date.now()/1000)*1000-3600000));
 }
 function audit(){
  const {state,tail}=take(0,false);
  return {generation,events:state.blocks*JUOG_SESSION_V4_BLOCK_SIZE_+tail.length,
   archived:state.archived,tail:state.tail,predecessor:state.predecessor};
 }
 function append(e,deadline,stage){
  const started=Date.now(),old=read(stage+'_baseline'),at=Date.now(),state=old.state;
  deadline(stage+'_before_validation');
  const event=[at,e.kind,e.sid,e.owner,e.deadline,e.jti];
  juogSessionV4Event_(event);
  if(at<state.last)throw Error('SESSION_STORE_INVALID');
  const tail=old.tail.concat([event]),next={...state,last:at},packed=JSON.stringify(tail);
  let block=null,raw=packed;
  if(tail.length===JUOG_SESSION_V4_BLOCK_SIZE_){
   const first=tail[0][0],number=state.blocks+1;
   next.blocks=number;next.archived=juogSessionV4Digest_(generation,number,state.archived,first,at,packed);
   block=[number,state.archived,first,at,packed,next.archived];raw='[]';
  }
  next.tail=digest(raw);
  if(metrics){metrics.session_appends++;metrics.session_preappend_ms+=Date.now()-started;}
  deadline(stage+'_before_append');
  const writing=Date.now();
  // Mark incomplete before touching either sheet. A partial commit, lost row or
  // interrupted seal closes the gate. The old anchor is kept for admin review.
  const anchor=JSON.stringify({mode:'pending',generation,old:state,next});
  props.setProperty(names.anchor,anchor);
  if(metrics)metrics.session_reservation_ms=(metrics.session_reservation_ms||0)+Date.now()-writing;
  const writeAt=Date.now();
  if(block)archive.appendRow(block);
  active.getRange(2,1).setValue(raw);
  const flushAt=Date.now();
  SpreadsheetApp.flush();
  if(metrics){
   metrics.session_append_ms+=Date.now()-writing;
   metrics.session_sheet_write_ms=(metrics.session_sheet_write_ms||0)+flushAt-writeAt;
   metrics.session_flush_ms=(metrics.session_flush_ms||0)+Date.now()-flushAt;
  }
  // Validate the exact reserved anchor, live lengths, tail, and archive chain
  // once, before publishing. A corrupt readback leaves the reservation closed.
  const readback=Date.now(),cutoff=Math.floor(Date.now()/1000)*1000-3600000;
  const after=tracked(stage+'_readback',()=>take(cutoff,true,{anchor,next}));
  const committed=JSON.stringify(next),publishAt=Date.now();
  props.setProperty(names.anchor,committed);
  if(props.getProperty(names.anchor)!==committed)throw Error('SESSION_STORE_INVALID');
  if(metrics){
   metrics.session_publish_ms=(metrics.session_publish_ms||0)+Date.now()-publishAt;
   metrics.session_readback_ms+=Date.now()-readback;
  }
  deadline(stage+'_after_readback');
  return after;
 }
 return {read,append,hash:digest,audit};
}

/* Editor-only change-management helpers. They are not dispatched by doPost.
 * Leaving a pending anchor or a partial generation switch requires controlled
 * reconciliation. Re-run never resets/deletes the earlier generation or head.
 */
function juogSessionV4ArchiveProof_(ss,c){
 if(c.sessionStoreLayout==='segmented_v4')return juogSessionStoreV4_(ss,c).audit();
 const legacy=juogSessionStoreB2_(ss,c).read();
 return {generation:c.sessionStoreGeneration,events:legacy.events.length,head:legacy.chain};
}

function juogSessionV4Protected_(sheet){
 const rules=sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET);
 return rules.some(rule=>!rule.isWarningOnly()&&!rule.canDomainEdit()&&!rule.getUnprotectedRanges().length);
}

function juogSessionV4Prepare_(ss,c,nextGeneration,expectedProof){
 if(!/^[A-Za-z0-9_-]{16,80}$/.test(nextGeneration)||nextGeneration===c.sessionStoreGeneration)
  throw Error('SESSION_GENERATION_INVALID');
 const previous=juogSessionV4ArchiveProof_(ss,c),predecessor=juogSessionV4Hash_(JSON.stringify(previous));
 if(expectedProof!==predecessor)throw Error('SESSION_GENERATION_PROOF_CHANGED');
 const next={...c,sessionStoreLayout:'segmented_v4',sessionStoreGeneration:nextGeneration};
 const names=juogSessionV4Names_(next),props=PropertiesService.getScriptProperties();
 const active=ss.getSheetByName(names.tail),archive=ss.getSheetByName(names.archive);
 if(!active||!archive||!juogSessionV4Protected_(active)||!juogSessionV4Protected_(archive)||
    props.getProperty(names.anchor)||
    active.getLastRow()!==2||archive.getLastRow()!==1||
    JSON.stringify(active.getRange(1,1,2,1).getValues())!==JSON.stringify([[JUOG_SESSION_V4_TAIL_HEADER_],['[]']])||
    JSON.stringify(archive.getRange(1,1,1,6).getValues()[0])!==JSON.stringify(JUOG_SESSION_V4_ARCHIVE_HEADERS_))
  throw Error('SESSION_GENERATION_NOT_PREPARED');
 return {next,names,previous,anchor:{mode:'committed',generation:nextGeneration,blocks:0,last:0,
  activatedAt:Math.floor(Date.now()/1000)+1,predecessor,archived:juogSessionV4Genesis_(next,predecessor),
  tail:juogSessionV4Hash_('[]')}};
}

function juogSessionV4Admin_(work){
 const props=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 if(!lock.tryLock(1000))throw Error('LOCK_TIMEOUT');
 try{
  const c=juogSessionV4Json_(props.getProperty('JUOG_PR15_CONFIG'));
  if(!c||c.stage!==PR15_STAGE_||c.spreadsheetId!==PR15_SHEET_||c.scriptId!==PR15_SCRIPT_||
     ScriptApp.getScriptId()!==PR15_SCRIPT_||props.getProperty('SPREADSHEET_ID')!==PR15_SHEET_||
     c.enabled!==true||c.sessionStoreApproved!==true||c.notificationsDisabled!==true)
   throw Error('INTEGRATION_NOT_APPROVED');
  return work(SpreadsheetApp.openById(PR15_SHEET_),c,props);
 }finally{lock.releaseLock();}
}

function juogIsolatedSessionArchiveAudit(){
 return juogSessionV4Admin_((ss,c)=>{
  let proof;
  try{proof=juogSessionV4ArchiveProof_(ss,c);}
  catch(e){juogSessionV4RecordAuditHold_(c,e);throw e;}
  const result={...proof,proofSha256:juogSessionV4Hash_(JSON.stringify(proof))};
  console.log(JSON.stringify(result));return result;
 });
}

function juogActivateApprovedIsolatedSessionGeneration(){
 return juogSessionV4Admin_((ss,c,props)=>{
  const plan=juogSessionV4Json_(props.getProperty('JUOG_V4_ROTATION_PLAN'));
  if(!plan||plan.from!==c.sessionStoreGeneration||typeof plan.approvalRef!=='string'||
     !plan.approvalRef.trim())throw Error('SESSION_GENERATION_NOT_APPROVED');
  const prepared=juogSessionV4Prepare_(ss,c,plan.to,plan.predecessorProofSha256);
  const {next,names,previous,anchor}=prepared;
  const lineageKey=names.anchor+'_LINEAGE';
  if(props.getProperty(lineageKey))throw Error('SESSION_GENERATION_NOT_PREPARED');
  // The active-generation marker is written BEFORE switching configuration.
  // If publication is interrupted between those writes, neither generation may
  // authorize. Legacy entrypoints in any other deployment must already be closed.
  props.setProperty(lineageKey,JSON.stringify({previous,previousLayout:c.sessionStoreLayout||'legacy_b2',approvalRef:plan.approvalRef}));
  props.setProperty(names.anchor,JSON.stringify(anchor));
  props.setProperty(names.live,next.sessionStoreGeneration);
  props.setProperty('JUOG_PR15_CONFIG',JSON.stringify(next));
  const result={generation:next.sessionStoreGeneration,activatedAt:anchor.activatedAt,
   previousEventCount:previous.events,predecessorSha256:anchor.predecessor};
  console.log(JSON.stringify(result));return result;
 });
}

function juogSessionV4RecordAuditHold_(c,error){
 if(c.sessionStoreLayout!=='segmented_v4'||error.message!=='SESSION_STORE_INVALID')return;
 const props=PropertiesService.getScriptProperties(),key=juogSessionV4Names_(c).anchor;
 const anchor=juogSessionV4Json_(props.getProperty(key));
 if(anchor&&anchor.mode==='committed')
  props.setProperty(key,JSON.stringify({mode:'audit_hold',generation:c.sessionStoreGeneration,unchanged:anchor}));
}

function juogAuditApprovedIsolatedSessionPredecessor(){
 return juogSessionV4Admin_((ss,c,props)=>{
  const target=props.getProperty('JUOG_V4_AUDIT_GENERATION');
  if(!target||target===c.sessionStoreGeneration||c.sessionStoreLayout!=='segmented_v4')
   throw Error('SESSION_GENERATION_INVALID');
  let current=c;
  const visited=new Set();
  try{
   while(current.sessionStoreLayout==='segmented_v4'){
    if(visited.has(current.sessionStoreGeneration))throw Error('SESSION_STORE_INVALID');
    visited.add(current.sessionStoreGeneration);
    const names=juogSessionV4Names_(current);
    const anchor=juogSessionV4Json_(props.getProperty(names.anchor));
    const link=juogSessionV4Json_(props.getProperty(names.anchor+'_LINEAGE'));
    if(!anchor||!link||!link.previous||typeof link.previous.generation!=='string'||
       !['legacy_b2','segmented_v4'].includes(link.previousLayout)||
       juogSessionV4Hash_(JSON.stringify(link.previous))!==anchor.predecessor)throw Error('SESSION_STORE_INVALID');
    current={...current,sessionStoreLayout:link.previousLayout,sessionStoreGeneration:link.previous.generation};
    if(current.sessionStoreGeneration!==target)continue;
    const verified=current.sessionStoreLayout==='segmented_v4'?
     juogSessionStoreV4_(ss,current,null,true).audit():juogSessionV4ArchiveProof_(ss,current);
    if(JSON.stringify(verified)!==JSON.stringify(link.previous))throw Error('SESSION_STORE_INVALID');
    console.log(JSON.stringify(verified));return verified;
   }
  }catch(e){juogSessionV4RecordAuditHold_(c,e);throw e;}
  throw Error('SESSION_GENERATION_INVALID');
 });
}
