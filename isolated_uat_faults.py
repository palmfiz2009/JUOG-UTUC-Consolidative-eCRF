"""Explicit one-shot acknowledgement-loss exercise in the EXISTING fixture only.

Does not alter transport, GAS, authorization, payloads or formal CRF saves.
An armed exercise discards one already-verified section response at the UI boundary.
"""
import time


def render(st, page, identity):
    from isolated_crf_adapter import context
    try:
        context(st)  # pinned fixture, native identity, approved profile and secrets binding
    except Exception:
        return
    state = st.session_state.get('_autosave_' + page, {})
    query = state.get('query', {})
    if (not identity or state.get('identity') != identity or not state.get('ready')
            or query.get('registration_id') != 'JUOG-901'
            or query.get('facility_code') != 'TEST01'):
        return
    st.caption('隔離障害試験：架空JUOG-901のみ。次の仮保存の正常応答を画面側で1回破棄します。実通信断そのものではありません。')
    if st.button('次の仮保存応答を1回破棄する（隔離試験）', key='_uat_ack_arm_' + page):
        st.session_state['_uat_ack_loss'] = dict(identity=identity, query=dict(query),
                                               version=state['version'], until=time.monotonic()+120)
        st.session_state.pop('_uat_ack_loss_observed', None)
    if st.session_state.get('_uat_ack_loss'):
        st.info('障害試験を予約しました（120秒以内の次の対象仮保存1回）。')
        if st.button('応答破棄の予約を解除', key='_uat_ack_cancel_' + page):
            st.session_state.pop('_uat_ack_loss', None)
    if st.session_state.get('_uat_ack_loss_observed') == identity:
        st.caption('試験用に仮保存応答を1回破棄しました。保存済みの判定には別の認証付き読出し照合が必要です。')


def apply_once(st, op, identity, result):
    armed = st.session_state.get('_uat_ack_loss')
    if not isinstance(armed, dict):
        return result
    if armed.get('identity') != identity or time.monotonic() >= armed.get('until', 0):
        st.session_state.pop('_uat_ack_loss', None)
        return result
    query = {k: op.get(k) for k in ('registration_id', 'facility_code', 'crf_type', 'visit')}
    if (query.get('registration_id') != 'JUOG-901' or query.get('facility_code') != 'TEST01'
            or query != armed.get('query') or op.get('record_version') != armed.get('version')):
        return result
    # Never convert a denial/failure/unknown response into success or a simulated loss.
    if not isinstance(result, dict) or result.get('ok') is not True or result.get('audit_verified') is not True:
        return result
    from isolated_crf_adapter import context
    context(st)  # fail closed if environment or principal binding changed during I/O
    from isolated_autosave_ui import _identity
    if _identity(st) != identity:
        st.session_state.pop('_uat_ack_loss', None)
        return result
    st.session_state.pop('_uat_ack_loss', None)
    st.session_state['_uat_ack_loss_observed'] = identity
    return {'ok': False, 'error': 'UAT_ACKNOWLEDGEMENT_DROPPED'}
