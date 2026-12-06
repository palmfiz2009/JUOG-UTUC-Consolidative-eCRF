"""Authenticated, debounced section drafts inside the existing CRF pages.

Timers see Streamlit-committed widget values (text commits on blur/Enter). No
browser-local patient store, background thread, legacy URL or automatic retry.
"""
from copy import deepcopy
from datetime import date, datetime
from decimal import Decimal
from fnmatch import fnmatchcase
import hashlib
import json
from pathlib import Path
import re
import time
import uuid

SECTIONS = json.loads(Path(__file__).with_name('autosave_sections.json').read_text())
TYPES = {'peri': 'perioperative_30d', 'd90': 'day90', 'fu': 'followup'}
VISITS = ['6m', '9m', '12m', '15m', '18m', '21m', '24m']
WAIT = 2.0
_clock = time.monotonic


def canonical(value):
    def normalize(v):
        if type(v) is float and v.is_integer():
            return int(v)
        if isinstance(v, list):
            return [normalize(x) for x in v]
        if isinstance(v, dict):
            return {k: normalize(x) for k, x in v.items()}
        return v
    return json.dumps(normalize(value), ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)


def capture(page, section, state):
    patterns = SECTIONS[page][section]['keys']
    result = {}
    for key in state:
        if not any(fnmatchcase(str(key), p) for p in patterns):
            continue
        v = state[key]
        if str(key).endswith('_registration_id'):
            v = str(v).strip().upper()
        kind = 'datetime' if isinstance(v, datetime) else 'date' if isinstance(v, date) else 'value'
        result[key] = {'type': kind, 'value': v.isoformat() if kind != 'value' else deepcopy(v)}
    canonical(result)  # Reject non-JSON/nonfinite values before any request.
    return result


def observe(slot, data, now):
    """Record a change without replacing an unresolved immutable operation."""
    if canonical(slot.get('observed')) != canonical(data):
        slot['observed'] = deepcopy(data)
        slot['changed_at'] = now
    return canonical(slot.get('saved')) != canonical(data)


def observe_section(state, section, data, now):
    slots = state['slots']
    if state.get('prime_missing') and section not in slots:
        # A verified restore rebuilds the widgets. Their initial values are a
        # local baseline, not an edit or a server receipt.
        slots[section] = dict(saved=deepcopy(data), observed=deepcopy(data),
                              changed_at=0, revision=0, status='baseline')
    slot = slots.setdefault(section, {})
    return slot, observe(slot, data, now)


def prepare(slot, query, section, version, now, force=False):
    if slot.get('status') == 'conflict':
        return None
    if slot.get('pending'):
        if not force and slot.get('status') != 'deferred':
            return None
        slot['status'] = 'error'
        return deepcopy(slot['pending'])
    if canonical(slot.get('saved')) == canonical(slot.get('observed')):
        return None
    if not force and now - slot['changed_at'] < WAIT:
        return None
    op = dict(query, section=section, record_version=version,
              expected_revision=slot.get('revision', 0), operation_id=str(uuid.uuid4()),
              data=deepcopy(slot['observed']))
    slot['pending'] = op
    # Persist uncertainty BEFORE I/O: a Streamlit interruption must leave a retry control.
    slot['status'] = 'error'
    return deepcopy(op)


def acknowledge(slot, op, response):
    response = response if isinstance(response, dict) else {}
    r = response.get('receipt', {})
    r = r if isinstance(r, dict) else {}
    if (response.get('ok') is not True or response.get('audit_verified') is not True
            or response.get('record_key') != '|'.join((op['registration_id'], op['crf_type'], op['visit']))
            or type(response.get('record_version')) is not int
            or response.get('record_version') != op['record_version']
            or r.get('operation_id') != op['operation_id'] or r.get('section') != op['section']
            or type(r.get('revision')) is not int
            or r.get('revision') != op['expected_revision'] + 1
            or canonical(r.get('data')) != canonical(op['data'])):
        slot['status'] = 'error'
        return False
    slot.update(saved=deepcopy(op['data']), revision=r['revision'], status='saved')
    slot.pop('pending', None)
    return True


def draft_response_error(response, query, principal, *, saving=False):
    """Return a fixed diagnostic code without exposing receipt data."""
    if response.get('user_id') != principal or response.get('role') != 'facility':
        return 'principal_binding'
    if response.get('facility_code') != query['facility_code']:
        return 'facility_binding'
    if response.get('record_key') != '|'.join((query['registration_id'], query['crf_type'], query['visit'])):
        return 'record_key'
    if not _read_ok(response, query):
        return 'snapshot_schema'
    key, version = response['record_key'], response['record_version']
    seen = set()
    for section, event in response['sections'].items():
        op_id = event.get('operation_id')
        if event.get('action') != 'SECTION_SAVE' or event.get('section') != section:
            return 'event_binding'
        if event.get('key') != key:
            return 'record_key'
        if type(event.get('record_version')) is not int or event['record_version'] != version:
            return 'record_version'
        if event.get('actor') != principal:
            return 'principal_binding'
        if not isinstance(op_id, str) or not re.fullmatch(r'[-a-zA-Z0-9]{16,80}', op_id) or op_id in seen:
            return 'operation_id'
        try:
            if event.get('digest') != _draft_event_digest(event['data']):
                return 'event_hash'
        except (ValueError, TypeError, OverflowError):
            return 'event_hash'
        seen.add(op_id)
    if saving and (type(response.get('existing')) is not bool
                   or response.get('receipt') != response['sections'].get(query['section'])
                   or not acknowledge({}, query, response)):
        return 'operation_binding'
    return None


def draft_response_matches(response, query, principal, *, saving=False):
    return draft_response_error(response, query, principal, saving=saving) is None


def classify_draft_read(response, op):
    """Compare an already authenticated, validated snapshot with a local operation."""
    sections = response['sections']
    receipt = sections.get(op['section'])
    if any(e['operation_id'] == op['operation_id'] for e in sections.values()):
        return ('confirmed' if acknowledge({}, op, dict(response, receipt=receipt))
                else 'integrity_mismatch')
    if response['record_version'] != op['record_version']:
        return 'conflict' if response['record_version'] > op['record_version'] else 'stale'
    revision = receipt['revision'] if receipt else 0
    if revision != op['expected_revision']:
        return 'conflict' if revision > op['expected_revision'] else 'stale'
    return 'unobserved'


def _draft_event_digest(data):
    """Hash using GAS's JSON number spelling and UTF-16 object-key order."""
    def encode(value):
        if isinstance(value, dict):
            keys = sorted(value, key=lambda key: key.encode('utf-16-be', errors='surrogatepass'))
            return '{' + ','.join(encode(key) + ':' + encode(value[key]) for key in keys) + '}'
        if isinstance(value, list):
            return '[' + ','.join(map(encode, value)) + ']'
        if type(value) in (int, float):
            number = float(value)
            if number == 0:
                return '0'
            text = repr(number)
            if 1e-6 <= abs(number) < 1e21:
                decimal = format(Decimal(text), 'f')
                return decimal.rstrip('0').rstrip('.') if '.' in decimal else decimal
            mantissa, exponent = text.split('e')
            return mantissa.removesuffix('.0') + 'e' + format(int(exponent), '+d')
        return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)

    return hashlib.sha256(encode(data).encode()).hexdigest()


def _identity(st):
    from isolated_crf_adapter import actor_key
    actor = actor_key(st)
    return hashlib.sha256(canonical([actor, st.user.get('auth_time'), st.user.get('iat')]).encode()).hexdigest()


def _clear(st, page, clear_resume=False):
    prefixes = (page + '_', 'widget_' + page + '_', '_autosave_' + page)
    if clear_resume:
        # Never show a previous principal's case ID on the resume widgets.
        prefixes += ('_resume_case_' + page, '_resume_visit_' + page,
                     '_resume_action_' + page, '_resume_verified_' + page,
                     '_resume_show_' + page, '_retry_' + page + '_')
    for key in list(st.session_state):
        if str(key).startswith(prefixes):
            del st.session_state[key]


def resume_panel(page):
    import streamlit as st
    from isolated_crf_adapter import call
    from juog_common import restore_draft_state, valid_registration_id
    try:
        identity = _identity(st)
    except Exception:
        identity = None
    prior = st.session_state.get('_autosave_identity')
    if prior and prior != identity:
        for p in TYPES:
            _clear(st, p, clear_resume=True)
        for key in ('_recovery_subject', '_recovery_visit', '_recovery_open'):
            st.session_state.pop(key, None)
        st.session_state.pop('_autosave_identity', None)
        st.error('本人認証が変更・失効しました。以前の入力を破棄しました。再認証後に下書きを再開してください。')
        st.stop()
    if identity:
        st.session_state['_autosave_identity'] = identity
    # Complete one render without CRF widgets before restoring another visit.
    # Deleting their session-state keys alone lets Streamlit reconnect the old
    # browser widget values, which can then be autosaved under the new visit.
    verified_key = '_resume_verified_' + page
    verified = st.session_state.get(verified_key)
    if verified:
        if not identity or verified['identity'] != identity:
            st.session_state.pop(verified_key, None)
            st.error('本人認証を確認できません。再認証してください。')
            st.stop()
        query, result = verified['query'], verified['result']
        st.info('対象の下書きを確認しました。前の入力画面を閉じました。')
        st.caption(f"下書き照合結果：Version {result['record_version']}／保存済みセクション {len(result['sections'])}件")
        if not st.button('確認済みの下書きを表示', key='_resume_show_' + page):
            st.stop()
        st.session_state.pop(verified_key)
        _clear(st, page)
        for e in result['sections'].values():
            restore_draft_state(e['data'])
        st.session_state[page + '_registration_id'] = query['registration_id']
        st.session_state[page + '_reporter_email'] = 'fictional@example.invalid'
        if page == 'fu':
            visit = query['visit']
            st.session_state['fu_visit_month'] = visit.replace('m', 'ヶ月') + ('（終了）' if visit == '24m' else '')
        if verified.get('link'):
            st.session_state[page + '_linkage'] = verified['link']
        st.session_state['_autosave_' + page] = _loaded(identity, query, result, prime_missing=True)
        st.success('本人の下書きを照合し、保存済みセクションを読み込みました。' if result['sections'] else 'この症例・報告時期に保存済みの下書きはありません。未保存の入力は復元できません。')
    with st.expander('自動仮保存の再開・症例／報告時期の切替'):
        st.caption('入力確定後約2秒で変更セクションを保存します。文字入力はEnterまたは欄外クリックで確定してください。「保存しました」を確認してから閉じてください。')
        case = st.text_input('再開するJUOG登録番号', key='_resume_case_' + page).strip().upper()
        visit = st.selectbox('再開する報告時期', VISITS, key='_resume_visit_' + page) if page == 'fu' else ('30d' if page == 'peri' else '90d')
        if st.button('本人権限を確認して下書きを再開', key='_resume_action_' + page, disabled=not identity):
            if not valid_registration_id(case):
                st.error('正しい症例番号を入力してください。')
                return
            from juog_crf_save_ui import pending_attempt
            if pending_attempt(page, st.session_state):
                st.error('正式保存の未確定要求を先に復旧画面で照合してください。')
                return
            query = dict(registration_id=case, facility_code='TEST01', crf_type=TYPES[page], visit=visit)
            result = call(st, 'get_sections', query)
            if not _read_ok(result, query):
                st.error('下書きを照合できません。権限・通信状態を確認して再試行してください。')
                return
            link = None
            if page in ('fu', 'd90'):
                link = call(st, 'get_crf_linkage', {'registration_id': case, 'facility_code': 'TEST01'})
                if not (link.get('ok') and link.get('source_found')):
                    link = None
            _clear(st, page)
            st.session_state[verified_key] = dict(identity=identity, query=query, result=result, link=link)
            st.rerun()
        from isolated_uat_faults import render
        render(st, page, identity)


def _read_ok(r, q):
    from isolated_privacy import redact_draft_identifiers
    if not (isinstance(r, dict) and r.get('ok') is True and r.get('audit_verified') is True
            and r.get('record_key') == '|'.join((q['registration_id'], q['crf_type'], q['visit']))
            and type(r.get('record_version')) is int and r['record_version'] >= 0
            and isinstance(r.get('sections'), dict)):
        return False
    page = next((p for p, t in TYPES.items() if t == q['crf_type']), None)
    if page is None:
        return False
    for section, e in r['sections'].items():
        if (section not in SECTIONS[page] or not isinstance(e, dict)
                or not isinstance(e.get('data'), dict)
                or type(e.get('revision')) is not int or e['revision'] < 1):
            return False
        if redact_draft_identifiers(e['data']) != e['data']:
            return False
        for key, value in e['data'].items():
            if (key not in SECTIONS[page][section]['keys'] or not isinstance(value, dict)
                    or value.get('type') not in ('value', 'date', 'datetime') or 'value' not in value
                    or set(value) != {'type', 'value'}):
                return False
            v = value['value']
            if key.endswith('_registration_id') and v != q['registration_id']:
                return False
            if key == 'fu_visit_month' and v != q['visit'].replace('m', 'ヶ月') + ('（終了）' if q['visit'] == '24m' else ''):
                return False
            if key.endswith('_reporter_email') and v and v != 'fictional@example.invalid':
                return False
            try:
                canonical(v)
                if value['type'] == 'date':
                    if type(v) is not str or date.fromisoformat(v).isoformat() != v:
                        return False
                elif value['type'] == 'datetime':
                    if type(v) is not str:
                        return False
                    datetime.fromisoformat(v)
            except (ValueError, TypeError, OverflowError):
                return False
    return True


def _loaded(identity, query, result, *, prime_missing=False):
    return dict(identity=identity, query=query, version=result['record_version'], ready=True,
                prime_missing=prime_missing,
                slots={k: dict(saved=deepcopy(e['data']), observed=deepcopy(e['data']),
                               revision=e['revision'], changed_at=0, status='saved')
                       for k, e in result['sections'].items()})


def reconcile_pending_once(st, slot, query, identity, *, manual=False):
    """One authenticated read per uncertain operation; never replay a write.

    A full-page rerun can interrupt the draft response after the server append.
    Preserve the immutable pending operation until a fresh read proves the exact
    operation/data/revision. Unknown or conflicting results retain manual recovery.
    """
    op = slot.get('pending')
    if (slot.get('status') != 'error' or not isinstance(op, dict)
            or not op.get('operation_id')
            or (not manual and slot.get('reconcile_attempted') == op['operation_id'])):
        return False
    if any(st.session_state.get(k) for k in (
            'auth_connect_halted', '_connection_unconfirmed', '_assertion_recheck_required')):
        return False
    from isolated_crf_adapter import call
    try:
        if _identity(st) != identity:
            return False
        # Set before I/O: interrupted reads must not poll the service indefinitely.
        slot['reconcile_attempted'] = op['operation_id']
        result = call(st, 'get_sections', query, draft_operation=op)
        if _identity(st) != identity or not _read_ok(result, query):
            return False
        outcome = result.get('draft_reconciliation')
        if outcome == 'conflict':
            slot['status'] = 'conflict'
        if outcome != 'confirmed':
            return False
        return acknowledge(slot, op, dict(result, receipt=result['sections'][op['section']]))
    except Exception:
        return False


def section_feedback(page, section):
    import streamlit as st
    # A queued fragment tick can outlive the CRF tree when the parent switches
    # to recovery or stops on an auth failure. Do not emit into that old path.
    # In particular, do not call the transport or start a new draft operation.
    if st.session_state.get('_show_recovery') or st.session_state.get('auth_connect_halted') or st.session_state.get('_connection_unconfirmed'):
        return
    selected = st.session_state.get('_integration_page')
    if selected is not None and {'30日': 'peri', '90日': 'd90', '6〜24か月': 'fu'}.get(selected) != page:
        return
    from isolated_crf_adapter import call
    from juog_common import valid_registration_id
    from juog_crf_save_ui import pending_attempt
    try:
        identity = _identity(st)
    except Exception:
        st.caption('自動仮保存：本人認証・接続承認の確認待ち')
        return
    case = str(st.session_state.get(page + '_registration_id', '')).strip().upper()
    visit = '30d' if page == 'peri' else '90d' if page == 'd90' else str(st.session_state.get('fu_visit_month', '')).replace('ヶ月（終了）', 'm').replace('ヶ月', 'm')
    if not valid_registration_id(case) or page == 'fu' and visit not in VISITS:
        st.caption('自動仮保存：症例番号・報告時期の入力待ち')
        return
    if pending_attempt(page, st.session_state) or st.session_state.get('_recovery_blocks_new'):
        st.caption('正式保存の照合中は自動仮保存を停止しています。')
        return
    if st.session_state.get(page + '_sent'):
        st.caption('正式保存済みです。変更する場合は訂正報告を開始してください。')
        return
    query = dict(registration_id=case, facility_code='TEST01', crf_type=TYPES[page], visit=visit)
    name = '_autosave_' + page
    state = st.session_state.get(name)
    if state and (state['identity'] != identity or state['query'] != query):
        st.warning('症例・報告時期が変わりました。上部の再開・切替から対象を確認してください。自動保存は停止中です。')
        return
    if not state:
        r = call(st, 'get_sections', query)
        if not _read_ok(r, query):
            st.session_state[name] = dict(identity=identity, query=query, ready=False)
            st.caption('自動仮保存：サーバ照合できませんでした。上部の再開から再確認してください。')
            return
        state = _loaded(identity, query, r)
        if r['sections']:
            state['ready'] = False
        st.session_state[name] = state
    if not state['ready']:
        st.warning('下書きの照合・再開が必要です。上部の再開から読み込んでください。上書きはしていません。')
        return
    try:
        data = capture(page, section, st.session_state)
        slot, dirty = observe_section(state, section, data, _clock())
    except (ValueError, TypeError):
        st.error('保存できませんでした。入力値を確認してください。')
        return
    retry = False
    if slot.get('status') == 'error':
        reconcile_pending_once(st, slot, query, identity)
        if st.session_state.get('_assertion_recheck_required'):
            from isolated_connection_state import preserve
            preserve(st.session_state)
            st.rerun()
        dirty = canonical(slot.get('saved')) != canonical(slot.get('observed'))
    if slot.get('status') == 'conflict':
        st.warning('別の更新が確定しています。上部の再開操作で保存済み下書きを確認してください。')
        return
    if slot.get('status') == 'error':
        st.error('保存できませんでした。保存結果は未確定です。競合時は下書きを再開し、事務局に照合を依頼してください。')
        retry = st.button('同じ操作IDで再確認', key=f'_retry_{page}_{section}')
        from isolated_crf_adapter import draft_writes_blocked
        if draft_writes_blocked(st.session_state, query):
            if retry and reconcile_pending_once(st, slot, query, identity, manual=True):
                st.success('同じ操作IDと保存内容を台帳で確認しました。')
            return
    op = prepare(slot, query, section, state['version'], _clock(), force=retry)
    if op:
        overlay = st.empty()
        overlay.markdown(f'<style>.st-key-autosection_{page}_{section} {{position:relative}} .st-key-autosection_{page}_{section}::after {{content:"保存中";position:absolute;inset:0;background:rgba(255,255,255,.65);display:grid;place-items:center;z-index:20;pointer-events:all}}</style>', unsafe_allow_html=True)
        message = st.empty()
        message.info('保存中…')
        try:
            result = call(st, 'save_section', op)
            if result.get('error') == 'DRAFT_DEFERRED':
                if not retry:
                    slot['status'] = 'deferred'
                message.info('他の保存・認証確認が完了してから、この操作IDで仮保存します。')
                return
            from isolated_uat_faults import apply_once
            result = apply_once(st, op, identity, result)
            if result.get('error') == 'DRAFT_CONFLICT':
                # GAS also uses this code for UUID reuse with changed content.
                # Classify via the verified read on the next fragment tick.
                slot['reconcile_attempted'] = None
            ok = acknowledge(slot, op, result)
        except Exception:
            slot['status'] = 'error'
            ok = False
        finally:
            overlay.empty()
        if ok:
            message.success('保存しました')
        else:
            message.error('保存できませんでした。成功とは扱いません。同じ操作IDで再確認してください。')
            if st.session_state.get('_assertion_recheck_required'):
                # Return to the full-page signed ACL gate; do not leave a
                # retired fragment silently polling with the inputs hidden.
                from isolated_connection_state import preserve
                preserve(st.session_state)
                st.rerun()
    elif dirty and slot.get('status') != 'error':
        st.caption('変更あり・自動仮保存待ち…')
    elif not dirty:
        st.caption('変更があると自動仮保存します。' if slot.get('status') == 'baseline'
                   else '保存しました（このセクション）')


# Only this status fragment polls; other sections are not rerendered during I/O.
import streamlit as _st
section_feedback = _st.fragment(run_every="1s")(section_feedback)

