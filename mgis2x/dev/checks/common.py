"""Shared set-up for the browser checks: a local server for this folder and three device sizes."""
import contextlib
import functools
import http.server
import os
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SHOTS = os.environ.get('SHOTS', os.path.join(tempfile.gettempdir(), 'mgis2x-shots'))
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


def open_page(b, device, url, errors, lang='en', **extra):
    ctx = b.new_context(accept_downloads=True, **DEVICES[device], **extra)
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
    """The invented sample project as a file on disk."""
    path = os.path.join(tempfile.mkdtemp(), 'Demo trials.mgis2x')
    code = "import('./sample.js').then(m => require('fs').writeFileSync(process.argv[1], m.sampleProject()))"
    subprocess.run(['node', '-e', code, path], cwd=ROOT, check=True)
    return path


def finish(name, errors):
    print(f'{name} ERRS {errors}')
    assert not errors, errors
