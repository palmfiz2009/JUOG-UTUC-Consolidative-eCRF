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
function juogSessionGateB2_(ss,c,auth,who,metrics) {
 const a=auth.session,now=()=>Math.floor(Date.now()/1000);
 if(!a||auth.version!==2||c.sessionPolicy!=='isolated_gas_session_b2')throw Error('SESSION_REQUIRED');
 const store=juogSessionStoreB2_(ss,c,metrics),owner=store.hash(JSON.stringify([auth.principal.issuer,auth.principal.subject]));
 const events=store.read().events.filter(e=>e.sid===a.sid);
 if(events.some(e=>e.owner!==owner||e.deadline!==a.deadline))throw Error('SESSION_INVALID');
 if(events.filter(e=>e.kind==='OPEN').length>1)throw Error('SESSION_STORE_INVALID');
 const revoke=auth.request.action==='session_revoke';
 if(events.some(e=>e.jti===a.jti))throw Error('ASSERTION_REPLAY');
 if(events.some(e=>e.kind==='REVOKE')){
  if(revoke)return {response:{ok:true,revoked:true},guard:()=>{throw Error('SESSION_REVOKED');}};
  throw Error('SESSION_REVOKED');
 }
 function deadline(stage){
  const t=now();
  if(t>=a.deadline||t>=auth.expires){
   if(metrics){metrics.expiry_kind=t>=a.deadline?'SESSION_DEADLINE':'ASSERTION_DEADLINE';metrics.expiry_stage=stage;}
   throw Error('AUTH_EXPIRED');
  }
 }
 function checkAcl(){
  const started=Date.now();
  if(metrics)metrics.acl_checks++;
  const u=juogV3ReadIndividualAcl_(ss,auth.principal.issuer,auth.principal.subject);
  if(metrics)metrics.acl_ms+=Date.now()-started;
  if(!u||!u.enabled||!['facility','admin','recovery_admin','radiology','medical_oncology','urology'].includes(u.role)||u.facilities.length!==1||u.facilities[0]!=='TEST01')throw Error('ACL_DENIED');
  return u;
 }
 if(!revoke)checkAcl();
 deadline('session_initial_acl');
 if(!events.length)store.append({kind:'OPEN',sid:a.sid,owner,deadline:a.deadline,jti:''},deadline,'session_open');
 const after=store.append({kind:revoke?'REVOKE':'USE',sid:a.sid,owner,deadline:a.deadline,jti:a.jti},
                          deadline,revoke?'session_revoke':'session_use');
 function checkGuard(stage,snapshot){
  if(metrics)metrics.guards++;
  deadline(stage+'_before_read');
  const current=(snapshot||store.read()).events.filter(e=>e.sid===a.sid);
  deadline(stage+'_after_session_read');
  if(!current.some(e=>e.kind==='OPEN')||current.some(e=>e.kind==='REVOKE'))throw Error('SESSION_REVOKED');
  const u=checkAcl();
  if(!who||u.id!==who.id||u.role!==who.role||JSON.stringify(u.facilities)!==JSON.stringify(who.facilities))throw Error('ACL_CHANGED');
  deadline(stage+'_after_acl');
 }
 const guard=(stage='guard')=>checkGuard(stage);
 if(revoke)return {response:{ok:true,revoked:true},guard};
 // The append's fresh readback is immediately adjacent to this guard under
 // the same lock. Subsequent guards still re-read the whole live chain.
 checkGuard('session_admission',after);return {guard,deadline};
}

