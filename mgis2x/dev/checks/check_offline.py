"""The app opens with no connection after one visit, and the one-file copy runs from disk."""
import os
import re
import subprocess

from common import ROOT, browser, finish, open_page, server

errors = []
subprocess.run(['node', 'dev/build-offline.mjs', '--check'], cwd=ROOT, check=True)

with server() as url, browser() as b:
    # saved by the service worker on the first visit
    ctx, page = open_page(b, 'phone', url, errors)
    page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=15000)
    cache = re.search(r"const CACHE = '([^']+)'", open(os.path.join(ROOT, 'sw.js')).read()).group(1)      # the cache of this version of sw.js
    listed = set(page.evaluate(f"caches.open('{cache}').then(c => c.keys()).then(ks => ks.map(k => new URL(k.url).pathname))"))
    on_disk = {'/' + os.path.relpath(os.path.join(d, f), ROOT).replace(os.sep, '/')
               for d, _, fs in os.walk(ROOT) for f in fs
               if '/dev' not in d.replace(os.sep, '/') and '/tests' not in d.replace(os.sep, '/')
               and f.endswith(('.js', '.css', '.html', '.json', '.svg', '.png')) and f not in ('sw.js', 'mgis2x-offline.html')}
    missing = on_disk - listed
    assert not missing, f'not saved for offline use: {missing}'
    ctx.set_offline(True)
    page.reload()
    page.click('#btn-sample')
    page.wait_for_selector('#project:not([hidden])')
    assert page.inner_text('#count') == '11 layers'
    offline_errors = [e for e in errors if 'ERR_INTERNET_DISCONNECTED' in e]
    for e in offline_errors:   # the worker tries the network first; that attempt failing is expected
        errors.remove(e)
    ctx.close()

    # the single file, opened from disk
    ctx, page = open_page(b, 'desktop', 'file://' + os.path.join(ROOT, 'mgis2x-offline.html'), errors)
    page.click('#btn-sample')
    page.wait_for_selector('#project:not([hidden])')
    page.click('[data-tab="fields"]')
    page.click('#list .lrow >> nth=0 >> .check')
    page.click('#sel-export')
    page.click('.sheet [data-key="outlines"]')
    with page.expect_download() as dl:
        page.click('#export-go')
    assert dl.value.suggested_filename.endswith('.kml')
    assert open(dl.value.path(), encoding='utf-8').read().count('<Placemark>') == 1
    page.click('#export-done')
    page.click('#btn-settings')
    assert 'offline copy' in page.inner_text('.sheet')
    ctx.close()

finish('offline', errors)
