"""Read-only self-identification for the PI-designated isolated test account.

No authorization grant, network request, token, nonce or signing key is shown.
This module is called only after the normal allowlist has rejected the account.
"""
import time
from uat_identity_proposal import identity_proposal


def render(st, error):
    if str(error) != 'PRINCIPAL_NOT_APPROVED':
        return
    if (st.user.get('email') != 'yoshida.tks@kmu.ac.jp'
            or st.user.get('email_verified') is not True):
        return
    try:
        proposal = identity_proposal(st.user, st.secrets['auth']['google']['client_id'], int(time.time()))
    except (PermissionError, KeyError, TypeError):
        return
    with st.expander('隔離試験アカウントの本人IDを確認'):
        st.caption('本人確認用の情報です。表示してもアクセス権限は追加されません。')
        st.json({'issuer': st.user.get('iss'), 'subject': st.user.get('sub'),
                 'principal_fingerprint': proposal['principal_fingerprint']})
