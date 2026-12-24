"""Shared set-up for the browser checks: a local server for this folder and three device sizes."""
import contextlib
import functools
import http.server
import os
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))  # the repo: the planner uses modules of ../mgis2x
SHOTS = os.environ.get('SHOTS', os.path.join(tempfile.gettempdir(), 'planner-shots'))
DEVICES = {
    'phone': dict(viewport={'width': 390, 'height': 800}, has_touch=True, is_mobile=True),
    'tablet': dict(viewport={'width': 1280, 'height': 720}, has_touch=True),
    'desktop': dict(viewport={'width': 1366, 'height': 800}),
}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@contextlib.contextmanager
def server():
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        yield f'http://127.0.0.1:{httpd.server_address[1]}/'
    finally:
        httpd.shutdown()


@contextlib.contextmanager
def browser():
    with sync_playwright() as p:
        exe = os.environ.get('CHROME') or next((c for c in ('/usr/bin/google-chrome',) if os.path.exists(c)), None)
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        try:
            yield b
        finally:
            b.close()


def in_language(ctx, lang='en'):
    """The app opens in this language. The checks read the English words, so that is what they ask for; a new browser starts in Norwegian."""
    ctx.add_init_script(f"try {{ if (!localStorage.getItem('mgis2x.lang')) localStorage.setItem('mgis2x.lang', JSON.stringify({lang!r})); }} catch {{}}")
    return ctx


def named(ctx, name='Tester'):
    """The user's name is set already in this context, so the start-up question (set-up sheet) does not cover the page."""
    ctx.add_init_script(f"try {{ if (!localStorage.getItem('mgis2x.me')) localStorage.setItem('mgis2x.me', JSON.stringify({name!r})); }} catch {{}}")
    return ctx


def open_page(b, device, url, errors, name='Tester', lang='en', **extra):
    """`name`: the user's name is set already, so the start-up question does not stand in the way (None: a new user).
    `lang`: the language it opens in (None: whatever a new browser gets)."""
    ctx = b.new_context(accept_downloads=True, **DEVICES[device], **extra)
    if name:
        named(ctx, name)
    if lang:
        in_language(ctx, lang)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(f'{device}: {e}'))
    page.on('console', lambda m: errors.append(f'{device} console: {m.text}') if m.type == 'error' else None)
    page.goto(url)
    return ctx, page


def shot(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))


def sample_file():
    """The invented sample project as a file on disk, beside the other invented shapes and pictures of the checks."""
    path = os.path.join(tempfile.mkdtemp(), 'Demo trials.mgis2x')
    code = "import('./mgis2x/sample.js').then(m => require('fs').writeFileSync(process.argv[1], m.sampleProject({ e: 600200, n: 6615300 })))"
    subprocess.run(['node', '-e', code, path], cwd=ROOT, check=True)
    return path


def finish(name, errors):
    print(f'{name} ERRS {errors}')
    assert not errors, errors


def stand_in_tiles(ctx, log=None):
    """Answer background-map tile requests with a plain grey tile, and note which hosts were asked."""
    import io
    from PIL import Image, ImageDraw
    def tile(route):
        if log is not None:
            log.append(route.request.url)
        im = Image.new('RGB', (256, 256), (205, 214, 204))
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 255, 255], outline=(170, 180, 170))
        buf = io.BytesIO()
        im.save(buf, 'PNG')
        route.fulfill(status=200, content_type='image/png', body=buf.getvalue(), headers={'Access-Control-Allow-Origin': '*'})
    import re
    ctx.route(re.compile(r'^https://(cache\.kartverket\.no|tile\.openstreetmap\.org)/'), tile)


def open_settings(page):
    """Settings: a button in the top bar; on a phone it is behind the ⋯ button with Help."""
    if page.is_visible('#btn-settings'):
        page.click('#btn-settings')
    else:
        page.click('#btn-more')
        page.click('.sheet .choice[data-key="settings"]')
