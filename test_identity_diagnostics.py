import contextlib,time,types,unittest
import isolated_identity_diagnostics as target

class User(dict):
    is_logged_in=True

class IdentityDiagnosticsTests(unittest.TestCase):
    def make(self):
        self.output=[]
        user=User(email='yoshida.tks@kmu.ac.jp',email_verified=True,iss='https://accounts.google.com',sub='FICTIONAL_TEST_SUBJECT',aud='TEST_CLIENT',iat=int(time.time()),exp=int(time.time())+300,nonce='FIXTURE_NONCE')
        return types.SimpleNamespace(user=user,secrets={'auth':{'google':{'client_id':'TEST_CLIENT'}}},expander=lambda *a:contextlib.nullcontext(),caption=lambda *a:None,json=self.output.append)
    def test_only_verified_designated_identity_fields_displayed(self):
        st=self.make();target.render(st,PermissionError('PRINCIPAL_NOT_APPROVED'))
        self.assertEqual(set(self.output[0]),{'issuer','subject','principal_fingerprint'})
        self.assertEqual(self.output[0]['subject'],'FICTIONAL_TEST_SUBJECT')
    def test_other_principal_has_no_diagnostic_output(self):
        st=self.make();st.user['email']='other@example.invalid'
        target.render(st,PermissionError('PRINCIPAL_NOT_APPROVED'));self.assertEqual(self.output,[])
    def test_expired_native_identity_has_no_output(self):
        st=self.make();st.user['exp']=int(time.time())-1
        target.render(st,PermissionError('PRINCIPAL_NOT_APPROVED'));self.assertEqual(self.output,[])
    def test_unverified_email_has_no_output(self):
        st=self.make();st.user['email_verified']=False
        target.render(st,PermissionError('PRINCIPAL_NOT_APPROVED'));self.assertEqual(self.output,[])
    def test_configuration_errors_do_not_expose_identity(self):
        st=self.make();target.render(st,PermissionError('CONFIG_BINDING_MISMATCH'));self.assertEqual(self.output,[])

if __name__=='__main__':unittest.main()
