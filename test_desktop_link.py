"""No account, network access or real tokens needed."""
import base64
import json
import re
import unittest
from unittest.mock import patch

import desktop_link as link


class LinkTests(unittest.TestCase):
    def setUp(self):
        self.client = link.make_app().test_client()
        page = self.client.get('/', base_url=link.ORIGIN)
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.headers['X-Frame-Options'], 'DENY')
        self.key = re.search("'X-Workbench':'([^']+)'", page.text).group(1)
        self.assertGreater(len(self.key), 32)

    def post(self, packet, origin=link.ORIGIN, key=None):
        return self.client.post('/data', base_url=link.ORIGIN, json=packet,
                                headers={'Origin': origin, 'X-Workbench': self.key if key is None else key})

    @patch('worker.github')
    def test_only_local_helper_can_query(self, gh):
        for origin in ('null', 'https://example.org', 'https://ahh20250507.github.io'):
            self.assertEqual(self.post({}, origin=origin).status_code, 403)
        self.assertEqual(self.post({}, key='').status_code, 403)
        self.assertEqual(self.client.get('/', base_url='http://example.org').status_code, 403)
        self.assertEqual(self.client.get('/', base_url=link.ORIGIN, headers={'Sec-Fetch-Dest': 'iframe'}).status_code, 403)
        gh.assert_not_called()

    @patch('worker.github')
    def test_fixed_paths_and_methods(self, gh):
        for path in ['/contents/state.json', link.ROOT+'../state.json', link.ROOT+'queue.json?ref=dev',
                     link.ROOT+'covers/a.jpg', link.ROOT+'queue.json?ref=main&path=other', '/actions']:
            for method in ['GET', 'PUT', 'DELETE']:
                self.assertEqual(self.post(dict(path=path, method=method)).status_code, 400)
        gh.assert_not_called()

    @patch('worker.github')
    def test_verified_writes_and_conflicts(self, gh):
        path = link.ROOT+'queue.json'
        packet = dict(path=path, method='PUT', body=dict(branch='main', content='W10=', sha='a'*40))
        repo = {'private': True, 'full_name': link.worker.REPO}
        gh.side_effect = [repo, {'content': {'sha': 'b'*40}}, repo, link.worker.Conflict(), dict(repo, private=False)]
        self.assertEqual(self.post(packet).json, {'content': {'sha': 'b'*40}})
        args = gh.call_args_list[1].args
        self.assertEqual((args[0], args[1]['sha']), (path, 'a'*40))
        self.assertEqual(self.post(packet).status_code, 409)
        self.assertEqual(self.post(packet).status_code, 503)
        self.assertEqual(gh.call_count, 5)

    @patch('worker.github')
    def test_bad_inputs_do_not_reach_github(self, gh):
        for name, raw in [('library.json', {'ai': {'key': 'do-not-send'}}), ('queue.json', [{'link': 'https://elsewhere.invalid'}]),
                          ('queue.json', [{}]*21), ('covers/12345678-1234-1234-1234-123456789012.jpg', {})]:
            content = base64.b64encode(json.dumps(raw).encode()).decode()
            packet = dict(path=link.ROOT+name, method='PUT', body=dict(branch='main', content=content))
            self.assertEqual(self.post(packet).status_code, 400)
        gh.assert_not_called()

    @patch('worker.github')
    def test_only_expected_read_fields(self, gh):
        gh.side_effect = [{'private': True, 'full_name': link.worker.REPO},
                          {'encoding': 'base64', 'content': 'W10=', 'sha': 'b'*40, 'download_url': 'never-return'}]
        result = self.post(dict(path=link.ROOT+'queue.json?ref=main', method='GET'))
        self.assertEqual(set(result.json), {'encoding', 'content', 'sha'})
        self.assertNotIn('Access-Control-Allow-Origin', result.headers)
