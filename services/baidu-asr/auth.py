"""Exchange a Baidu speech application's key pair without exposing it in URLs."""
import asyncio
from http.client import HTTPSConnection
import json
import re
import time
from urllib.parse import urlencode

from credentials import Credentials


class AuthError(Exception):
    pass


def exchange(credentials):
    conn = HTTPSConnection('aip.baidubce.com', timeout=4)
    form = urlencode({'grant_type': 'client_credentials', 'client_id': credentials.api_key,
                      'client_secret': credentials.secret_key})
    try:
        conn.request('POST', '/oauth/2.0/token', body=form,
                     headers={'Content-Type': 'application/x-www-form-urlencoded'})
        response = conn.getresponse()
        if response.status != 200:
            raise AuthError()
        payload = json.loads(response.read(65536))
        token, expires = payload['access_token'], payload['expires_in']
        if (not isinstance(token, str) or not re.fullmatch(r'[-a-zA-Z0-9._~+/=]{8,2048}', token)
                or type(expires) is not int or expires <= 0):
            raise AuthError()
        return token, expires
    except Exception:
        raise AuthError() from None
    finally:
        conn.close()


class Tokens:
    def __init__(self, credentials):
        self.credentials = credentials
        self.lock = asyncio.Lock()
        self.expires = 0
        self.token = None

    async def get(self):
        async with self.lock:
            if self.expires <= time.monotonic():
                self.token, ttl = await asyncio.to_thread(exchange, self.credentials)
                self.expires = time.monotonic() + max(0, ttl - 120)
            return self.token


if __name__ == '__main__':
    try:
        exchange(Credentials.load())
    except (AuthError, OSError, ValueError, RecursionError):
        raise SystemExit('OAuth unavailable. Check local configuration, TLS, network and app status.') from None
    print('OAuth exchange succeeded. ASR permission and recognition not tested.')
