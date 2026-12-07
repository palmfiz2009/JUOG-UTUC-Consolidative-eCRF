"""Hash JSON using the on-ledger GAS serialization."""

from decimal import Decimal
import hashlib
import json


def gas_json_digest(value, *, canonical_keys=False):
    def index_key(key):
        if key.isascii() and key.isdigit() and len(key) <= 10 and (key == '0' or not key.startswith('0')):
            number = int(key)
            if number < 2**32 - 1:
                return (0, number)
        return (1, 0)

    def encode(item):
        if isinstance(item, dict):
            if canonical_keys:
                keys = sorted(item, key=lambda key: key.encode('utf-16-be', errors='surrogatepass'))
            else:
                # JS enumerates array indices before the remaining insertion-ordered keys.
                keys = sorted(item, key=index_key)
            return '{' + ','.join(encode(key) + ':' + encode(item[key]) for key in keys) + '}'
        if isinstance(item, list):
            return '[' + ','.join(map(encode, item)) + ']'
        if type(item) in (int, float):
            number = float(item)
            if number == 0:
                return '0'
            number_text = repr(number)
            if 1e-6 <= abs(number) < 1e21:
                decimal = format(Decimal(number_text), 'f')
                return decimal.rstrip('0').rstrip('.') if '.' in decimal else decimal
            mantissa, exponent = number_text.split('e')
            return mantissa.removesuffix('.0') + 'e' + format(int(exponent), '+d')
        return json.dumps(item, ensure_ascii=False, separators=(',', ':'), allow_nan=False)

    return hashlib.sha256(encode(value).encode()).hexdigest()
