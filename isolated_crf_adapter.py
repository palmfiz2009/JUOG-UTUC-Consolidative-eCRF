"""PR15 isolation adapter. Disabled unless a separately approved profile is installed.

Reuses the fixture native-OIDC signer. Bounded signed phases may finish
a server-held intent; no new UUID or payload is resent. No legacy token fallback,
deployment, secret defaults or network at import. Business API replies are checked
against the pinned workbook and authenticated principal on every request.
"""
import base64
import copy
import hashlib
import json
import time
import threading
import uuid
import weakref
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from uat_b2_auth_bridge import signed_request
from uat_identity_proposal import identity_proposal

SCRIPT = '1_oVuL1i6Kmyu5egp-iDHIku-nN5JxoQ1ySPSluAsNc2gCFXGvBSJGDAR'
SHEET = '1XaLdVGN39skmXVhiyPN-uOb9B8zjo3rmbNgYZCndJRs'
STAGE = 'PR15_ISOLATED_CRFS'
ROUTES = {'ui_context','session_revoke','backend_info','validate','get_crf_linkage',
          'save_crf','save_draft','get_draft','delete_draft','read_crf','request_status','recovery_status','recovery_retry','get_sections','save_section'}

# Streamlit can start a new rerun while an old HTTP request is still in flight.
# Serialize per native principal, before signing, without caching authorization.
# Weak entries retain no patient state and disappear after active/waiting calls.
_actor_locks = weakref.WeakValueDictionary()
_actor_locks_guard = threading.Lock()
_lock_holders = weakref.WeakKeyDictionary()

def _actor_lock(actor):
    with _actor_locks_guard:
        lock = _actor_locks.get(actor)
        if lock is None:
            lock = threading.RLock()
            _actor_locks[actor] = lock
        return lock

def load_profile():
    return json.loads(Path(__file__).with_name('isolated_crf_profile.json').read_text())

def context(st):
    c = load_profile()
    if (c.get('enabled') is not True or c.get('stage') != STAGE or
        c.get('script_id') != SCRIPT or c.get('spreadsheet_id') != SHEET or
        any(not isinstance(c.get(k),str) or not c[k].strip() for k in
            ('qa_ref','pi_ref','single_writer_ref','backup_ref','b2_policy_ref','principal_fingerprint','generation','url')) or
        c['generation'] == 'd72bcf33-423d-4c4d-862d-2e2d69bc3edf' or
        not c['url'].startswith('https://script.google.com/macros/s/') or not c['url'].endswith('/exec')):
        raise PermissionError('INTEGRATION_NOT_APPROVED')
    client = st.secrets['auth']['google']['client_id']
    if identity_proposal(st.user,client,int(time.time()))['principal_fingerprint'] != c['principal_fingerprint']:
        raise PermissionError('PRINCIPAL_NOT_APPROVED')
    secret = dict(st.secrets['isolated_crf'])
    if any(secret.get(k)!=c[k] for k in ('url','generation','script_id','spreadsheet_id')):
        raise PermissionError('CONFIG_BINDING_MISMATCH')
    ttl = c.get('formal_save_assertion_ttl_seconds', 15)
    configured_ttl = secret.get('formal_save_assertion_ttl_seconds', 15)
    approval = c.get('formal_save_assertion_approval_ref')
    if (type(ttl) is not int or ttl not in (15, 60) or type(configured_ttl) is not int or configured_ttl != ttl
            or ttl == 60 and (not isinstance(approval, str) or not approval.strip()
                              or secret.get('formal_save_assertion_approval_ref') != approval)):
        raise PermissionError('CONFIG_BINDING_MISMATCH')
    if st.secrets['registry']['expected_spreadsheet_id'] != SHEET:
        raise PermissionError('CONFIG_BINDING_MISMATCH')
    bridge = dict(oidc_issuer='https://accounts.google.com',oidc_client_id=client,
        signing_key=secret['signing_key'],bridge_issuer='JUOG_PR15_FIXTURE',audience='JUOG_PR15_GAS',
        session_policy='isolated_gas_session_b2',session_environment='JUOG_AUTH04_ISOLATED_TEST01',
        session_store_generation=c['generation'],session_b_safety_review_approved=True,
        session_b_limited_execution_approved=True,formal_save_assertion_ttl_seconds=ttl,
        formal_save_assertion_approval_ref=approval)
    return SimpleNamespace(user=st.user,secrets={'juog_identity_bridge':bridge}), c

def actor_key(st):
    # Native principal + generation, NOT reporter email or form state.
    native,c = context(st)
    signed_request(native,'ui_context',{})  # validate expiry/claims even before UI state access
    return hashlib.sha256(json.dumps([st.user.get('iss'),st.user.get('sub'),c['generation']]).encode()).hexdigest()


def _log_formal_assertion_probe(native, config):
    """Measure the issued lifetime without sending a save request or recording claims."""
    try:
        envelope = signed_request(native, 'save_crf', {})
        encoded = envelope['identity_assertion'].split('.', 1)[0]
        claims = json.loads(base64.urlsafe_b64decode(encoded + '=' * (-len(encoded) % 4)))
        print(json.dumps({
            'event': 'isolated_formal_assertion_probe',
            'issued_ttl_seconds': claims['exp'] - claims['iat'],
            'configured_ttl_seconds': config.get('formal_save_assertion_ttl_seconds', 15),
            'session_limited': claims['exp'] == claims['session']['deadline'],
        }), flush=True)
    except Exception:
        # The diagnostic must not affect application access or saving.
        pass


def _timing(action, phase, started):
    # Fixed route/phase and elapsed time only: no payload, URL, actor or secret.
    # Diagnostics must never affect authentication or save outcomes.
    try:
        print(json.dumps({'event':'isolated_call_timing','action':action,
                          'phase':phase,'elapsed_ms':round((time.monotonic()-started)*1000)}),flush=True)
    except Exception:
        pass

def _lock_diagnostic(phase, **fields):
    # A random lock-span ID correlates records without identifying the actor.
    try:
        print(json.dumps({'event': 'isolated_lock_contention', 'phase': phase,
                          'timestamp_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
                          **fields}), flush=True)
    except Exception:
        pass

def _request(action, url, native, payload, timeout):
    started=time.monotonic()
    envelope=signed_request(native,action,payload)
    signed_ms=time.time_ns()//1_000_000
    trace=hashlib.sha256(envelope['identity_assertion'].encode()).hexdigest()[:24]
    outcome='TRANSPORT_UNCONFIRMED'
    transport_started = time.monotonic_ns()
    transport_finished = None
    try:
        response=transport(url,envelope,timeout)
        transport_finished = time.monotonic_ns()
        error=response.get('error')
        outcome='OK' if response.get('ok') is True else (
            error if error in {'AUTH_EXPIRED','AUTH_INVALID','SESSION_INVALID','SESSION_REVOKED',
                               'ACL_DENIED','ACL_CHANGED','LOCK_TIMEOUT','SAVE_PENDING',
                               'VERSION_CONFLICT','SUBMISSION_ID_CONFLICT','DRAFT_CONFLICT',
                               'TRANSACTION_UNCONFIRMED','PENDING_OPERATION'} else 'REJECTED')
        timing = response.get('gas_timing')
        if isinstance(timing, dict) and timing.get('trace') == trace:
            _gas_timing(action, trace, timing)
        return response
    finally:
        try:
            print(json.dumps({'event':'isolated_transport_trace','action':action,'trace':trace,
                              'signed_ms':signed_ms,'returned_ms':time.time_ns()//1_000_000,
                              'transport_elapsed_ms': ((transport_finished - transport_started) // 1_000_000
                                                       if transport_finished is not None else None),
                              'response_processing_ms': ((time.monotonic_ns() - transport_finished) // 1_000_000
                                                         if transport_finished is not None else None),
                              'outcome':outcome}),flush=True)
        except Exception:
            pass
        _timing(action,'transport',started)


def _gas_timing(action, trace, timing):
    """Mirror only bounded diagnostic fields; never log response data."""
    def counters(source, names):
        if not isinstance(source, dict):
            return {}
        return {key: source[key] for key in names.split()
                if type(source.get(key)) is int and 0 <= source[key] <= 10_000_000}

    session = timing.get('session')
    details = counters(session, 'reads sheet_ms rows hashed_rows scan_ms guards session_appends '
                       'session_preappend_ms session_append_ms session_readback_ms session_hash_ms session_head_ms acl_checks acl_ms '
                       'owner_checks owner_ms operation_reads operation_sheet_ms operation_hash_rows '
                       'operation_verify_ms operation_hash_ms draft_version_read_ms draft_rows draft_ledger_read_ms '
                       'draft_ledger_verify_ms draft_ledger_hash_ms draft_append_ms draft_readback_ms '
                       'session_active_values_ms session_sheet_dimensions_ms session_archive_values_ms '
                       'session_reservation_ms session_sheet_write_ms session_flush_ms session_publish_ms '
                       'owner_registry_acl_values_ms owner_registry_case_values_ms spreadsheet_open_ms '
                       'operation_read_ms operation_sheet_write_ms operation_flush_ms '
                       'draft_sheet_write_ms draft_flush_ms version_30d_read_ms version_90d_read_ms '
                       'version_followup_read_ms crf_recovery_reconcile_ms crf_subject_read_ms '
                       'crf_hard_stop_ms crf_uuid_scope_ms crf_source_read_ms crf_body_headers_ms '
                       'crf_body_write_ms crf_body_flush_ms crf_body_readback_ms crf_audit_read_ms '
                       'crf_audit_write_ms crf_audit_flush_ms crf_audit_readback_ms')
    if isinstance(session, dict):
        stages = session.get('session_read_stages')
        allowed_read_stages = {
            'session_initial', 'response', 'draft_before_append', 'draft_response',
            'intent_before_append', 'intent_after_readback', 'commit_before_append',
            'commit_after_readback', 'before_crf_processing', 'body_audit_response',
            'existing_commit_response', 'body_response', 'business_write', 'guard', 'crf_body_before_append',
            'crf_audit_before_append', 'legacy_draft_before_mutation', 'legacy_draft_audit_before_append',
        } | {step + suffix for step in ('session_open', 'session_use', 'session_revoke')
             for suffix in ('_baseline', '_readback')}
        if isinstance(stages, list):
            details['session_read_stages'] = [
                {'stage': entry['stage'], **counters(entry, 'reads sheet_ms')}
                for entry in stages[:32] if isinstance(entry, dict)
                and isinstance(entry.get('stage'), str) and entry['stage'] in allowed_read_stages
            ]
        kind = session.get('expiry_kind')
        if kind in ('ASSERTION_DEADLINE', 'SESSION_DEADLINE'):
            details['expiry_kind'] = kind
        stage = session.get('expiry_stage')
        if isinstance(stage, str) and stage in {
            'signature_verification', 'lock_acquired', 'session_initial_acl',
            'session_open_before_append', 'session_open_after_readback',
            'session_use_before_append', 'session_use_after_readback',
            'session_revoke_before_append', 'session_revoke_after_readback',
            'initial_owner_check', 'canonical_owner_check', 'canonical_owner_binding', 'context_response',
        } | {phase + suffix for phase in ('session_admission', 'response', 'draft_before_append',
             'draft_response', 'intent_before_append', 'intent_after_readback',
             'commit_before_append', 'commit_after_readback', 'before_crf_processing',
             'body_response', 'body_audit_response', 'existing_commit_response', 'business_write', 'guard',
             'crf_body_before_append', 'crf_audit_before_append', 'legacy_draft_before_mutation',
             'legacy_draft_audit_before_append')
             for suffix in ('_before_read', '_after_session_read', '_after_acl', '_after_owner')}:
            details['expiry_stage'] = stage
    try:
        print(json.dumps({'event': 'isolated_gas_timing_forwarded', 'action': action, 'trace': trace,
                          **counters(timing, 'wait_ms signature_ms held_ms total_ms'),
                          'session': details}), flush=True)
    except Exception:
        pass

def transport(url,envelope,timeout):
    req=urllib.request.Request(url,data=json.dumps(envelope).encode(),headers={'Content-Type':'application/json'},method='POST')
    with urllib.request.urlopen(req,timeout=timeout) as response:
        result=json.load(response)
    if not isinstance(result,dict):raise ValueError('INVALID_RESPONSE')
    return result

_SAVE_PHASES = ('intent_recorded', 'body_recorded', 'body_audit_recorded')


def _reconcile_save(st, body, expected, actor, timeout, allow_canonical_retry=True, phases_remaining=3,
                    planned_reply=None, phase='intent_recorded'):
    """Follow forward canonical phases with a fresh assertion per request."""
    from isolated_recovery_ui import _valid_recovery
    if actor_key(st) != actor:
        raise PermissionError('ACTOR_CHANGED')
    query = {k: body[k] for k in ('registration_id', 'facility_code', 'crf_type', 'visit')}
    from isolated_json import gas_json_digest
    digest = gas_json_digest(body)
    if _planned_save_continuation(st, planned_reply, phase, body, expected, digest):
        # The next server request still verifies durable INTENT, ACL, UUID,
        # digest, version and audit under lock. Skip only the duplicate GET.
        recovery = {'state': 'RETRY_ALLOWED'}
        matches = [{'state': 'RETRY_ALLOWED', 'digest': digest}]
        recovered_read = False
    else:
        status = call(st, 'recovery_status', query, timeout)
        if not _valid_recovery(status, query):
            return None
        recovered_read = status.get('read_retried_after_auth_expiry') is True
        recovery = status['recovery']
        matches = [x for x in recovery['operations'] if x['uuid'] == body['submission_id']]
    if (allow_canonical_retry and phases_remaining > 0 and recovery['state'] == 'RETRY_ALLOWED'
            and len(matches) == 1 and matches[0].get('state') == 'RETRY_ALLOWED'
            and matches[0].get('digest') == digest):
        # No new UUID or payload is sent. GAS selects its original INTENT and
        # rechecks owner, ACL, session, digest and version under the write lock.
        # call() obtains fresh native identity and a new signed jti for each step.
        resumed = call(st, 'recovery_retry', {**query, 'submission_id': body['submission_id'], 'staged_save': True}, timeout)
        # New endpoints can return the verified canonical COMMIT directly.
        # Older endpoints still use the independent status/receipt checks below.
        if (resumed.get('ok') is True and resumed.get('canonical_intent_digest') == digest
                and resumed.get('audit_verified') is True
                and all(resumed.get(k) == body[k] for k in ('submission_id','record_key','crf_type','visit'))
                and type(resumed.get('record_version')) is int and resumed['record_version'] == expected + 1
                and type(resumed.get('existing')) is bool and actor_key(st) == actor):
            return {**resumed, 'canonical_recovery_performed': True,
                    'reconciled_after_uncertain_response': recovered_read}
        phase_pending = resumed.get('ok') is False and resumed.get('error') == 'SAVE_PENDING'
        if resumed.get('ok') is not True and not phase_pending:
            return None
        next_phase = phase
        if phase_pending:
            marker = resumed.get('staged_continuation')
            candidate = marker.get('phase') if isinstance(marker, dict) else None
            if 'staged_continuation' not in resumed and phase == 'intent_recorded':
                # Older endpoints require a fresh verified status read.
                next_phase = 'body_audit_recorded'
            elif (candidate not in _SAVE_PHASES[_SAVE_PHASES.index(phase) + 1:]
                    or not _planned_save_continuation(st, resumed, candidate, body, expected, digest)):
                return None
            else:
                next_phase = candidate
        verified = _reconcile_save(st, body, expected, actor, timeout,
                                   allow_canonical_retry=phase_pending,
                                   phases_remaining=phases_remaining-1,
                                   planned_reply=resumed if phase_pending and not recovered_read else None,
                                   phase=next_phase)
        if verified is not None:
            verified['canonical_recovery_performed'] = True
            if recovered_read:
                verified['reconciled_after_uncertain_response'] = True
        return verified
    if (recovery['state'] != 'SAVED' or len(matches) != 1
            or matches[0].get('digest') != digest or matches[0].get('version') != expected + 1
            or matches[0].get('audit_verified') is not True or matches[0].get('state') != 'SAVED'):
        return None
    result = call(st, 'request_status', {**query, 'submission_id': body['submission_id']}, timeout)
    receipt = result.get('receipt')
    if (actor_key(st) != actor or result.get('ok') is not True
            or result.get('state') != 'COMMITTED_RECHECK_REQUIRED' or not isinstance(receipt, dict)
            or receipt.get('ok') is not True or receipt.get('audit_verified') is not True
            or any(receipt.get(k) != body[k] for k in ('submission_id', 'record_key', 'crf_type', 'visit'))
            or type(receipt.get('record_version')) is not int or receipt['record_version'] != expected + 1
            or type(receipt.get('existing')) is not bool or receipt.get('spreadsheet_id') != SHEET):
        return None
    verified = copy.deepcopy(receipt)
    verified.update({k: result[k] for k in ('spreadsheet_id', 'script_id', 'integration_stage', 'generation', 'role', 'facility_code')})
    if recovered_read or result.get('read_retried_after_auth_expiry') is True:
        verified['reconciled_after_uncertain_response'] = True
    return verified


def _planned_save_continuation(st, reply, phase, body, expected, digest):
    if not isinstance(reply, dict) or reply.get('ok') is not False or reply.get('error') != 'SAVE_PENDING':
        return False
    _, config = context(st)
    marker = reply.get('staged_continuation')
    return (
        reply.get('spreadsheet_id') == SHEET and reply.get('script_id') == SCRIPT
        and reply.get('integration_stage') == STAGE and reply.get('generation') == config['generation']
        and reply.get('role') == 'facility' and reply.get('facility_code') == body['facility_code']
        and isinstance(marker, dict) and type(marker.get('record_version')) is int
        and marker == {'phase': phase, 'submission_id': body['submission_id'],
                       'record_key': body['record_key'], 'record_version': expected, 'digest': digest}
    )


def _draft_scope(query):
    return tuple(query.get(key) for key in ('registration_id', 'crf_type', 'visit'))


def draft_writes_blocked(state, query):
    scope = _draft_scope(query)
    blocks = state.get('_integration_draft_integrity_blocks', {})
    if isinstance(blocks, set):
        # Preserve any legacy block if previously populated in this process.
        return scope[:2] in blocks
    if scope[1:] == ('followup', 'followup'):
        # The legacy draft row is shared across follow-up visits.
        return any(key[:2] == scope[:2] for key in blocks)
    return scope in blocks or (*scope[:2], None) in blocks


def _block_draft(state, query, principal, operation):
    blocks = state.setdefault('_integration_draft_integrity_blocks', {})
    if isinstance(blocks, set):
        blocks = {(case, kind, None): {None: None} for case, kind in blocks}
        state['_integration_draft_integrity_blocks'] = blocks
    proofs = blocks.setdefault(_draft_scope(query), {})
    operation_id = operation['operation_id'] if operation else None
    proofs.setdefault(operation_id, (principal, copy.deepcopy(operation)))


def _clear_verified_draft_block(state, query, principal, operation):
    blocks = state.get('_integration_draft_integrity_blocks', {})
    if not isinstance(blocks, dict):
        return
    scope = _draft_scope(query)
    proofs = blocks.get(scope, {})
    operation_id = operation['operation_id']
    if proofs.get(operation_id) == (principal, operation):
        del proofs[operation_id]
        if not proofs:
            del blocks[scope]


def _recheck_draft_blocks(state, query, principal, response):
    from isolated_autosave_ui import classify_draft_read
    blocks = state.get('_integration_draft_integrity_blocks', {})
    if not isinstance(blocks, dict):
        return True
    confirmed = []
    for proof in list(blocks.get(_draft_scope(query), {}).values()):
        if proof is None:
            continue
        bound_principal, operation = proof
        if operation is None or bound_principal != principal:
            continue
        outcome = classify_draft_read(response, operation)
        if outcome == 'integrity_mismatch':
            return False
        if outcome == 'confirmed':
            confirmed.append(operation)
    for operation in confirmed:
        _clear_verified_draft_block(state, query, principal, operation)
    return True


def call(st,action,payload=None,timeout=20,*,draft_operation=None):
    if action not in ROUTES:return {'ok':False,'error':'ROUTE_DENIED'}
    try:
        actor = actor_key(st)
    except PermissionError as error:
        code = str(error)
        return {'ok':False,'error':code if code in {
            'INTEGRATION_NOT_APPROVED','PRINCIPAL_NOT_APPROVED','CONFIG_BINDING_MISMATCH'
        } else 'AUTHENTICATION_REQUIRED'}
    except Exception:
        return {'ok':False,'error':'RESULT_UNCONFIRMED'}
    delays = (2, 4, 0) if action == 'ui_context' and not payload else (0,)
    for delay in delays:
        result = _attempt_call(st, actor, action, payload, timeout, draft_operation)
        if result is not _GAS_CONNECTION_BUSY:
            return result
        if delay:
            # Release the actor lock before waiting. _call_locked rechecks the
            # original principal and signs again on each subsequent attempt.
            time.sleep(delay)
    return {'ok': False, 'error': 'LOCK_TIMEOUT'}


_GAS_CONNECTION_BUSY = object()


def _attempt_call(st, actor, action, payload, timeout, draft_operation):
    lock = _actor_lock(actor)
    span = uuid.uuid4().hex
    waiting=time.monotonic()
    acquired = lock.acquire(blocking=False) if action == 'save_section' else lock.acquire(timeout=timeout)
    if not acquired and action == 'save_section':
        # A fragment must not queue a write behind a formal save or ACL check.
        _timing(action,'draft_deferred',waiting)
        return {'ok':False,'error':'DRAFT_DEFERRED'}
    if not acquired:
        _timing(action,'lock_timeout',waiting)
        with _actor_locks_guard:
            active = _lock_holders.get(lock)
            if active is None:
                details = {'holder_route': None}
            else:
                owner = active['owner']
                owner['contended'] = True
                details = {'span': owner['span'], 'holder_route': owner['route'],
                           'active_route': active['route'],
                           'held_ms': round((time.monotonic()-owner['started'])*1000)}
        _lock_diagnostic('wait_timeout', waiting_route=action,
                         wait_ms=round((time.monotonic()-waiting)*1000), **details)
        return {'ok':False,'error':'LOCK_TIMEOUT'}
    started=time.monotonic()
    with _actor_locks_guard:
        prior = _lock_holders.get(lock)
        owner = prior['owner'] if prior is not None else {
            'span': span, 'route': action, 'started': started, 'contended': False}
        _lock_holders[lock] = {'route': action, 'owner': owner}
    try:
        _timing(action,'lock_acquired',waiting)
        options = {'draft_operation': draft_operation} if draft_operation is not None else {}
        return _call_locked(st, action, payload, timeout, required_actor=actor, **options)
    finally:
        with _actor_locks_guard:
            if prior is None:
                _lock_holders.pop(lock, None)
            else:
                _lock_holders[lock] = prior
            lock.release()
        if prior is None and owner['contended']:
            _lock_diagnostic('released', span=owner['span'], holder_route=action,
                             held_ms=round((time.monotonic()-started)*1000))
        _timing(action,'call_complete',started)

def _call_locked(st,action,payload=None,timeout=20,required_actor=None,*,draft_operation=None):
    if action not in ROUTES:return {'ok':False,'error':'ROUTE_DENIED'}
    try:
        native,c=context(st)
        actor=actor_key(st)
        if required_actor is not None and actor != required_actor:
            raise PermissionError('ACTOR_CHANGED')
        if st.session_state.get('auth_connect_halted') and action!='session_revoke':
            raise PermissionError('SESSION_HALTED')
        prior=st.session_state.get('_integration_actor')
        if prior is not None and prior!=actor:
            st.session_state['auth_connect_halted']=True
            raise PermissionError('ACTOR_CHANGED')
        st.session_state['_integration_actor']=actor
        # An expired per-request assertion is not proof of session revocation.
        # Keep every business/read route closed until a fresh signed ui_context
        # positively revalidates the server session and ACL. Never reuse a jti.
        if st.session_state.get('_assertion_recheck_required') and action not in {'ui_context','session_revoke'}:
            return {'ok':False,'error':'ASSERTION_RECONFIRMATION_REQUIRED'}
        p=copy.deepcopy(payload or {})
        target = p.get('payload',{}) if action=='save_crf' else p
        if action in {'save_crf','recovery_retry','save_draft','delete_draft','save_section'} and draft_writes_blocked(st.session_state, target):
            return {'ok':False,'error':'DRAFT_INTEGRITY_MISMATCH'}
        if action in {'get_sections','save_section'}:
            principal = st.session_state.get('_integration_bound_principal')
            if (not isinstance(principal,tuple) or len(principal)!=3
                    or principal[:2]!=(actor,c['generation']) or p.get('facility_code')!='TEST01'):
                return {'ok':False,'error':'ACL_RESPONSE_MISMATCH'}
            if action == 'save_section':
                draft_operation = p if isinstance(p.get('operation_id'), str) else None
            elif draft_operation is not None:
                draft_operation = copy.deepcopy(draft_operation)
                if (any(draft_operation.get(k) != p.get(k) for k in
                        ('registration_id', 'facility_code', 'crf_type', 'visit'))
                        or not isinstance(draft_operation.get('operation_id'), str)):
                    return {'ok':False,'error':'REQUEST_INVALID'}
        if action == 'save_section':
            from isolated_privacy import redact_draft_identifiers
            if redact_draft_identifiers(p.get('data', {})) != p.get('data', {}):
                raise PermissionError('DIRECT_IDENTIFIER_NOT_ALLOWED')
        if action in ('save_crf','save_draft'):
            from isolated_privacy import redact_draft_identifiers
            body=p.get('payload',{}) if action=='save_crf' else p
            if body.get('reporter_email')!='fictional@example.invalid':
                raise PermissionError('FICTIONAL_CONTACT_REQUIRED')
            if redact_draft_identifiers(body)!=body:raise PermissionError('DIRECT_IDENTIFIER_NOT_ALLOWED')
        if action=='save_crf':
            p['staged_save']=True
            if st.session_state.get('_recovery_blocks_new'):raise PermissionError('RECOVERY_RECONCILIATION_REQUIRED')
            body=p.get('payload',{})
            if st.session_state.get('_integration_edit_subject')!=body.get('registration_id'):
                raise PermissionError('EDIT_SUBJECT_REQUIRED')
            uuid=body.get('submission_id'); key=body.get('record_key')
            digest=hashlib.sha256(json.dumps(body,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()).hexdigest()
            pending=st.session_state.setdefault('_integration_pending',{})
            if uuid in pending:
                old=pending[uuid]
                if old['actor']!=actor or old['digest']!=digest:raise PermissionError('SUBMISSION_ID_CONFLICT')
                p['expected_record_version']=old['expected']
            else:
                versions=st.session_state.get('_integration_versions',{})
                if key not in versions:raise PermissionError('OBSERVED_VERSION_REQUIRED')
                expected=versions[key]
                if type(expected) is not int or expected<0:raise PermissionError('INVALID_VERSION')
                p['expected_record_version']=expected
                pending[uuid]={'actor':actor,'digest':digest,'expected':expected}
        try:
            r=_request(action,c['url'],native,p,timeout)
            if action == 'ui_context' and not payload and r.get('ok') is False and r.get('error') == 'LOCK_TIMEOUT':
                return _GAS_CONNECTION_BUSY
        except PermissionError:
            raise
        except Exception:
            if action not in {'save_crf','save_section'}:
                raise
            r={'ok':False,'error':'RESULT_UNCONFIRMED'}
        if action in {'ui_context','backend_info','validate','get_crf_linkage','read_crf','request_status','recovery_status','get_sections'} and r.get('error') == 'AUTH_EXPIRED':
            # One read-only retry with freshly validated native identity and jti.
            # Never retry an expired write or a revoked/denied session here.
            refreshed, fresh_config = context(st)
            if actor_key(st) != actor or fresh_config != c:
                raise PermissionError('ACTOR_CHANGED')
            r = _request(action,c['url'], refreshed, p, timeout)
            if r.get('ok') is True and action in {'recovery_status','request_status'}:
                r = {**r, 'read_retried_after_auth_expiry': True}
        # The autosave UI retains the original operation and reconciles on a
        # later tick. That read must not extend this write's actor lock.
        if action == 'save_crf' and r.get('error') in {'SAVE_PENDING','AUTH_EXPIRED','RESULT_UNCONFIRMED'}:
            # SAVE_PENDING is the expected reply to an intentional staging
            # boundary. Expiry or a lost reply starts outcome recovery instead.
            trigger = r['error']
            confirmed = _reconcile_save(st, p['payload'], p['expected_record_version'], actor, timeout,
                                        planned_reply=r if trigger == 'SAVE_PENDING' else None)
            if confirmed is not None:
                recovered = trigger != 'SAVE_PENDING' or confirmed.get('reconciled_after_uncertain_response') is True
                confirmed['save_completion_path'] = 'uncertain_recovery' if recovered else 'staged_continuation'
                if recovered:
                    confirmed['reconciled_after_uncertain_response'] = True
                r = confirmed
            else:
                st.session_state['_recovery_blocks_new'] = True

        if r.get('ok') is True:
            if action in {'get_sections','save_section'}:
                from isolated_autosave_ui import classify_draft_read, draft_response_error
                if (r.get('spreadsheet_id')!=SHEET or r.get('script_id')!=SCRIPT
                        or r.get('integration_stage')!=STAGE or r.get('generation')!=c['generation']):
                    failure = 'backend_binding'
                elif actor_key(st)!=actor or st.session_state.get('_integration_bound_principal')!=principal:
                    failure = 'principal_binding'
                else:
                    failure = draft_response_error(r,p,principal[2],saving=action=='save_section')
                if not failure and action == 'get_sections' and draft_operation is not None:
                    outcome = classify_draft_read(r, draft_operation)
                    if outcome == 'integrity_mismatch':
                        failure = 'operation_binding'
                    r = {**r, 'draft_reconciliation': outcome}
                if failure:
                    _block_draft(st.session_state, p, principal, draft_operation)
                    _lock_diagnostic('draft_integrity_block', route=action, reason=failure)
                    return {'ok':False,'error':'DRAFT_INTEGRITY_MISMATCH'}
                if action == 'get_sections' and not _recheck_draft_blocks(st.session_state, p, principal, r):
                    _lock_diagnostic('draft_integrity_block', route=action, reason='operation_binding')
                    return {'ok':False,'error':'DRAFT_INTEGRITY_MISMATCH'}
            if (r.get('spreadsheet_id')!=SHEET or r.get('script_id')!=SCRIPT or
                r.get('integration_stage')!=STAGE or r.get('generation')!=c['generation']):
                raise PermissionError('RESPONSE_BINDING_MISMATCH')
            if action!='session_revoke' and (r.get('role')!='facility' or r.get('facility_code')!='TEST01'):
                raise PermissionError('ACL_RESPONSE_MISMATCH')
            if action=='ui_context' and r.get('business_writes_allowed') is True:
                user_id=r.get('user_id')
                if isinstance(user_id,str) and user_id.strip() and r.get('facilities')==['TEST01']:
                    st.session_state['_integration_bound_principal']=(actor,c['generation'],user_id)
                else:
                    st.session_state.pop('_integration_bound_principal',None)
                st.session_state.pop('_assertion_recheck_required',None)
                if not st.session_state.get('_formal_assertion_probe_logged'):
                    st.session_state['_formal_assertion_probe_logged'] = True
                    _log_formal_assertion_probe(native, c)
            if action=='validate':
                versions=r.get('record_versions')
                if not isinstance(versions,dict) or any(type(v) is not int or v<0 for v in versions.values()):
                    raise PermissionError('INVALID_VERSION_RESPONSE')
                # Preserve observed versions until explicit subject validation is repeated.
                observed=st.session_state.setdefault('_integration_versions',{})
                for key,value in versions.items():observed.setdefault(key,value)
        elif action in {'get_sections','save_section'} and r.get('error')=='DRAFT_STORE_INVALID':
            _block_draft(st.session_state, p, principal, draft_operation)
            _lock_diagnostic('draft_integrity_block', route=action, reason='draft_store')
            return {'ok':False,'error':'DRAFT_INTEGRITY_MISMATCH'}
        elif r.get('error')=='AUTH_EXPIRED' and action!='session_revoke':
            # Validate the native OIDC and unchanged 60-minute B2 deadline now.
            # If those expired, do not offer connection-only recovery.
            try:
                if actor_key(st)!=actor:raise PermissionError('ACTOR_CHANGED')
            except Exception:
                st.session_state['auth_connect_halted']=True
                raise
            st.session_state['_assertion_recheck_required']=True
            st.session_state['_connection_unconfirmed']=True
            return {'ok':False,'error':'ASSERTION_RECONFIRMATION_REQUIRED'}
        elif r.get('error') in {'AUTH_EXPIRED','SESSION_REVOKED','ACL_DENIED','ACL_CHANGED','SESSION_STORE_INVALID'}:
            st.session_state['auth_connect_halted']=True
        return r
    except PermissionError as e:
        return {'ok':False,'error':str(e) if str(e) in {
            'INTEGRATION_NOT_APPROVED','PRINCIPAL_NOT_APPROVED','CONFIG_BINDING_MISMATCH',
            'SESSION_HALTED','ACTOR_CHANGED','SUBMISSION_ID_CONFLICT','OBSERVED_VERSION_REQUIRED',
            'INVALID_VERSION','RESPONSE_BINDING_MISMATCH','ACL_RESPONSE_MISMATCH','INVALID_VERSION_RESPONSE','EDIT_SUBJECT_REQUIRED',
            'FICTIONAL_CONTACT_REQUIRED','DIRECT_IDENTIFIER_NOT_ALLOWED','RECOVERY_RECONCILIATION_REQUIRED'
        } else 'AUTHENTICATION_REQUIRED'}
    except Exception:
        # Do not leak URLs, credentials or raw transport exceptions. No retry.
        return {'ok':False,'error':'RESULT_UNCONFIRMED'}

def begin_edit(st,registration_id):
    """Explicit user action, never a silent refresh during submit/retry."""
    for page in ('peri','d90','fu'):
        pending=st.session_state.get('_juog_'+page+'_save_attempt',{})
        if pending.get('status') in ('prepared','saving','uncertain','committed'):
            return {'ok':False,'error':'RECONCILE_PENDING_FIRST'}
    result=call(st,'validate',{'registration_id':registration_id,'facility_code':'TEST01'})
    if result.get('ok') is True:
        st.session_state.setdefault('_integration_versions',{}).update(result['record_versions'])
        st.session_state['_integration_edit_subject']=registration_id
    return result
