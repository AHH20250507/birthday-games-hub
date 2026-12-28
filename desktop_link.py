"""Opt-in desktop connector for the Pages workbench. No GitHub token leaves gh."""
from __future__ import annotations

import argparse
import base64
import binascii
import json
import logging
import re
import secrets
import threading
import time
import webbrowser
from pathlib import Path

import httpx
from flask import Flask, abort, jsonify, request
from werkzeug.serving import make_server

import worker

HOST = '127.0.0.1:8741'
ORIGIN = 'http://' + HOST
ROOT = '/contents/workbench-v2/'
FILE = re.compile(r'(?:library\.json|queue\.json|covers/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jpg)')
PAGE = Path(__file__).with_name('_desktop-link.html').read_text(encoding='utf-8')


def validate_payload(name, body):
    if not isinstance(body, dict) or body.get('branch') != 'main':
        raise ValueError()
    sha = body.get('sha')
    if sha is not None and not re.fullmatch(r'[0-9a-f]{40}', sha):
        raise ValueError()
    value = base64.b64decode(body['content'], validate=True)
    if not 0 < len(value) <= 900_000:
        raise ValueError()
    if name.endswith('.jpg'):
        if sha or len(value) > 450_000 or not value.startswith(b'\xff\xd8\xff') or not value.endswith(b'\xff\xd9'):
            raise ValueError()
    else:
        data = json.loads(value.decode('utf-8'))
        if b'data:image' in value or b'github_pat_' in value:
            raise ValueError()
        if name == 'queue.json':
            if not isinstance(data, list) or len(data) > 20:
                raise ValueError()
            for j in data:
                link = j['link']
                if not (worker.SHORT.fullmatch(link) or worker.DIRECT.fullmatch(link)):
                    raise ValueError()
                if j['status'] not in ('pending', 'processing', 'failed', 'ready'):
                    raise ValueError()
        elif (not isinstance(data, dict) or set(data) != set('stars logs user edits hidden aiGames cur ai _ts'.split())
              or not isinstance(data['user'], list) or not isinstance(data['ai'], dict)
              or set(data['ai']) - {'scriptPresets', 'scriptCustom'}):
            raise ValueError()
    return value, sha


def dispatch(packet, reviewed):
    # Only the three new data types are reachable. The client cannot pick a repo,
    # ref, commit message, remote API URL, shell command or local filename.
    path, method = packet['path'], packet['method']
    if method == 'REVIEW':
        if not (worker.SHORT.fullmatch(path) or worker.DIRECT.fullmatch(path)):
            raise ValueError()
        return reviewed.get(path.rstrip('/')), 200
    if method == 'GET' and path == '':
        worker.verify_repo()
        return {'private': True, 'full_name': worker.REPO}, 200
    if method not in ('GET', 'PUT') or not path.startswith(ROOT):
        raise ValueError()
    name = path[len(ROOT):]
    if method == 'GET':
        if not name.endswith('?ref=main'):
            raise ValueError()
        name = name.removesuffix('?ref=main')
    if not FILE.fullmatch(name):
        raise ValueError()
    if method == 'PUT':
        value, sha = validate_payload(name, packet['body'])
        worker.verify_repo()
        return {'content': {'sha': worker.put(name, value, sha)}}, 200
    worker.verify_repo()
    result = worker.github(ROOT + name + '?ref=main', missing=True)
    if result is None:
        return {}, 204
    return {k: result[k] for k in ('content', 'encoding', 'sha')}, 200


def make_app(reviewed=None):
    app = Flask(__name__, static_folder=None)
    app.config['MAX_CONTENT_LENGTH'] = 1_250_000
    key = secrets.token_urlsafe(32)
    slots = threading.BoundedSemaphore(4)
    app.config['LAST_USE'] = time.monotonic()

    @app.before_request
    def protect():
        if request.host != HOST or request.remote_addr != '127.0.0.1':
            abort(403)
        if request.path == '/' and request.method == 'GET':
            if request.headers.get('Sec-Fetch-Dest', 'document') != 'document':
                abort(403)
            return
        if (request.method != 'POST' or request.headers.get('Origin') != ORIGIN or not request.is_json
                or not secrets.compare_digest(request.headers.get('X-Workbench', '').encode(), key.encode())):
            abort(403)

    @app.after_request
    def security(response):
        response.headers.update({'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
                                 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff',
                                 'Cross-Origin-Resource-Policy': 'same-origin'})
        return response

    @app.get('/')
    def launch():
        nonce = secrets.token_urlsafe(20)
        response = app.response_class(PAGE.replace('__NONCE__', nonce).replace('__KEY__', key))
        response.headers['Content-Security-Policy'] = (f"default-src 'none'; script-src 'nonce-{nonce}'; "
            "style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        return response

    @app.post('/data')
    def data():
        if not slots.acquire(blocking=False):
            return jsonify({}), 429
        try:
            app.config['LAST_USE'] = time.monotonic()
            result, status = dispatch(request.get_json(), reviewed or {})
            return jsonify(result), status
        except worker.Conflict:
            return jsonify({}), 409
        except (KeyError, ValueError, AttributeError, TypeError, binascii.Error):
            return jsonify({}), 400
        except Exception:
            return jsonify({}), 503
        finally:
            slots.release()

    return app


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--open', action='store_true')
    parser.add_argument('--reviewed', type=Path, help='Optional, locally reviewed drafts for matching links only')
    args = parser.parse_args()
    reviewed = {}
    if args.reviewed and args.reviewed.is_file():
        for item in json.loads(args.reviewed.read_text(encoding='utf-8-sig')):
            v = item['video']
            if len(v['frames']) == 1 and v['frames'][0]['src'].startswith('data:image/jpeg;base64,'):
                reviewed[v['source']['link'].rstrip('/')] = item
    try:
        check = httpx.get(ORIGIN + '/', trust_env=False, timeout=2)
        if 'id="bgh-desktop-connect"' not in check.text:
            raise SystemExit('本机端口已占用，未连接。')
        if args.open:
            webbrowser.open(ORIGIN + '/')
        return
    except httpx.HTTPError:
        pass
    worker.verify_repo()
    app = make_app(reviewed)
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    with make_server('127.0.0.1', 8741, app, threaded=True) as server:
        server.timeout = 3
        print('生日会工作台 · 本机连接已就绪。访问 ' + ORIGIN + '/ ，按 Ctrl+C 结束。', flush=True)
        if args.open:
            webbrowser.open(ORIGIN + '/')
        while time.monotonic() - app.config['LAST_USE'] < 8 * 3600:
            server.handle_request()


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
    except worker.Unavailable as error:
        raise SystemExit(str(error))
