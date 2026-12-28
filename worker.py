"""One personal desktop worker. No listening socket, inbound access or hosted compute."""
from __future__ import annotations

import argparse
import base64
import getpass
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import uuid

import httpx

from server import DIRECT, SHORT, Unavailable, read_share

REPO = 'AHH20250507/bgh-sync-data'
BRANCH = 'main'
ROOT = 'workbench-v2'
AI_URL = 'https://ai666.live/v1/chat/completions'
MODEL = 'gpt-5.6-sol'
PROMPT = Path(__file__).with_name('vision.txt').read_text(encoding='utf-8-sig')
CREDENTIAL = 'BirthdayGamesHub:ai666.live:v2'
LEASE_MS = 10 * 60_000


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def clock():
    return int(time.time() * 1000)


def key_for_worker():
    if os.getenv('BGH_AI_KEY'):
        return os.environ['BGH_AI_KEY'].strip()
    if sys.platform == 'win32':
        import win32cred
        import pywintypes
        try:
            item = win32cred.CredRead(CREDENTIAL, win32cred.CRED_TYPE_GENERIC, 0)
            return item['CredentialBlob'].decode('utf-16-le')
        except pywintypes.error as exc:
            if exc.winerror != 1168:
                raise
    return ''


def setup():
    if sys.platform != 'win32' or not sys.stdin.isatty():
        raise Unavailable('请在本机 Windows 终端中设置，或使用 BGH_AI_KEY 环境变量。')
    import win32cred
    key = getpass.getpass('请输入新 AI 密钥（输入时不显示，留空取消）：').strip()
    if not key:
        return
    if not key.isascii() or not key.isprintable():
        raise Unavailable('密钥含无效字符。')
    win32cred.CredWrite(dict(Type=win32cred.CRED_TYPE_GENERIC, TargetName=CREDENTIAL,
                             UserName='BirthdayGamesHub', CredentialBlob=key.encode('utf-16-le'),
                             Persist=win32cred.CRED_PERSIST_LOCAL_MACHINE), 0)
    print('已保存在当前 Windows 用户的凭据管理器中，不会同步密钥。')


class Conflict(Exception):
    pass


def check_video(link):
    """Exercise the configured visual model without publishing any part of the test."""
    key=key_for_worker()
    if not key:
        raise Unavailable('请先运行密钥设置。')
    if not (SHORT.fullmatch(link) or DIRECT.fullmatch(link)):
        raise Unavailable('测试需要一个单条作品链接。')
    print('读取原片并调用当前 AI 服务（只分析画面）…',flush=True)
    frames=read_share(link)['frames']
    game,frame,caption=draft(analyze(frames,key),frames)
    print('本机测试草稿 · 未上传到游戏库')
    print('名称：',game['name'])
    for i,step in enumerate(game['steps'],1):
        print(f'{i}. {step}')
    print('选中一张截图：',frame['at'],'秒，',caption)
    print('建议及待核实：',game.get('suggestions','无'))


def github(path='', data=None, missing=False):
    # Auth stays with GitHub CLI; never pass secrets or job data on the command line.
    cmd = ['gh', 'api', '--hostname', 'github.com', 'repos/' + REPO + path]
    if data is not None:
        cmd += ['--method', 'PUT', '--input', '-']
    env = {k: v for k, v in os.environ.items() if k.upper() != 'BGH_AI_KEY'}
    p = subprocess.run(cmd, input=encode(data) if data is not None else b'', capture_output=True,
                       timeout=35, env=env, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if p.returncode:
        if missing and b'HTTP 404' in p.stderr:
            return None
        if b'HTTP 409' in p.stderr or b'HTTP 422' in p.stderr:
            raise Conflict()
        raise Unavailable('GitHub 访问失败，请检查网络、gh 登录及私有仓库读写权限。')
    return json.loads(p.stdout)


def verify_repo():
    repo = github()
    if repo.get('private') is not True or repo.get('full_name', '').lower() != REPO.lower():
        raise Unavailable('仓库不是指定的私有仓库，已停止。')


def put(name, binary, sha=None):
    if len(binary) > 900_000:
        raise Unavailable('任务列表过大，请清理已完成的草稿。')
    body = dict(message='Update birthday workbench ' + ('cover' if name.endswith('.jpg') else 'inbox'),
                content=base64.b64encode(binary).decode('ascii'), branch=BRANCH)
    if sha:
        body['sha'] = sha
    return github(f'/contents/{ROOT}/{name}', body)['content']['sha']


def inbox():
    file = github(f'/contents/{ROOT}/queue.json?ref={BRANCH}', missing=True)
    if file is None:
        return [], None
    jobs = json.loads(base64.b64decode(file['content']))
    if not isinstance(jobs, list) or len(jobs) > 20 or not all(isinstance(j, dict) for j in jobs):
        raise Unavailable('任务列表格式异常，未处理。')
    return jobs, file['sha']


def claim():
    jobs, sha = inbox()
    for job in jobs:
        if job.get('status') == 'processing' and clock() - int(job['started']) > LEASE_MS:
            # Never re-bill an ambiguous AI request automatically after a crash.
            job.update(status='failed', error='上次处理未完成，请确认后重试。')
            put('queue.json', encode(jobs), sha)
            return None
        if job.get('status') != 'pending':
            continue
        job.update(status='processing', started=clock(), lease=uuid.uuid4().hex)
        put('queue.json', encode(jobs), sha)
        return job


def complete(job, result):
    for _ in range(4):
        jobs, sha = inbox()
        for current in jobs:
            if (current.get('id') == job['id'] and current.get('lease') == job['lease'] and
                    current.get('status') == 'processing'):
                current.update(result)
                current.pop('lease', None)
                try:
                    put('queue.json', encode(jobs), sha)
                    return
                except Conflict:
                    break
        else:
            return  # User discarded or replaced the task.
    raise Conflict()


def analyze(frames, key):
    if len({f['src'] for f in frames}) < 3:
        raise Unavailable('有效画面不足，没有生成规则。')
    content = []
    for i, f in enumerate(frames, 1):
        content += [dict(type='text', text=f'画面 {i} · {f["at"]:.2f} 秒'),
                    dict(type='image_url', image_url={'url': f['src']})]
    messages = [dict(role='system', content=PROMPT), dict(role='user', content=content)]
    try:
        response = httpx.post(AI_URL, json=dict(model=MODEL, messages=messages),
                              headers={'Authorization': 'Bearer ' + key}, timeout=120, follow_redirects=False)
        if response.status_code != 200:
            raise Unavailable(f'AI 接口返回 {response.status_code}，请核对新密钥、额度和多图识别能力。')
        raw = response.json()['choices'][0]['message']['content'].strip()
        return json.loads(raw[raw.index('{'):raw.rindex('}')+1])
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError, AttributeError):
        raise Unavailable('AI 未返回可用结果，请检查接口后重试。') from None


def draft(out, frames):
    if not isinstance(out, dict) or out.get('unclear'):
        raise Unavailable('无法从画面确定玩法，没有生成规则。')
    steps, refs, cover = out.get('steps'), out.get('evidence'), out.get('cover')
    if not (isinstance(out.get('name'), str) and out['name'].strip() and isinstance(steps, list)
            and 2 <= len(steps) <= 12 and all(isinstance(s, str) and s.strip() for s in steps)
            and isinstance(refs, list) and len(refs) == len(steps)
            and all(isinstance(row, list) and row and all(type(i) is int and 1 <= i <= len(frames)
                    for i in row) for row in refs)):
        raise Unavailable('AI 没有给出每一步对应的原片画面，未生成草稿。')
    used = {i for row in refs for i in row}
    if (len({frames[i-1]['src'] for i in used}) < 3 or type(cover) is not int or cover not in used
            or not isinstance(out.get('caption'), str) or not out['caption'].strip()):
        raise Unavailable('AI 没有选出有依据的代表画面，未生成草稿。')
    fields = 'name desc cat min max dur venue pl noise move shy props steps variants pits suggestions groupSizes'
    game = {k: out[k] for k in fields.split() if k in out}
    if len(encode(game)) > 24_000 or b'data:image' in encode(game):
        raise Unavailable('生成内容异常，未保存。')
    return game, frames[cover-1], out['caption'].strip()[:32]


def process(job, key):
    link = job.get('link', '')
    if not (SHORT.fullmatch(link) or DIRECT.fullmatch(link)):
        raise Unavailable('不是受支持的单条抖音作品链接。')
    item = read_share(link)
    frames = item['frames']
    game, frame, caption = draft(analyze(frames, key), frames)
    asset = str(uuid.uuid4())
    jpeg = base64.b64decode(frame['src'].split(',', 1)[1], validate=True)
    if not jpeg.startswith(b'\xff\xd8') or len(jpeg) > 450_000:
        raise Unavailable('代表画面格式或大小异常，未保存。')
    verify_repo()
    put('covers/' + asset + '.jpg', jpeg)
    source = dict(id=item['id'], link=link, duration=item['duration'])
    return dict(status='ready', game=game, source=source, frame=dict(key=asset, at=frame['at'], caption=caption))


def run_once(key):
    if not key:
        raise Unavailable('尚未配置新的 AI 密钥，请先运行设置。')
    verify_repo()
    job = claim()
    if not job:
        return False
    try:
        result = process(job, key)
    except Unavailable as e:
        result = dict(status='failed', error=str(e))
    except Exception:
        result = dict(status='failed', error='暂时无法处理这条视频，请检查公开链接、网络和取图工具。')
    complete(job, result)
    print('草稿已就绪。' if result['status'] == 'ready' else result['error'], flush=True)
    return True


def main():
    args = argparse.ArgumentParser(description=__doc__)
    mode = args.add_mutually_exclusive_group()
    mode.add_argument('--setup', action='store_true')
    mode.add_argument('--once', action='store_true')
    mode.add_argument('--check', action='store_true')
    mode.add_argument('--test-video', metavar='DOUYIN_URL')
    opt = args.parse_args()
    if opt.setup:
        setup()
        return
    if opt.test_video:
        check_video(opt.test_video)
        return
    if opt.check:
        import shutil
        verify_repo()
        print('私有库可读取；取图工具：', '已就绪' if all(shutil.which(x) for x in ('ffmpeg','ffprobe')) else '未安装',
              '；电脑端 AI 密钥：', '已设置' if key_for_worker() else '未设置')
        return
    if opt.once:
        run_once(key_for_worker())
        return
    if not key_for_worker():
        raise Unavailable('请先运行密钥设置。')
    print('生日会视频助手已启动，每分钟检查一次。按 Ctrl+C 可停止。', flush=True)
    while True:
        try:
            done = run_once(key_for_worker())
        except Exception as exc:
            print(str(exc) if isinstance(exc, Unavailable) else '连接中断，稍后重试。', flush=True)
            done = False
        time.sleep(3 if done else 60)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
    except Unavailable as error:
        print(str(error))
        sys.exit(1)
    except Exception:
        print('未能完成操作。请检查本机依赖、网络、GitHub 登录或 AI 配置。')
        sys.exit(1)
