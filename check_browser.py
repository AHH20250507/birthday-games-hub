"""Offline Chromium UI test. Routes all requests to fixtures; uses no real tokens."""
from pathlib import Path
import sys,json,base64,uuid,io,traceback,tempfile
from unittest.mock import patch
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
from PIL import Image
root=Path(__file__).resolve().parent
folder=tempfile.TemporaryDirectory();w=Path(folder.name)
sys.path.insert(0,str(root))
import worker as desk
host='https://ahh20250507.github.io/birthday-games-hub/'
api='https://api.github.com/repos/'+desk.REPO
branch='test-bgh-'+uuid.uuid4().hex[:12]
desk.BRANCH=branch
cache={}; errors=[]; requests=[]
def via_gh(path='',data=None,missing=False):
 if not path: return {'private':True,'full_name':desk.REPO}
 assert path.startswith('/contents/workbench-v2/'),path
 if data:
  assert data['branch']==branch
  assert 'dummy' not in str(data)
  if path.endswith('json'):
   payload=base64.b64decode(data['content']);assert all(t not in payload for t in [b'dummy',b'old-key',b'old-sync',b'data:image',b'fake-ai',b'sharing title'])
  if (cache.get(path) or {}).get('sha')!=data.get('sha'):raise desk.Conflict()
  cache[path]={'sha':uuid.uuid4().hex,'encoding':'base64','content':data['content']};return {'content':cache[path]}
 assert path.endswith('?ref='+branch),path
 return cache.get(path.split('?')[0])
def handler(route):
 req=route.request;u=req.url
 if u.startswith(host):
  name=u[len(host):].split('?')[0] or 'index.html'; assert name in ['index.html','app.js','private-sync.js','video-import.js','video-import.css','vision.txt']
  return route.fulfill(path=str(root/name))
 if not u.startswith(api):
  if u.startswith('https://v.douyin.com/'):return route.abort()
  errors.append('unexpected URL '+u.split('?')[0]);return route.abort()
 try:
  headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET, PUT, OPTIONS'}
  if req.method=='OPTIONS':return route.fulfill(status=204,headers=headers)
  assert req.headers.get('authorization')=='Bearer github_pat_dummy_device'
  path=u[len(api):];data=req.post_data_json
  requests.append((req.method,path))
  if data:
   assert data.get('branch')=='main';data['branch']=branch
  result=via_gh(path.replace('?ref=main','?ref='+branch),data,True)
  route.fulfill(status=404 if result is None else 200,headers=headers,json=result or {})
 except desk.Conflict:route.fulfill(status=409,headers=headers,json={})
 except Exception:errors.append(traceback.format_exc());route.abort()
def init(b,width):
 page=b.new_page(viewport={'width':width,'height':870},is_mobile=width<600,has_touch=width<600)
 page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(10000)
 def dialog(d):
  if d.type=='confirm' and '两端内容不同' in d.message: d.dismiss();return
  if d.type=='alert':errors.append(d.message)
  d.accept()
 page.on('dialog',dialog);page.route('**/*',handler);page.goto(host)
 return page
def wait(p,expr):
 import time
 until=time.monotonic()+10
 while not p.evaluate(expr):
  assert time.monotonic()<until,expr
  p.wait_for_timeout(120)
def connect(p):
 p.click('#btnSettings');p.fill('#s_token','github_pat_dummy_device');p.fill('#s_key','fake-ai');p.click('#s_sync');wait(p,'!document.querySelector("#s_sync").disabled');print('status',p.inner_text('#sync_info'),flush=True);assert p.get_attribute('#sync_info','data-mode')=='ok';p.click('.mclose')
def snap(p,name):
 p.screenshot(path=w/(name+'.png'));assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
def run(b):
 global p
 p=init(b,390);snap(p,'v2-home')
 assert p.evaluate('state.ai.model')==desk.MODEL=='gpt-6.3-astra'
 for url,model,expected in [('https://ai666.live/v1/','gpt-5.6-sol',desk.MODEL),('https://ai666.live/v1','custom','custom'),('https://other.example/v1','gpt-5.6-sol','gpt-5.6-sol')]:
  p.evaluate('([url,model])=>{const v=PrivateSync.payload(state); v.ai={...v.ai,url,model}; localStorage.setItem(KEY,JSON.stringify(v));}',[url,model])
  p.reload();assert p.evaluate('state.ai.model')==expected
 p.evaluate('state.ai.url=AI_DEF.url;state.ai.model="gpt-5.6-sol";rawSave()');p.reload()
 assert p.evaluate('state.ai.model')=='gpt-5.6-sol'
 p.evaluate('localStorage.removeItem(KEY)');p.reload()
 old=p.evaluate('PrivateSync.payload(state)');old['cur'].update(name='测试',theme='生日会',script='稿件',people=16);old['ai'].update(key='old-key');old['sync']={'code':'old-sync'}
 p.evaluate('obj=>localStorage.setItem("bgh_v1",JSON.stringify(obj))',old);p.reload();assert p.evaluate('state.cur.script==="稿件" && state.ai.key==="" && !localStorage[KEY].includes("old-")');
 with p.expect_download() as info: connect(p)
 assert json.load(open(info.value.path(),encoding='utf8'))['data']['cur']['theme']=='生日会'
 p.click('#btnAiImport');p.fill('#ai_text',r'8.28 复制打开抖音，看看【sharing title】 https\://v.douyin.com/MockVideo123/ 后缀');snap(p,'v2-submit');p.click('#ai_go');p.wait_for_selector('.vi-job');assert '等待电脑' in p.inner_text('#job_list');snap(p,'v2-wait');print('PASS mobile submit, old library settings excluded',flush=True)
 frames=[]
 for i in range(6):
  output=io.BytesIO();Image.new('RGB',(90,160),(i*20,137,98)).save(output,format='JPEG');frames.append(dict(at=i,src='data:image/jpeg;base64,'+base64.b64encode(output.getvalue()).decode()))
 item={'id':'7000000000000000000','duration':6,'frames':frames}
 out=dict(name='同步测试',cat='破冰暖场',min=6,max=20,dur=5,desc='测试',steps=['站好','换向'],evidence=[[1,2],[2,5]],cover=5,caption='转身',suggestions='主持人给出口令',groupSizes=[6,6])
 with patch.object(desk,'read_share',return_value=item),patch.object(desk,'analyze',return_value=out):assert desk.run_once('fake-ai')
 p.evaluate('PrivateSync.refreshJobs()');p.click('[data-act=review]');p.wait_for_selector('#e_save');assert p.locator('#vi_chosen figure').count()==1;assert p.evaluate('state.user.length===0');snap(p,'v2-review');p.click('#e_save');p.wait_for_selector('.vi-detail');assert p.locator('.vi-detail img').count()==1
 wait(p,'!state.sync.dirty && !document.querySelector(".vi-job")');p.click('.mclose');assert p.evaluate('state.user[0].video.frames.length===1&&!localStorage[KEY].includes("data:image")');print('PASS desktop claim -> one screenshot -> review before sync -> queue acknowledgment',flush=True)
 q=init(b,1350);connect(q);wait(q,'document.querySelector(".vi-cover img")?.naturalWidth>0');assert q.evaluate('state.user[0].video.frames[0].at===4 && state.cur.script==="稿件"');snap(q,'v2-desktop')
 q.click('.vi-cover');q.click('[data-madd]');wait(q,'!state.sync.dirty');assert q.evaluate('state.cur.items.length===1');p.click('#btnSettings');p.click('#s_sync');wait(p,'!document.querySelector("#s_sync").disabled');assert p.evaluate('state.cur.items.length===1');p.click('.mclose');print('PASS two distinct browsers, plan and JPEG round trip',flush=True)
 p.evaluate('state.cur.name="本机更改";rawSave(true)');q.evaluate('state.cur.name="其他设备的更改";save()');wait(q,'!state.sync.dirty');p.click('#btnSettings');p.click('#s_sync');wait(p,'!document.querySelector("#s_sync").disabled');assert '暂停覆盖' in p.inner_text('#sync_info'),p.inner_text('#sync_info');assert p.evaluate('state.cur.name==="本机更改" && state.sync.dirty');print('PASS diverging edits not overwritten',flush=True)
 assert not errors,errors
 print('Passed,',len(requests),'requests', 'offline',flush=True)

if __name__=='__main__':
 with patch.object(desk,'github',side_effect=via_gh),sync_playwright() as pw:
  browser=pw.chromium.launch(headless=True)
  try:run(browser)
  finally:browser.close();folder.cleanup()
