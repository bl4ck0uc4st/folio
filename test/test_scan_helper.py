"""Exercise the local scanner's real HTTP endpoints without dependencies."""
import http.client
import importlib.util
import json
from pathlib import Path
import threading
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('folio_helper', ROOT / 'scan' / 'helper.py')
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)
TOKEN = '0123456789abcdef0123456789abcdef'
PNG = b'\x89PNG\r\n\x1a\n' + b'sample'


class PhoneHelperTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = helper.ThreadingHTTPServer(('127.0.0.1', 0), helper.Handler)
        helper.PORT = cls.server.server_port
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        helper.STATE = helper.State(TOKEN, '127.0.0.1')
        self.base = '/p/' + helper.STATE.phone_token

    def request(self, path, method='GET', body=None, headers=None):
        connection = http.client.HTTPConnection('127.0.0.1', helper.PORT, timeout=5)
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        result = response.status, response.read(), dict(response.getheaders())
        connection.close()
        return result

    def upload(self, data=PNG, ctype='image/png', session=None, headers=None):
        query = urlencode({'s': session if session is not None else helper.STATE.session})
        return self.request(self.base + '/upload?' + query, 'POST', data, {'Content-Type': ctype, **(headers or {})})

    def test_authenticated_desktop_state(self):
        status, data, headers = self.request('/api/state?t=' + TOKEN)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data)['phoneUrl'], helper.STATE.phone_url())
        self.assertEqual(headers['Cache-Control'], 'no-store')

    def test_desktop_requires_token(self):
        for query in ['', '?t=wrong', '?t=' + 'f' * 32, '?t=%C3%A9']:
            self.assertEqual(self.request('/api/state' + query)[0], 403)

    def test_desktop_rejects_lan_or_rebound_host(self):
        for host in ['192.168.1.2', 'outside.invalid']:
            self.assertEqual(self.request('/api/state?t=' + TOKEN, headers={'Host': host + ':' + str(helper.PORT)})[0], 403)

    def test_private_network_preflight(self):
        status, _, headers = self.request('/api/state', 'OPTIONS')
        self.assertEqual(status, 204)
        self.assertEqual(headers['Access-Control-Allow-Private-Network'], 'true')

    def test_phone_requires_secret_link_and_local_host(self):
        for path in ['/p/wrong', '/', '/Folio.html']:
            self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(self.request(self.base, headers={'Host': 'outside.invalid:' + str(helper.PORT)})[0], 404)

    def test_camera_page_and_csp(self):
        status, data, headers = self.request(self.base)
        self.assertEqual(status, 200)
        self.assertIn(b'capture="environment"', data)
        self.assertIn(b'Send to Mac', data)
        self.assertIn("connect-src 'self'", headers['Content-Security-Policy'])

    def test_photo_upload_download(self):
        status, data, _ = self.upload()
        self.assertEqual(status, 200)
        pid = json.loads(data)['id']
        self.assertEqual(self.request('/api/page?' + urlencode({'t': TOKEN, 'id': pid}))[1], PNG)
        self.assertEqual(self.request(self.base + '/page?id=' + pid)[1], PNG)
        self.assertEqual(self.request('/api/page?id=' + pid)[0], 403)

    def test_bad_content_rejected(self):
        self.assertEqual(self.upload(b'<html>', 'image/png')[0], 415)
        self.assertEqual(self.upload(b'hello', 'text/plain')[0], 415)
        self.assertEqual(self.upload(b'')[0], 413)

    def test_invalid_or_oversize_content_length(self):
        for length in [str(helper.MAX_UPLOAD + 1), 'not-a-number']:
            self.assertEqual(self.upload(headers={'Content-Length': length})[0], 413)

    def test_limits(self):
        with patch.object(helper, 'MAX_PAGES', 1):
            self.assertEqual(self.upload()[0], 200)
            self.assertEqual(self.upload()[0], 507)
        with patch.object(helper, 'MAX_TOTAL', len(PNG)):
            self.assertEqual(self.upload()[0], 507)

    def test_foreign_origin(self):
        self.assertEqual(self.upload(headers={'Origin': 'https://outside.invalid'})[0], 403)

    def test_stale_scan_cannot_upload_or_complete(self):
        self.assertEqual(self.upload(session='old-session')[0], 409)
        self.assertEqual(self.request(self.base + '/done?s=old-session', 'POST')[0], 409)

    def test_removal_from_either_screen(self):
        for side in ['desktop', 'phone']:
            pid = json.loads(self.upload()[1])['id']
            query = urlencode({'t': TOKEN, 'id': pid}) if side == 'desktop' else urlencode({'s': helper.STATE.session, 'id': pid})
            path = '/api/delete?' if side == 'desktop' else self.base + '/delete?'
            self.assertEqual(self.request(path + query, 'POST')[0], 200)
            self.assertEqual(helper.STATE.pages, [])

    def test_new_scan_clears_memory_and_changes_session(self):
        self.upload()
        previous = helper.STATE.session
        self.assertEqual(self.request('/api/reset?t=' + TOKEN, 'POST')[0], 200)
        self.assertEqual(helper.STATE.pages, [])
        self.assertNotEqual(previous, helper.STATE.session)
        self.assertEqual(self.upload(session=previous)[0], 409)

    def test_status_polls_do_not_prevent_idle_shutdown(self):
        helper.STATE.last_activity = 100
        self.request('/api/state?t=' + TOKEN)
        self.request(self.base + '/state')
        self.assertEqual(helper.STATE.last_activity, 100)

    def test_foreign_page_cannot_use_desktop_api(self):
        origin = {'Origin': 'https://outside.invalid'}
        for method in ('GET', 'OPTIONS'):
            status, _, headers = self.request('/api/state?t=' + TOKEN, method, headers=origin)
            self.assertIn(status, (403, 404))
            self.assertNotIn('Access-Control-Allow-Origin', headers)
        for origin in ('null', 'file://'):
            status, _, headers = self.request('/api/state?t=' + TOKEN, 'GET', headers={'Origin': origin})
            self.assertEqual(status, 200)
            self.assertEqual(headers.get('Access-Control-Allow-Origin'), origin)

    def test_tokens_stay_separate(self):
        self.assertNotIn(TOKEN.encode(), self.request(self.base)[1])
        self.assertNotIn(TOKEN.encode(), self.request(self.base + '/state')[1])
        self.assertEqual(self.request('/api/state?t=' + helper.STATE.phone_token)[0], 403)
        self.assertEqual(self.request('/p/' + TOKEN)[0], 404)

    def test_device_name_is_escaped(self):
        helper.STATE.name = 'Case " onClick="alert(1)"><script>Oops</script>'
        status, data, _ = self.request(self.base)
        self.assertEqual(status, 200)
        self.assertNotIn(b'<script>Oops', data)
        self.assertIn(b'&quot; onClick=', data)

    def test_launcher_url(self):
        with patch.object(helper.Path, 'is_file', return_value=True), patch.object(helper, 'say'), patch.object(helper.webbrowser, 'open') as opened:
            helper.open_desktop(TOKEN)
        url = opened.call_args.args[0]
        self.assertTrue(url.startswith('file:'))
        self.assertTrue(url.endswith('/Folio.html#/scan?scanToken=' + TOKEN))
        self.assertNotIn(TOKEN, url.partition('#')[0])


if __name__ == '__main__':
    unittest.main(verbosity=2)
