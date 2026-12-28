import json
import unittest
from unittest.mock import Mock, patch
import uuid

import httpx
import worker as w


class Desk(unittest.TestCase):
    def setUp(self):
        self.frames = [dict(src='data:image/jpeg;base64,/9j/'+c+'A==', at=i+1) for i,c in enumerate('ABCDEF')]
        self.item = dict(id='7123456789012345678', title='TITLE_EXCLUDED', duration=40.9, frames=self.frames)
        self.result = dict(name='绕桌换向', steps=['围桌走动','转身换向'], evidence=[[1,2],[4,5]], cover=4,
                           caption='换向', unrelated='secret')
        self.job = dict(id=str(uuid.uuid4()), link='https://v.douyin.com/XYZ123/',status='pending')

    def test_claim_race_and_recovery(self):
        with patch.object(w,'inbox',return_value=([self.job], 'sha')), patch.object(w,'put') as write:
            job=w.claim(); self.assertEqual(job['status'],'processing'); write.assert_called_once()
            self.assertIsNone(w.claim()); job['started']=0
            self.assertIsNone(w.claim()); self.assertEqual(job['status'],'failed')
            self.assertEqual(write.call_count,2)

    def test_only_one_real_cover(self):
        with patch.object(w,'verify_repo'), patch.object(w,'read_share',return_value=self.item), \
                patch.object(w,'analyze',return_value=self.result),patch.object(w,'put') as write:
            result=w.process(self.job,'unused')
            self.assertEqual(result['status'],'ready');self.assertEqual(result['frame']['at'],4)
            self.assertNotIn('unrelated',result['game']);self.assertNotIn('data:image',str(result))
            self.assertNotIn('TITLE_EXCLUDED',str(result));write.assert_called_once()
            self.assertEqual(write.call_args.args[1], b'\xff\xd8\xff\x0c')

    def test_no_title_no_unrelated_fields_in_ai_request(self):
        reply=httpx.Response(200,json={'choices':[{'message':{'content':json.dumps(self.result)}}]})
        with patch.object(w.httpx,'post',return_value=reply) as call:
            w.analyze(self.frames,'unused')
            body=call.call_args.kwargs['json']
            self.assertEqual(call.call_args.args[0],'https://ai666.live/v1/chat/completions')
            self.assertEqual(body['model'],'gpt-6.3-astra')
            self.assertEqual(len(body['messages'][1]['content']),12)
            self.assertNotIn('TITLE_EXCLUDED',str(body));self.assertNotIn('unused',str(body))
            self.assertFalse(call.call_args.kwargs['follow_redirects'])

    def test_reject_no_evidence_false_references_and_unclear(self):
        for delta in [dict(evidence=[]),dict(evidence=[[1],[2]]),dict(evidence=[[1,2],[8,4]]),dict(cover=3),dict(unclear='不明确')]:
            with self.assertRaises(w.Unavailable):w.draft({**self.result,**delta},self.frames)
        with self.assertRaises(w.Unavailable):w.draft(self.result,[self.frames[0]]*6)

    def test_refuse_public_and_untrusted_urls(self):
        with patch.object(w,'github',return_value={'private':False,'full_name':w.REPO}):
            with self.assertRaises(w.Unavailable):w.verify_repo()
        with patch.object(w,'read_share') as read:
            with self.assertRaises(w.Unavailable):w.process({'link':'https://example.org/'},'dummy')
            read.assert_not_called()

    def test_windows_setup_passes_text_to_credential_manager(self):
        cred = Mock()
        with patch.dict(w.sys.modules, {'win32cred': cred}), patch.object(w.sys, 'platform', 'win32'), \
                patch.object(w.sys, 'stdin', Mock(isatty=lambda: True)), \
                patch.object(w.getpass, 'getpass', return_value='  fake-value  '), patch('builtins.print') as log:
            w.setup()
            cred.CredWrite.assert_called_once()
            item = cred.CredWrite.call_args.args[0]
            self.assertEqual(item['TargetName'], w.CREDENTIAL)
            self.assertEqual(item['CredentialBlob'], 'fake-value')
            cred.CredRead.return_value = {'CredentialBlob': item['CredentialBlob'].encode('utf-16-le')}
            with patch.dict(w.os.environ, {'BGH_AI_KEY': ''}):
                self.assertEqual(w.key_for_worker(), 'fake-value')
            self.assertNotIn('fake-value', str(log.call_args_list))

    def test_no_secret_no_queue_consumption(self):
        with patch.object(w,'claim') as claim:
            with self.assertRaises(w.Unavailable):w.run_once('')
            claim.assert_not_called()

    def test_complete_preserves_concurrent_submission(self):
        self.job.update(status='processing',lease='first')
        with patch.object(w,'inbox',side_effect=[([dict(self.job)],'a'),([dict(self.job),{'id':'other'}],'b')]),\
             patch.object(w,'put',side_effect=[w.Conflict(),None]) as write:
            w.complete(self.job,{'status':'ready'})
            self.assertEqual(json.loads(write.call_args.args[1])[1],{'id':'other'})
            self.assertEqual(write.call_args.args[2],'b')

if __name__=='__main__':unittest.main()
