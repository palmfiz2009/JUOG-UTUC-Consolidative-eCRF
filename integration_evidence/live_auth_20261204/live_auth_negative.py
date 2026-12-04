"""Authorized negative requests to the fixed fictional-data UAT deployment.

The signing key is read only from a temporary restricted local config file.
Neither credentials nor assertions are written into the evidence output.
"""
import base64
import hashlib
import hmac
import json
from pathlib import Path
import time
import urllib.request
import uuid

URL = 'https://script.google.com/macros/s/AKfycbxrn_U2A4PXxyaNcf2eGpIdGrcaeYJ7tpV5O8WukUqunQSczMJ6tAmA8VvJaMKZBg3z/exec'
CONFIG = Path('/workspace/shared/juog-isolated-auth-test-config.json')
config = json.loads(CONFIG.read_text())
assert config['spreadsheetId'] == '1XaLdVGN39skmXVhiyPN-uOb9B8zjo3rmbNgYZCndJRs'
assert config['notificationsDisabled'] is True


def encode(data):
    return base64.urlsafe_b64encode(data).decode().rstrip('=')


def sign(request_json, wrong_hash=False, fake_signature=False):
    now = int(time.time())
    claim = dict(v=2, iss=config['bridgeIssuer'], aud=config['audience'],
                 oidc_issuer=config['oidcIssuer'], sub='FICTIONAL_UAT_NEGATIVE_NO_ACCOUNT',
                 iat=now, exp=now+15,
                 request_hash='0'*64 if wrong_hash else hashlib.sha256(request_json.encode()).hexdigest(),
                 session=dict(sid=uuid.uuid4().hex+uuid.uuid4().hex,
                              jti=uuid.uuid4().hex, token_iat=now, deadline=now+3600,
                              generation=config['sessionStoreGeneration']))
    encoded = encode(json.dumps(claim, separators=(',', ':')).encode())
    signature = b'\x00'*32 if fake_signature else hmac.new(config['signingKey'].encode(), encoded.encode(), hashlib.sha256).digest()
    return {'request_json': request_json, 'identity_assertion': encoded+'.'+encode(signature)}


results = []
for action in ['get_sections', 'save_crf']:
    request = {'action': action, 'payload': {'registration_id': 'JUOG-901', 'facility_code': 'TEST01', 'crf_type': 'perioperative_30d', 'visit': '30d'}}
    raw = json.dumps(request, separators=(',', ':'))
    for case, expected in [('unsigned', 'AUTH_REQUIRED'), ('forged_signature', 'AUTH_INVALID'), ('tampered_request_hash', 'REQUEST_SIGNATURE_MISMATCH'), ('legacy_token_only', 'AUTH_REQUIRED')]:
        if case == 'unsigned':
            envelope = request
        elif case == 'legacy_token_only':
            envelope = dict(request, token='FICTIONAL_LEGACY_SHARED_TOKEN_TEST')
        else:
            envelope = sign(raw, wrong_hash=case == 'tampered_request_hash', fake_signature=case == 'forged_signature')
        started = time.time()
        try:
            with urllib.request.urlopen(urllib.request.Request(URL, data=json.dumps(envelope).encode(), headers={'Content-Type': 'application/json'}), timeout=45) as response:
                status = response.status
                body = json.loads(response.read().decode())
            result = {'case': case, 'action': action, 'request_without_credentials': request, 'http_status': status, 'response': body, 'expected_error': expected, 'pass': body == {'ok': False, 'error': expected}}
        except Exception as error:
            result = {'case': case, 'action': action, 'error_type': type(error).__name__, 'pass': False}
        result['started_unix'] = started
        result['elapsed_seconds'] = round(time.time()-started, 3)
        results.append(result)
        Path('live_auth_negative_results.json').write_text(json.dumps(results, ensure_ascii=False, indent=2))
        print(json.dumps({k: result.get(k) for k in ['case','action','response','pass']}, ensure_ascii=False), flush=True)
