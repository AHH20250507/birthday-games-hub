"""Offline checks for the local video importer: no platform calls, media or credentials."""
import json
import time
import unittest
from unittest.mock import patch

import httpx

import server


class VideoImport(unittest.TestCase):
    base = 'http://127.0.0.1:8737'
    vid = '7123456789012345678'
    short = 'https://v.douyin.com/abc123/'
    api = '/api/douyin/frames'

    def setUp(self):
        self.app = server.app.test_client()

    def post(self, body, origin=None):
        return self.app.post(self.api, base_url=self.base, json=body,
                             headers={'Origin': origin or self.base})

    def test_preview_static_files(self):
        for file, code in [('/', 200), ('/video-import.js', 200), ('/video-import.css', 200),
                           ('/server.py', 404), ('/example-game.json', 404)]:
            with self.app.get(file, base_url=self.base) as response:
                self.assertEqual(response.status_code, code)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')

    def test_input_validation(self):
        with patch.object(server, 'read_share') as read:
            self.assertEqual(self.post({}).status_code, 400)
            self.assertEqual(self.post({'url': self.short}, 'https://example.org').status_code, 403)
            self.assertEqual(self.post({'url': 'x' * 4200}).status_code, 413)
            read.assert_not_called()

    def test_short_link_and_public_page(self):
        item = {'aweme_id': self.vid, 'video': {'duration': 12000}, 'desc': '接力'}
        document = {'loaderData': {'page': {'videoInfoRes': {'item_list': [item]}}}}
        def reply(req):
            if str(req.url) == self.short:
                return httpx.Response(302, headers={'location': 'https://www.douyin.com/video/'+self.vid+'?share=1'})
            self.assertEqual(str(req.url), 'https://www.iesdouyin.com/share/video/'+self.vid+'/')
            return httpx.Response(200, text='<script>window._ROUTER_DATA = '+json.dumps(document)+'</script>')
        with httpx.Client(transport=httpx.MockTransport(reply)) as client:
            vid = server.resolve(client, self.short)
            self.assertEqual(vid, self.vid)
            self.assertEqual(server.public_item(client, vid, time.monotonic()+2), item)

    def test_nonvideo_input(self):
        for text in ['https://www.douyin.com/user/test', '不是视频', 'https://example.org/abc123/']:
            with self.assertRaises(server.Unavailable):
                server.resolve(None, text)

    def test_error_and_recovery(self):
        data = {'id': self.vid, 'frames': [], 'duration': 5}
        with patch.object(server, 'read_share', side_effect=[server.Unavailable('内容不可用'),data]) as stub:
            response = self.post({'url': self.short})
            self.assertEqual(response.status_code, 422)
            self.assertEqual(response.get_json()['error'], '内容不可用')
            self.assertEqual(self.post({'url': self.short}).get_json(), data)
            stub.assert_called_with(self.short)


if __name__ == '__main__':
    unittest.main()
