"""Local-only preview server. No access to browser profiles or cloud workspaces."""
from __future__ import annotations

import argparse
import base64
import json
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.parse as url
from pathlib import Path

import httpx
from flask import Flask, abort, jsonify, request, send_from_directory

ROOT = Path(__file__).resolve().parent
app = Flask(__name__, static_folder=None)
app.config.update(MAX_CONTENT_LENGTH=4096)
PORT = 8737
BUSY = threading.BoundedSemaphore(2)
MAX_BYTES = 128 * 1024 * 1024
MAX_SECONDS = 180
UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) '
      'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')
SHORT = re.compile(r'https://v\.douyin\.com/[A-Za-z0-9_-]{3,80}/?')
DIRECT = re.compile(r'https://(?:(?:www\.)?douyin\.com/video|www\.iesdouyin\.com/share/video)/(\d{12,21})/?')


class Unavailable(Exception):
    pass


def media_url(raw):
    """Only accept published playback addresses; re-check every hop."""
    u = url.urlsplit(raw)
    if u.scheme != 'https' or u.username is not None or u.port not in (443, None):
        return False
    return bool(re.fullmatch(r'(?:[A-Za-z0-9-]+\.)+douyinvod\.com(?::443)?',u.netloc) or
                (u.netloc == 'aweme.snssdk.com' and u.path.rstrip('/') == '/aweme/v1/playwm'))


def resolve(client, link):
    if SHORT.fullmatch(link):
        with client.stream('GET', link) as res:
            if res.status_code not in (301, 302, 303, 307, 308):
                raise Unavailable('短链接没有指向可识别的抖音视频。')
            link = res.headers.get('location', '').split('?')[0].split('#')[0]
    m = DIRECT.fullmatch(link)
    if not m:
        raise Unavailable('请粘贴抖音单条视频的分享链接。')
    return m[1]


def bounded(res, limit, deadline):
    res.raise_for_status()
    if int(res.headers.get('content-length') or 0) > limit:
        raise Unavailable('素材过大，请选择不超过 128 MB 的视频。')
    size = 0
    for chunk in res.iter_bytes(65536):
        size += len(chunk)
        if size > limit or time.monotonic() > deadline:
            raise Unavailable('读取超时或素材过大，请使用较短的视频。')
        yield chunk


def public_item(client, vid, deadline):
    # Read only the requested item on the public share page. Never execute page scripts.
    with client.stream('GET', f'https://www.iesdouyin.com/share/video/{vid}/') as res:
        html = b''.join(bounded(res, 2*1024*1024, deadline)).decode('utf-8')
    match = re.search(r'window\._ROUTER_DATA\s*=\s*', html)
    if match:
        data, _ = json.JSONDecoder().raw_decode(html, match.end())
        for page in data['loaderData'].values():
            if not isinstance(page, dict):
                continue
            for item in (page.get('videoInfoRes') or {}).get('item_list') or []:
                if str(item.get('aweme_id')) == vid and item.get('video'):
                    return item
    raise Unavailable('公开页面没有提供这条作品的可用视频。')


def collect_media(client, link, dest, deadline):
    for _ in range(4):
        if not media_url(link):
            break
        with client.stream('GET',link) as res:
            if res.is_redirect:
                link = url.urljoin(link, res.headers.get('location',''))
                continue
            if res.headers.get('content-type','').split(';')[0] not in ('video/mp4','application/octet-stream'):
                break
            with dest.open('wb') as out:
                for chunk in bounded(res, MAX_BYTES, deadline):
                    if out.tell()==0 and chunk[4:8]!=b'ftyp':
                        raise Unavailable('公开页面未返回可直接读取的 MP4。')
                    out.write(chunk)
            return
    raise Unavailable('这条作品没有支持的公开播放地址。')


def extract(video_path, folder):
    # Local MP4 only. No nested network inputs; no audio processing or output.
    base = ['-v','error','-protocol_whitelist','file','-f','mov']
    probe = subprocess.run(['ffprobe',*base,'-select_streams','v:0','-show_entries',
                            'format=duration:stream=width,height','-of','json',str(video_path)],
                           creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),check=True,capture_output=True,timeout=10)
    info = json.loads(probe.stdout)
    dim = info['streams'][0]
    duration = float(info['format']['duration'])
    if not 0.4 <= duration <= MAX_SECONDS or dim['width'] * dim['height'] > 4096*2160:
        raise Unavailable('请选择 0.4 秒到 3 分钟、分辨率不超过 4K 的短视频。')
    count = min(32, max(4,round(duration*2)))
    vf = (f'fps={count/duration:.9f}:round=near,'
          'scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1')
    subprocess.run(['ffmpeg','-nostdin',*base,'-threads','3','-i',str(video_path),
                    '-map','0:v:0','-an','-sn','-dn','-vf',vf,'-frames:v',str(count),
                    '-q:v','4','-threads','2',str(folder/'f%03d.jpg')],
                   creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),check=True,capture_output=True,timeout=55)
    frames = [{'at':round(duration*(i+0.5)/count,2),
               'src':'data:image/jpeg;base64,'+base64.b64encode(f.read_bytes()).decode('ascii')}
              for i,f in enumerate(sorted(folder.glob('f*.jpg')))]
    if len(frames)<2:
        raise Unavailable('可用截图太少，请换一段能看清玩法的视频。')
    return duration,frames


def read_share(link):
    if not shutil.which('ffprobe') or not shutil.which('ffmpeg'):
        raise Unavailable('请在电脑安装 FFmpeg 和 FFprobe。')
    deadline=time.monotonic()+55
    with httpx.Client(headers={'User-Agent':UA},timeout=14,follow_redirects=False) as client:
        vid=resolve(client,link)
        item=public_item(client,vid,deadline)
        video=item['video']
        if float(video.get('duration') or 0)>MAX_SECONDS*1000:
            raise Unavailable('视频超过 3 分钟，请换一条短视频链接。')
        with tempfile.TemporaryDirectory(prefix='bgh-video-') as temp:
            folder=Path(temp)
            path=folder/'source.mp4'
            collect_media(client,video['play_addr']['url_list'][0],path,deadline)
            duration,frames=extract(path,folder)
        return dict(id=vid, author=str((item.get('author') or {}).get('nickname') or '')[:60],
                    title=str(item.get('desc') or '')[:160],duration=duration,frames=frames)


@app.before_request
def local_only():
    if request.host not in (f'127.0.0.1:{PORT}', f'localhost:{PORT}'):
        abort(403)
    if request.method=='POST' and (request.headers.get('Origin')!=f'http://{request.host}' or not request.is_json):
        abort(403)


@app.after_request
def headers(r):
    r.headers.update({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'})
    return r


@app.get('/')
@app.get('/<name>')
def static_page(name='index.html'):
    if name=='preview-samples.js' and app.config.get('DEMO_SCRIPT'):
        return app.response_class(app.config['DEMO_SCRIPT'], mimetype='text/javascript')
    if name not in {'index.html','video-import.js','video-import.css','vision.txt','app.js','private-sync.js'}:
        abort(404)
    if name=='index.html' and app.config.get('DEMO_SCRIPT'):
        return (ROOT/name).read_text(encoding='utf-8').replace('<!-- local-example -->','<script src="preview-samples.js"></script>')
    return send_from_directory(ROOT,name)


@app.post('/api/douyin/frames')
def frames_api():
    data=request.get_json(silent=True)
    if not isinstance(data,dict) or not isinstance(data.get('url'),str):
        return jsonify(error='请提供视频链接。'),400
    if not BUSY.acquire(blocking=False):
        return jsonify(error='正在处理其他视频，请稍后再试。'),429
    try:
        return jsonify(read_share(data['url']))
    except Unavailable as err:
        return jsonify(error=str(err)),422
    except (httpx.HTTPError,KeyError,ValueError,IndexError,TypeError,AttributeError,OSError,subprocess.SubprocessError):
        return jsonify(error='暂时读不到这个公开视频，可能需要登录或作品不可用。'),422
    finally:
        BUSY.release()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=PORT)
    parser.add_argument('--sample',type=Path,help='Optional local example JSON, not a live AI response')
    parser.add_argument('--open',action='store_true',help='Open the local workbench in the default browser')
    args=parser.parse_args()
    PORT=args.port
    if args.sample:
        sample=json.dumps(json.loads(args.sample.read_text(encoding='utf-8-sig')),ensure_ascii=False).replace('<','\\u003c')
        app.config['DEMO_SCRIPT']=f'window.BGH_SAMPLE={sample};'
    from werkzeug.serving import make_server
    address=f'http://127.0.0.1:{PORT}/'
    if args.open:
        import webbrowser
        try:
            # Reopening the launcher should reuse the running preview, not start a second one.
            r=httpx.get(address,timeout=2,trust_env=False)
            if r.status_code==200 and 'id="btnAiImport"' in r.text and 'video-import.js' in r.text:
                webbrowser.open(address)
                raise SystemExit(0)
        except httpx.HTTPError:
            pass
    with make_server('127.0.0.1',PORT,app,threaded=True) as server:
        print(f'绿怡生日会工作台（本机预览） {address}   关闭此窗口即可停止。',flush=True)
        if args.open:
            webbrowser.open(address)
        server.serve_forever()
