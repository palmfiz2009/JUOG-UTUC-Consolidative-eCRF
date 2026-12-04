import ast
import pathlib
import unittest
from types import SimpleNamespace
from unittest.mock import Mock


class LogoutTests(unittest.TestCase):
    def setUp(self):
        source = pathlib.Path(__file__).with_name('streamlit_app.py').read_text()
        tree = ast.parse(source)
        fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'safe_logout')
        self.st = SimpleNamespace(user={'iat': 100, 'exp': 5000}, logout=Mock())
        self.context = Mock()
        self.call = Mock(return_value={'ok': True, 'revoked': True})
        scope = dict(st=self.st, context=self.context, call=self.call,
                     time=SimpleNamespace(time=lambda: 200))
        exec(compile(ast.Module(body=[fn], type_ignores=[]), '<logout>', 'exec'), scope)
        self.logout = scope['safe_logout']

    def test_unapproved_principal_can_leave_without_business_request(self):
        self.context.side_effect = PermissionError('PRINCIPAL_NOT_APPROVED')
        self.logout()
        self.st.logout.assert_called_once_with()
        self.call.assert_not_called()

    def test_approved_principal_requires_confirmed_revocation(self):
        self.logout()
        self.call.assert_called_once_with(self.st, 'session_revoke', {})
        self.st.logout.assert_called_once_with()

    def test_unconfirmed_revocation_keeps_approved_session_halted(self):
        for response in ({'ok': False}, {'ok': True}, {'ok': True, 'revoked': False},
                         {'ok': False, 'error': 'PRINCIPAL_NOT_APPROVED'}):
            with self.subTest(response=response):
                self.call.return_value = response
                with self.assertRaisesRegex(PermissionError, 'REVOCATION_UNCONFIRMED'):
                    self.logout()
                self.st.logout.assert_not_called()

    def test_other_identity_or_configuration_failures_do_not_bypass_revocation(self):
        for code in ('INTEGRATION_NOT_APPROVED', 'CONFIG_BINDING_MISMATCH',
                     'OIDC_TOKEN_EXPIRED_OR_MISSING', 'IDENTITY_CLAIMS_INVALID'):
            with self.subTest(code=code):
                self.context.side_effect = PermissionError(code)
                with self.assertRaisesRegex(PermissionError, code):
                    self.logout()
                self.st.logout.assert_not_called()
                self.call.assert_not_called()

    def test_unexpected_context_exception_is_not_suppressed(self):
        self.context.side_effect = RuntimeError('unavailable')
        with self.assertRaises(RuntimeError):
            self.logout()
        self.st.logout.assert_not_called()

    def test_expired_login_retains_existing_local_logout_behavior(self):
        self.st.user['exp'] = 199
        self.logout()
        self.st.logout.assert_called_once_with()
        self.context.assert_not_called()
        self.call.assert_not_called()


if __name__ == '__main__':
    unittest.main()
