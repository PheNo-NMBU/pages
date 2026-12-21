"""The planner opens with no connection after one visit, with seasons and images still there."""
import os
import re

from common import ROOT, browser, finish, open_page, sample_file, server, stand_in_tiles

errors = []
with server() as url, browser() as b:
    ctx, page = open_page(b, 'phone', 'about:blank', errors)
    stand_in_tiles(ctx)
    page.goto(url + 'planner/')
    page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=20000)
    cache = 'planner-' + re.search(r"const CACHE = `\$\{PREFIX\}(v\d+)`", open(os.path.join(ROOT, 'planner', 'sw.js')).read()).group(1)      # the cache of this version of sw.js
    listed = set(page.evaluate(f"caches.open('{cache}').then(c => c.keys()).then(ks => ks.map(k => new URL(k.url).pathname))"))
    here = os.path.join(ROOT, 'planner')
    on_disk = {'/planner/' + os.path.relpath(os.path.join(d, f), here).replace(os.sep, '/')
               for d, _, fs in os.walk(here) for f in fs
               if not any(p in d.replace(os.sep, '/') for p in ('/dev', '/tests'))
               and f.endswith(('.js', '.css', '.html', '.json', '.svg', '.png')) and f != 'sw.js'}
    missing = on_disk - listed
    assert not missing, f'not saved for offline use: {missing}'
    # every module the page really loaded, also those borrowed from ../mgis2x, is saved too
    loaded = set(page.evaluate("performance.getEntriesByType('resource').map(e => new URL(e.name)).filter(u => u.origin === location.origin).map(u => u.pathname)"))
    assert not (loaded - listed - {'/planner/sw.js'}), f'loaded but not saved: {loaded - listed}'

    page.set_input_files('#file-layers', sample_file())
    page.wait_for_function("window.planner.mapview.debug().vectors.length === 10")
    # an image whose place the browser remembers (here: a file in the browser's own storage stands in for it)
    page.evaluate("""(async () => { const bytes = await (await fetch('tests/fixtures/tiles-deflate.tif')).arrayBuffer();
        const h = await (await navigator.storage.getDirectory()).getFileHandle('Field.tif', { create: true });
        const w = await h.createWritable(); await w.write(bytes); await w.close();
        await window.planner.images.add([{ file: await h.getFile(), handle: h }]); })()""")
    page.wait_for_function("window.planner.mapview.debug().images.length === 1 && window.planner.mapview.debug().tiles.fromFile > 0", timeout=60000)
    page.wait_for_timeout(700)

    ctx.set_offline(True)
    page.reload()
    page.wait_for_function("window.planner && window.planner.store.get().ready")
    d = page.evaluate("window.planner.mapview.debug()")
    assert len(d['vectors']) == 10 and len(d['images']) == 1, d
    page.wait_for_function("window.planner.mapview.debug().tiles.fromFile > 0", timeout=20000)    # the image is drawn from its file with no connection
    for e in [e for e in errors if 'ERR_INTERNET_DISCONNECTED' in e or 'Failed to load resource' in e]:
        errors.remove(e)   # the worker and the background map try the network first; failing is expected here
    ctx.close()

finish('offline', errors)
