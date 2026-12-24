"""Orthomosaics: shown from the user's own file at full resolution, pixel for pixel; small levels made once and kept;
found again on a later visit (remembered place, kept copy, or chosen again); the original is never changed."""
import hashlib
import io
import json
import os
import shutil
import tempfile

import numpy as np
import tifffile
from PIL import Image

from common import ROOT, browser, finish, open_page, server, shot, stand_in_tiles, named, in_language

FIX = os.path.join(ROOT, 'planner', 'tests', 'fixtures')
fx = lambda n: os.path.join(FIX, n)
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
errors = []
DEBUG = "window.planner.mapview.debug()"
IMAGES = "window.planner.store.get().images"
STORED = """(async () => { const out = {}; try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('planner-images');
  for await (const [id, dir] of d.entries()) { out[id] = []; for await (const k of dir.keys()) out[id].push(k); out[id].sort(); } } catch {} return out; })()"""
GEO = lambda res, e, n: [(33550, 'd', 3, (res, res, 0.0), False), (33922, 'd', 6, (0, 0, 0, e, n, 0), False),
                         (34735, 'H', 16, (1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 25832), False)]

tmp = tempfile.mkdtemp()
rng = np.random.default_rng(5)
# noise: any loss on the way to the screen changes it
noise = rng.integers(0, 255, (2200, 3000, 3), dtype='uint8')
detail = os.path.join(tmp, 'Detail 2026-07-01.tif')
tifffile.imwrite(detail, noise, rowsperstrip=48, photometric='rgb', compression='zlib', extratags=GEO(0.01, 600200.0, 6615400.0))
# a larger image, slow enough to cancel half way
slow = os.path.join(tmp, 'Large field.tif')
tifffile.imwrite(slow, rng.integers(0, 255, (9000, 9000, 3), dtype='uint8'), rowsperstrip=64, photometric='rgb', extratags=GEO(0.02, 600500.0, 6615500.0))
# as a program writes it with overviews: nothing has to be made
ramp = np.zeros((1500, 2000, 3), 'uint8')
ramp[..., 0] = np.arange(2000)[None, :] // 8
ramp[..., 1] = np.arange(1500)[:, None] // 6
ramp[..., 2] = 90
withov = os.path.join(tmp, 'With overviews.tif')
with tifffile.TiffWriter(withov) as tw:
    tw.write(ramp, tile=(256, 256), compression='zlib', photometric='rgb', extratags=GEO(0.05, 600300.0, 6615300.0))
    for step in (2, 4):
        tw.write(ramp[::step, ::step], tile=(256, 256), compression='zlib', photometric='rgb', subfiletype=1)
noov = os.path.join(tmp, 'Without overviews.tif')
tifffile.imwrite(noov, ramp, tile=(256, 256), compression='zlib', photometric='rgb', extratags=GEO(0.05, 600300.0, 6615300.0))
copy = os.path.join(tmp, 'Field A 2026-06-01.tif')
shutil.copy2(fx('tiles-deflate.tif'), copy)
dated = [os.path.join(tmp, n) for n in ('20260703 Lindmark M3M.tif', '20260520 Lindmark P4.tif', '20250612 Granholt P4.tif')]
for d in dated:
    shutil.copy2(withov, d)
before = {p: (sha(p), os.path.getsize(p), os.path.getmtime(p)) for p in (copy, slow, detail, withov)}


def pixel(page, e, n):
    """Colour drawn on the map at a ground position."""
    box = page.locator('#map').bounding_box()
    px = page.evaluate(f"window.planner.mapview.map.getPixelFromCoordinate([{e}, {n}])")
    # the map buttons float over the map; they are hidden for the picture, not for the user
    page.evaluate("document.querySelectorAll('.mapbtn, .measurebar, .undobar').forEach(b => { b.style.visibility = 'hidden'; })")
    im = Image.open(io.BytesIO(page.screenshot()))
    page.evaluate("document.querySelectorAll('.mapbtn, .measurebar, .undobar').forEach(b => { b.style.visibility = ''; })")
    return im.convert('RGB').getpixel((int(box['x'] + px[0]), int(box['y'] + px[1])))


def panel(page, device, tab='images'):
    """The side panel (a sheet on a phone), open at its Images tab unless another is asked for."""
    P = '#panel'
    if device == 'phone':
        if page.locator('.sheet .panelbody').count() == 0:
            page.click('#btn-layers')
            page.wait_for_selector('.sheet .panelbody')
        P = '.sheet .panelbody'
    t = page.locator(f'{P} #ptab-{tab}')
    if t.count() and t.get_attribute('aria-selected') != 'true':
        t.click()
        page.wait_for_selector(f'{P} #ptab-{tab}[aria-selected="true"]')
    return P


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(60)


def clear_toasts(page):
    page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")


def add(page, path, n_after):
    """Add a file through the plain file chooser and wait until it is on the map, with any small levels made in the background."""
    page.set_input_files('#file-images', path)
    page.wait_for_function(f"{DEBUG}.images.length === {n_after}", timeout=120000)
    assert page.locator('.sheet').count() == 0, 'adding a picture opens nothing that waits'
    page.wait_for_function(f"{IMAGES}.every(r => !r.pending)", timeout=120000)


def status(page, name):
    return page.evaluate(f"{IMAGES}.find(r => r.name.startsWith('{name}'))?.status")


def hide_all(page):
    page.evaluate(f"window.planner.store.set({{ images: {IMAGES}.map((r) => ({{ ...r, visible: false }})) }})")


with server() as url, browser() as b:
    for device in ('phone', 'desktop'):
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
        # for the check of "the browser asks before it reads the file again": a remembered file is locked until the user allows it
        ctx.add_init_script("""if (localStorage.getItem('check-lock')) { let open = false;
            FileSystemFileHandle.prototype.queryPermission = async () => (open ? 'granted' : 'prompt');
            FileSystemFileHandle.prototype.requestPermission = async () => { open = localStorage.getItem('check-lock') === 'yes'; return open ? 'granted' : 'denied'; }; }""")
        page.goto(url + 'planner/')
        page.wait_for_selector('#empty:not([hidden])')
        page.evaluate("window.planner.store.set({ ws: { ...window.planner.store.get().ws, background: 'none' } })")

        # files that cannot be shown say why, and nothing is listed
        page.set_input_files('#file-images', fx('sixteen-bit.tif'))
        page.wait_for_selector('.toast.bad')
        assert '16-bit image' in page.inner_text('.toast.bad')
        page.click('.toast.bad .iconbtn')
        page.set_input_files('#file-images', fx('strips-lzw.tif'))     # no position inside
        page.wait_for_selector('.toast.bad')
        assert 'does not say where on the ground' in page.inner_text('.toast.bad')
        page.click('.toast.bad .iconbtn')
        assert page.evaluate(f"{DEBUG}.images.length") == 0

        # a small file needs nothing made: it is on the map at once, read from the file
        page.set_input_files('#file-images', copy)
        page.wait_for_function(f"{DEBUG}.images.length === 1", timeout=60000)
        page.wait_for_selector('.toast >> text=at full resolution, read straight from your file')
        assert page.locator('.sheet').count() == 0
        assert page.evaluate(f"{DEBUG}.zone") == 25832
        stored = page.evaluate(STORED)
        assert list(stored.values()) == [['meta.json']], stored       # no copy of the picture is kept
        clear_toasts(page)
        page.wait_for_timeout(900)
        # the picture sits where its position says: red marker top-left, blue marker bottom-right, colour ramp between
        r, g, bl = pixel(page, 600002.5, 6615107.5)
        assert r > 200 and g < 60 and bl < 60, (r, g, bl)
        r, g, bl = pixel(page, 600072.5, 6615057.5)
        assert bl > 200 and r < 60 and g < 60, (r, g, bl)
        r, g, bl = pixel(page, 600037.5, 6615082.5)   # x 75, y 55 of 150 x 110
        assert abs(r - 127) < 4 and abs(g - 128) < 4, (r, g, bl)
        r, g, bl = pixel(page, 599995, 6615082.5)     # just outside the image: the map behind
        assert not (abs(r - g) > 40), 'something is drawn outside the image'
        assert page.evaluate(f"{DEBUG}.tiles.fromFile") >= 1 and page.evaluate(f"{DEBUG}.tiles.failed") == 0
        shot(page, f'{device}-image')
        clear_toasts(page)

        # JPEG- and LZW-packed files give the same picture at the same place
        for name in ('geo-jpeg.tif', 'geo-lzw.tif'):
            hide_all(page)
            add(page, fx(name), page.evaluate(f"{DEBUG}.images.length") + 1)
            clear_toasts(page)
            page.wait_for_timeout(900)
            r, g, bl = pixel(page, 600002.5, 6615107.5)
            assert r > 190 and g < 70 and bl < 70, (name, r, g, bl)
            r, g, bl = pixel(page, 600037.5, 6615082.5)
            assert abs(r - 127) < 16 and abs(g - 128) < 16, (name, r, g, bl)
        clear_toasts(page)

        # the same file again: shown at once, nothing made, still one entry for it
        n = page.evaluate(f"{DEBUG}.images.length")
        page.set_input_files('#file-images', copy)
        page.wait_for_selector('.toast >> text=is known: shown at once')
        assert page.locator('.sheet').count() == 0 and page.evaluate(f"{DEBUG}.images.length") == n
        assert len(page.evaluate(STORED)) == n
        clear_toasts(page)

        # full resolution: a file of noise without small levels of its own (not cloud optimized). It is on the map at once, read from
        # the file; the small levels are made once in the background, without a sheet that waits; the full-size level is not copied
        hide_all(page)
        page.set_input_files('#file-images', detail)
        page.wait_for_function(f"{DEBUG}.images.length === {n + 1}", timeout=60000)
        page.wait_for_selector('.toast >> text=small levels for zooming out are being made in the background')
        assert page.locator('.sheet').count() == 0, 'a sheet waits for the small levels'
        rec = page.evaluate(f"{IMAGES}.find(r => r.name.startsWith('Detail'))")
        assert rec['status'] == 'ready' and rec['width'] == 3000 and rec['height'] == 2200 and rec['packing'] == 'Deflate', rec
        page.wait_for_selector('.toast >> text=It now shows when zoomed out as well', timeout=120000)
        rec = page.evaluate(f"{IMAGES}.find(r => r.name.startsWith('Detail'))")
        assert not rec.get('pending'), rec
        kept = page.evaluate(STORED)[rec['id']]
        assert kept == ['L1.bin', 'L2.bin', 'L3.bin', 'meta.json'], kept
        assert rec['made'] == 3 and rec['inFile'] == 0 and 0 < rec['bytes'] < 0.2 * os.path.getsize(detail), rec
        # every pixel of a tile cut for the map is the pixel of the file
        got = page.evaluate(f"""(async () => {{ const t = window.planner.images.tiles.get('{rec['id']}');
            const bmp = await t.tile(0, 3, 2); const cv = new OffscreenCanvas(512, 512), c = cv.getContext('2d'); c.drawImage(bmp, 0, 0);
            return Array.from(c.getImageData(0, 0, 512, 512).data); }})()""")
        got = np.array(got, dtype='uint8').reshape(512, 512, 4)
        assert np.array_equal(got[..., :3], noise[1024:1536, 1536:2048]) and (got[..., 3] == 255).all(), 'a tile differs from the file'
        # ... and so is what the screen shows at one screen pixel per image pixel
        cx, cy = 1500, 1100
        clear_toasts(page)          # the notes of the background work lie over the middle of the map on a short screen
        page.evaluate(f"""(() => {{ const v = window.planner.mapview.map.getView(), s = window.planner.mapview.map.getSize();
            v.setResolution(0.01); v.setCenter([600200 + {cx} * 0.01 + (s[0] % 2) * 0.005, 6615400 - {cy} * 0.01 - (s[1] % 2) * 0.005]); }})()""")
        page.wait_for_timeout(1500)
        page.wait_for_function(f"{DEBUG}.tiles.asked === {DEBUG}.tiles.done", timeout=30000)
        page.wait_for_timeout(300)
        clear_toasts(page)
        box = page.locator('#map').bounding_box()
        im = np.asarray(Image.open(io.BytesIO(page.screenshot())).convert('RGB'))
        px0 = page.evaluate("window.planner.mapview.map.getPixelFromCoordinate([600200 + 1400 * 0.01, 6615400 - 1000 * 0.01])")
        sx, sy = int(round(box['x'] + px0[0])), int(round(box['y'] + px0[1]))
        w = int(min(150, box['x'] + box['width'] - sx - 2))
        assert np.array_equal(im[sy:sy + 150, sx:sx + w], noise[1000:1150, 1400:1400 + w]), 'the screen does not show the file pixel for pixel'
        shot(page, f'{device}-full-resolution')
        # between two levels the sharper one is drawn (from the file), not a stretched smaller one
        before_tiles = page.evaluate(f"{DEBUG}.tiles.fromFile")
        page.evaluate("window.planner.mapview.map.getView().setResolution(0.018)")
        page.wait_for_timeout(1500)
        assert page.evaluate(f"{DEBUG}.tiles.fromFile") > before_tiles
        assert page.evaluate(f"{DEBUG}.tiles.failed") == 0
        clear_toasts(page)

        # small levels made here show the same picture when looking from far away
        hide_all(page)
        add(page, noov, n + 2)
        clear_toasts(page)
        page.wait_for_timeout(1200)
        rec = page.evaluate(f"{IMAGES}.find(r => r.name.startsWith('Without overviews'))")
        assert rec['made'] == 2 and page.evaluate(f"window.planner.mapview.map.getView().getResolution()") > 0.1
        r, g, bl = pixel(page, 600300 + 1000 * 0.05, 6615300 - 750 * 0.05)
        assert abs(r - 125) < 5 and abs(g - 125) < 5 and abs(bl - 90) < 5, (r, g, bl)
        n += 1

        # a file that carries its own overviews: nothing is made at all
        hide_all(page)
        page.set_input_files('#file-images', withov)
        page.wait_for_function(f"{DEBUG}.images.length === {n + 2}", timeout=60000)
        assert page.locator('.sheet').count() == 0
        rec = page.evaluate(f"{IMAGES}.find(r => r.name.startsWith('With overviews'))")
        assert rec['made'] == 0 and rec['inFile'] == 2 and rec['bytes'] == 0 and page.evaluate(STORED)[rec['id']] == ['meta.json'], rec
        page.wait_for_timeout(1200)
        r, g, bl = pixel(page, 600300 + 1000 * 0.05, 6615300 - 750 * 0.05)     # the middle, drawn from an overview in the file
        assert abs(r - 125) < 4 and abs(g - 125) < 4 and abs(bl - 90) < 3, (r, g, bl)
        n += 2
        clear_toasts(page)

        # list: opacity, switch, details; the list is still there after closing and reopening the page
        P = panel(page, device)
        page.evaluate("window.planner.store.set({ imagesCompact: false })")      # names only is the default; details show the size
        row = f'{P} .pimg:has-text("Field A 2026-06-01.tif")'
        page.wait_for_selector(f'{row} .psub')
        assert '150 × 110' in page.inner_text(row)
        page.evaluate("""(() => { const e = [...document.querySelectorAll('[data-act="i-opacity"]')].at(-1); e.value = 40; e.dispatchEvent(new Event('input', { bubbles: true })); })()""")
        page.wait_for_function(f"{IMAGES}.some(i => i.opacity === 40)")
        # a picture that sits a little off: two taps move it, the list says so, and its menu puts it back
        fid = page.evaluate(f"{IMAGES}.find(i => i.name === 'Field A 2026-06-01.tif').id")
        page.evaluate(f"window.planner.mapview.fit(window.planner.mapview.imageExtent('{fid}'))")
        page.wait_for_timeout(500)
        ex0 = page.evaluate(f"window.planner.mapview.imageExtent('{fid}')")
        # a double click on the ortho on the map opens its properties; from there, where it is, with its name to copy
        close_sheets(page)
        res0 = page.evaluate("window.planner.mapview.map.getView().getResolution()")
        mb0 = page.locator('#map').bounding_box()
        page.mouse.dblclick(mb0['x'] + mb0['width'] * 0.5, mb0['y'] + mb0['height'] * 0.45)
        page.wait_for_selector('#img-where')
        assert page.evaluate("window.planner.mapview.map.getView().getResolution()") == res0, 'no zoom: the double click opened the ortho'
        page.click('#img-where')
        page.wait_for_selector('#where-box')
        said = page.inner_text('#where-box')
        assert '.tif' in said and 'cannot open Explorer' in said and page.locator('#where-copy-0').count() == 1, said
        shot(page, f'{device}-ortho-where')
        close_sheets(page)
        # a double click on its row in the list opens the same
        P = panel(page, device)
        row = f'{P} .pimg:has-text("Field A 2026-06-01.tif")'
        if device != 'phone':
            page.dblclick(f'{row} .psub')
            page.wait_for_selector('#img-where')
            close_sheets(page)
        P = panel(page, device)
        row = f'{P} .pimg:has-text("Field A 2026-06-01.tif")'
        page.click(f'{row} [data-act="i-menu"]')
        page.click('.choice[data-key="shift"]')
        page.wait_for_selector('#toolbar:not([hidden])')
        assert page.locator('.sheet').count() == 0 and 'spot you recognise' in page.inner_text('#toolbar-text')
        mb = page.locator('#map').bounding_box()
        page.mouse.click(mb['x'] + mb['width'] * 0.5, mb['y'] + mb['height'] * 0.5)
        page.wait_for_function("document.querySelector('#toolbar-text').textContent.includes('really is')")
        page.wait_for_timeout(350)
        page.mouse.click(mb['x'] + mb['width'] * 0.5 + 40, mb['y'] + mb['height'] * 0.5 - 30)
        page.wait_for_function(f"!!{IMAGES}.find(i => i.id === '{fid}').shift")
        page.wait_for_timeout(300)
        ex1 = page.evaluate(f"window.planner.mapview.imageExtent('{fid}')")
        sh = page.evaluate(f"{IMAGES}.find(i => i.id === '{fid}').shift")
        assert sh[0] > 0 and sh[1] > 0 and abs((ex1[0] - ex0[0]) - sh[0]) < 1e-6 and abs((ex1[3] - ex0[3]) - sh[1]) < 1e-6 and abs(sh[0] / sh[1] - 40 / 30) < 0.05, (sh, ex0, ex1)
        assert page.is_hidden('#toolbar') and 'Moved' in page.inner_text('.toast >> nth=-1')
        P = panel(page, device)
        assert page.locator(f'{row} .itag.moved').count() == 1
        shot(page, f'{device}-image-moved')
        clear_toasts(page)
        page.click(f'{row} [data-act="i-menu"]')
        page.click('.choice[data-key="unshift"]')
        page.wait_for_function(f"!('shift' in {IMAGES}.find(i => i.id === '{fid}'))")
        assert page.evaluate(f"window.planner.mapview.imageExtent('{fid}')") == ex0
        clear_toasts(page)
        close_sheets(page) if 'close_sheets' in globals() else None
        P = panel(page, device)
        page.click(f'{P} .pimg:has-text("Detail 2026-07-01.tif") [data-act="i-menu"]')
        page.click('.choice[data-key="details"]')
        d = page.inner_text('.sheet >> nth=-1')
        assert 'nothing is reduced' in d and 'Conversion to the map\tnone' in d and '1.00 cm' in d and '3 made here' in d and 'in strips' in d, d
        assert 'You choose the file again' in d, d
        page.wait_for_timeout(350)
        shot(page, f'{device}-details')
        close_sheets(page)
        page.wait_for_timeout(300)
        page.reload()
        page.wait_for_function("window.planner.store.get().ready")
        assert page.evaluate(f"{IMAGES}.length") == n
        assert page.evaluate(f"{IMAGES}.some(r => r.opacity === 40)")

        # a file given through the plain chooser cannot be found by the browser later: the entry stays and asks for the file.
        # The wrong file is refused; the right one is shown at once, nothing is made again
        assert status(page, 'Field A') == 'missing' and page.evaluate(f"{DEBUG}.images.length") == 0
        page.evaluate("window.showOpenFilePicker = undefined; delete window.showOpenFilePicker")
        P = panel(page, device)
        row = f'{P} .pimg:has-text("Field A 2026-06-01.tif")'
        assert 'Choose the file again' in page.inner_text(row)
        page.wait_for_timeout(350)
        shot(page, f'{device}-file-needed')
        with page.expect_file_chooser() as fc:
            page.click(f'{row} [data-act="i-file"]')
        fc.value.set_files(fx('wgs84-utm.tif'))
        page.wait_for_selector('.toast.bad >> text=not the file')
        page.click('.toast.bad .iconbtn')
        st = os.stat(copy)                                # synced to another computer: the date changed, the file did not
        os.utime(copy, (st.st_atime, st.st_mtime - 3 * 86400))
        with page.expect_file_chooser() as fc:
            page.click(f'{row} [data-act="i-file"]')
        fc.value.set_files(copy)
        page.wait_for_selector('.toast >> text=is known: shown at once')
        os.utime(copy, (st.st_atime, st.st_mtime))         # as it was: the user's files are not changed
        assert status(page, 'Field A') == 'ready' and page.locator('.sheet #prepare-status').count() == 0
        close_sheets(page)
        with page.expect_file_chooser() as fc:
            P = panel(page, device)
            page.click(f'{P} .pimg:has-text("Detail 2026-07-01.tif") [data-act="i-file"]')
        fc.value.set_files(detail)
        page.wait_for_function(f"{IMAGES}.find(r => r.name.startsWith('Detail')).status === 'ready'")
        assert page.locator('#prepare-status').count() == 0, 'the small levels were made again'
        close_sheets(page)
        clear_toasts(page)

        # keep an exact copy in the browser: after reopening the page the image is there by itself, pixel for pixel
        P = panel(page, device)
        page.click(f'{P} .pimg:has-text("Detail 2026-07-01.tif") [data-act="i-menu"]')
        page.click('.choice[data-key="keep"]')
        page.wait_for_selector('.toast >> text=a copy is kept in this browser', timeout=60000)
        did = page.evaluate(f"{IMAGES}.find(r => r.name.startsWith('Detail')).id")
        assert 'source.bin' in page.evaluate(STORED)[did]
        same = page.evaluate(f"""(async () => {{ const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('planner-images')).getDirectoryHandle('{did}');
            const f = await (await d.getFileHandle('source.bin')).getFile();
            return [f.size, [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('')]; }})()""")
        assert same == [os.path.getsize(detail), sha(detail)], 'the kept copy is not the file byte for byte'
        close_sheets(page)
        page.reload()
        page.wait_for_function("window.planner.store.get().ready")
        assert status(page, 'Detail') == 'ready' and status(page, 'Field A') == 'missing'
        P = panel(page, device)
        page.click(f'{P} .pimg:has-text("Detail 2026-07-01.tif") [data-act="i-menu"]')
        page.click('.choice[data-key="details"]')
        assert 'An exact copy is kept in this browser' in page.inner_text('.sheet >> nth=-1')
        close_sheets(page)
        # ... and deleting the copy leaves the entry, which asks for the file again
        P = panel(page, device)
        page.click(f'{P} .pimg:has-text("Detail 2026-07-01.tif") [data-act="i-menu"]')
        page.click('.choice[data-key="unkeep"]')
        assert 'original file is not touched' in page.inner_text('.sheet >> nth=-1')
        page.click('#confirm-yes')
        page.wait_for_function(f"{IMAGES}.find(r => r.name.startsWith('Detail')).status === 'missing'")
        assert 'source.bin' not in page.evaluate(STORED)[did]
        close_sheets(page)

        # where the browser can remember the place of a file, the image is back by itself on the next visit.
        # (The check uses a file in the browser's own storage as the remembered file: no question is asked for it.)
        page.evaluate("""(async () => { const bytes = await (await fetch('tests/fixtures/overviews.tif')).arrayBuffer();
            const root = await navigator.storage.getDirectory(), h = await root.getFileHandle('Remembered 2026-08-01.tif', { create: true });
            const w = await h.createWritable(); await w.write(bytes); await w.close();
            window.showOpenFilePicker = async () => [h]; })()""")
        P = panel(page, device)
        page.click(f'{P} [data-act="add-images"]')
        page.wait_for_function(f"{IMAGES}.some(r => r.name.startsWith('Remembered') && r.status === 'ready')", timeout=60000)
        toast = page.inner_text('.toast >> nth=-1')
        assert 'read straight from your file' in toast and 'choose the file again' not in toast, toast
        close_sheets(page)
        page.wait_for_timeout(300)
        page.reload()
        page.wait_for_function("window.planner.store.get().ready")
        assert status(page, 'Remembered') == 'ready' and page.evaluate(f"{DEBUG}.images.length") == 1
        P = panel(page, device)
        page.click(f'{P} .pimg:has-text("Remembered") [data-act="i-menu"]')
        page.click('.choice[data-key="details"]')
        d = page.inner_text('.sheet >> nth=-1')
        assert 'The browser remembers where the file is' in d and '2 in the file' in d and 'in tiles' in d, d
        close_sheets(page)
        # the browser asks before it reads a remembered file again: the entry says so; "Allow" shows it
        page.evaluate("localStorage.setItem('check-lock', 'no')")
        page.reload()
        page.wait_for_function("window.planner.store.get().ready")
        assert status(page, 'Remembered') == 'locked' and page.evaluate(f"{DEBUG}.images.length") == 0
        P = panel(page, device)
        row = f'{P} .pimg:has-text("Remembered")'
        assert 'The browser asks before it reads the file again' in page.inner_text(row)
        page.wait_for_timeout(350)
        shot(page, f'{device}-allow')
        page.click(f'{row} [data-act="i-allow"]')          # the user says no
        page.wait_for_selector('.toast.warn >> text=did not give leave')
        assert status(page, 'Remembered') == 'locked'
        page.evaluate("localStorage.setItem('check-lock', 'yes')")
        page.click(f'{row} [data-act="i-allow"]')
        page.wait_for_function(f"{IMAGES}.find(r => r.name.startsWith('Remembered')).status === 'ready'")
        assert page.evaluate(f"{DEBUG}.images.length") == 1
        page.evaluate("localStorage.removeItem('check-lock')")
        close_sheets(page)
        clear_toasts(page)
        # the remembered file was changed since: it is not shown as if it were the same
        page.evaluate("""(async () => { const h = await (await navigator.storage.getDirectory()).getFileHandle('Remembered 2026-08-01.tif');
            const w = await h.createWritable(); await w.write(new Uint8Array(1000)); await w.close(); })()""")
        page.reload()
        page.wait_for_function("window.planner.store.get().ready")
        assert status(page, 'Remembered') == 'missing'
        n += 1

        # an entry from an older version of this app (a reduced copy) is still shown, says so, and becomes full resolution with its file
        fid = page.evaluate(f"{IMAGES}.find(r => r.name.startsWith('Field A')).id")
        page.evaluate(f"""(async () => {{ const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('planner-images')).getDirectoryHandle('{fid}');
            const cv = new OffscreenCanvas(512, 512), c = cv.getContext('2d'); c.fillStyle = '#c81e1e'; c.fillRect(0, 0, 150, 110);
            const blob = await cv.convertToBlob({{ type: 'image/webp', quality: 0.9 }});
            let w = await (await dir.getFileHandle('L0.bin', {{ create: true }})).createWritable(); await w.write(blob); await w.close();
            w = await (await dir.getFileHandle('meta.json', {{ create: true }})).createWritable();
            await w.write(JSON.stringify({{ v: 1, width: 150, height: 110, tile: 512, bytes: blob.size, levels: [{{ w: 150, h: 110, cols: 1, rows: 1, index: [0, blob.size] }}] }})); await w.close(); }})()""")
        page.reload()
        page.wait_for_function("window.planner.store.get().ready")
        assert status(page, 'Field A') == 'ready'
        hide_all(page)
        page.evaluate(f"window.planner.store.set({{ images: {IMAGES}.map((r) => ({{ ...r, visible: r.id === '{fid}', opacity: 100 }})) }}); window.planner.mapview.fit(window.planner.mapview.imageExtent('{fid}'))")
        page.wait_for_timeout(1200)
        r, g, bl = pixel(page, 600037.5, 6615082.5)
        assert r > 170 and g < 70 and bl < 70, (r, g, bl)
        page.evaluate("window.showOpenFilePicker = undefined; delete window.showOpenFilePicker")
        P = panel(page, device)
        row = f'{P} .pimg:has-text("Field A 2026-06-01.tif")'
        assert 'older, reduced copy' in page.inner_text(row)
        with page.expect_file_chooser() as fc:
            page.click(f'{row} [data-act="i-file"]')
        fc.value.set_files(copy)
        page.wait_for_function(f"{IMAGES}.find(r => r.id === '{fid}').old === false")
        assert page.evaluate(STORED)[fid] == ['meta.json']
        close_sheets(page)
        page.wait_for_timeout(1200)
        r, g, bl = pixel(page, 600037.5, 6615082.5)
        assert abs(r - 127) < 4 and abs(g - 128) < 4, (r, g, bl)
        P = panel(page, device)
        assert 'older, reduced copy' not in page.inner_text(f'{P} .pimg:has-text("Field A 2026-06-01.tif")')
        close_sheets(page)
        clear_toasts(page)

        # a WGS 84 image on an ETRS89 map is drawn, with a warning about the possible offset
        shown = page.evaluate(f"{DEBUG}.images.length")
        add(page, fx('wgs84-utm.tif'), shown + 1)
        n += 1
        P = panel(page, device)
        assert 'WGS 84 image on an ETRS89 map' in page.inner_text(f'{P} .pimg:has-text("wgs84-utm.tif")')
        close_sheets(page)

        # an image with no coordinate system asks for it
        page.set_input_files('#file-images', fx('no-crs.tif'))
        page.wait_for_selector('.sheet .choice[data-key="25833"]')
        assert 'Coordinate system of no-crs.tif' in page.inner_text('.sheet h2')
        page.keyboard.press('Escape')
        page.wait_for_selector('.toast.warn >> text=was not added')
        assert page.evaluate(f"{IMAGES}.length") == n

        # an image in another UTM zone is turned onto the map and sits where it should
        z33 = os.path.join(tmp, 'Zone 33.tif')
        tifffile.imwrite(z33, np.full((400, 400, 3), (20, 60, 220), 'uint8'), tile=(256, 256), photometric='rgb',
                         extratags=[(33550, 'd', 3, (0.5, 0.5, 0.0), False), (33922, 'd', 6, (0, 0, 0, 255000.0, 6620000.0, 0), False),
                                    (34735, 'H', 16, (1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 25833), False)])
        hide_all(page)
        add(page, z33, shown + 1)
        n += 1
        page.wait_for_timeout(1500)
        clear_toasts(page)
        mid = page.evaluate("ol.proj.transform([255100, 6619900], 'EPSG:25833', 'EPSG:25832')")
        r, g, bl = pixel(page, mid[0], mid[1])
        assert bl > 200 and r < 50, (r, g, bl)
        assert page.evaluate(f"{DEBUG}.tiles.failed") == 0
        clear_toasts(page)

        # a large file that is not cloud optimized: on the map at once and read from the file when zoomed in; zoomed out, a hatched
        # outline stands in for it while the small levels are made in the background. The map keeps working meanwhile; Stop keeps it shown
        stored = len(page.evaluate(STORED))
        hide_all(page)
        page.set_input_files('#file-images', slow)
        page.wait_for_function(f"{IMAGES}.length === {n + 1}", timeout=60000)
        assert page.locator('.sheet').count() == 0
        sid = page.evaluate(f"{IMAGES}.find(r => r.width === 9000).id")
        assert page.evaluate(f"{IMAGES}.find(r => r.id === '{sid}').pending") > 0
        P = panel(page, device)
        srow = f'{P} .pimg[data-image="{sid}"]'
        page.wait_for_function(f"""document.querySelector('{srow} .ilevels')?.textContent.includes('%')""", timeout=60000)
        # the map answers at once while the work runs (it takes only a few seconds here, so this comes first)
        t0 = page.evaluate("performance.now()")
        page.evaluate("window.planner.mapview.map.getView().setResolution(window.planner.mapview.map.getView().getResolution() * 0.9)")
        page.wait_for_timeout(50)
        assert page.evaluate("performance.now()") - t0 < 1000, 'the page is held up while the small levels are made'
        assert page.evaluate(f"{IMAGES}.find(r => r.id === '{sid}').status") == 'ready'
        page.click(f'{srow} [data-act="i-levels-stop"]')
        page.wait_for_selector(f'{srow} [data-act="i-levels"]', timeout=60000)
        kept = page.evaluate(STORED)
        assert kept[sid] == ['meta.json'], kept
        assert page.evaluate(f"{IMAGES}.find(r => r.id === '{sid}').status") == 'ready', 'stopping takes the picture off the map'
        # zoomed far out, the file is not read for it (too many of its tiles): a hatched outline shows where it lies
        page.locator(srow).scroll_into_view_if_needed()
        clear_toasts(page)
        page.evaluate(f"""(() => {{ const m = window.planner.mapview; m.fit(m.imageExtent('{sid}')); m.map.getView().setResolution(m.map.getView().getResolution() * 2); }})()""")
        page.wait_for_timeout(800)
        assert page.evaluate(f"window.planner.mapview.debug().images.find(x => x.id === '{sid}').visible")
        shot(page, f'{device}-levels-background')
        close_sheets(page)
        P = panel(page, device)
        page.click(f'{P} .pimg[data-image="{sid}"] [data-act="i-menu"]')
        page.click('.choice[data-key="remove"]')
        page.click('#confirm-yes')
        page.wait_for_function(f"{IMAGES}.length === {n}")
        kept = page.evaluate(STORED)
        assert sum(1 for v in kept.values() if v) == stored, kept
        close_sheets(page)

        # remove: leaves the list, what was kept is deleted, the confirmation says the original is not touched
        P = panel(page, device)
        page.click(f'{P} .pimg:has-text("Detail 2026-07-01.tif") [data-act="i-menu"]')
        page.click('.choice[data-key="remove"]')
        text = page.inner_text('.sheet >> nth=-1')
        assert 'original file is not touched' in text and 'kept for it in this browser' in text, text
        page.click('#confirm-yes')
        page.wait_for_function(f"{IMAGES}.length === {n - 1}")
        assert did not in page.evaluate(STORED)
        close_sheets(page)
        page.evaluate(f"window.planner.store.set({{ images: {IMAGES}.map((r) => ({{ ...r, visible: true }})) }}); window.planner.mapview.fit(window.planner.mapview.allExtent())")
        page.wait_for_timeout(600)
        shot(page, f'{device}-images-list')

        # a backup to a folder copies the picture files as they are; restoring brings a removed picture back as it was shown
        if page.evaluate("typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype"):
            clear_toasts(page)
            page.evaluate("window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('bk-test', { create: true })")
            pick = page.evaluate(f"(async () => {{ for (const r of {IMAGES}) if (!r.made && await window.planner.images.fileOf(r.id)) return {{ id: r.id, name: r.name, size: r.size }}; return null; }})()")
            assert pick, 'an image that is read from its file'
            page.evaluate(f"window.planner.images.setOpacity('{pick['id']}', 40)")
            page.wait_for_function(f"{IMAGES}.find(r => r.id === '{pick['id']}').opacity === 40")
            n_img = page.evaluate(f"{IMAGES}.length")
            page.evaluate("window.planner.backup.open()")
            page.click('#bk-folder')
            page.wait_for_function("document.querySelector('#bk-status')?.textContent.startsWith('Done')", timeout=120000)
            copies = page.evaluate("(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('bk-test'); for await (const [n, hd] of d.entries()) { const out = {}; const im = await hd.getDirectoryHandle('images'); for await (const [m, fh] of im.entries()) if (fh.kind === 'file') out[m] = (await fh.getFile()).size; return out; } })()")
            assert copies.get(pick['name']) == pick['size'], (pick, copies)
            close_sheets(page)
            P = panel(page, device)
            page.click(f'{P} .pimg:has-text("{pick["name"]}") [data-act="i-menu"]')
            page.click('.choice[data-key="remove"]')
            page.click('#confirm-yes')
            page.wait_for_function(f"{IMAGES}.length === {n_img - 1}")
            close_sheets(page)
            page.evaluate("window.planner.backup.open()")
            page.evaluate("window.__sawProgress = false; new MutationObserver(() => { if (document.querySelector('#restore-progress')) window.__sawProgress = true; }).observe(document.body, { childList: true })")
            page.click('#bk-open-folder')
            if page.locator('#confirm-yes').count():
                page.click('#confirm-yes')
            page.wait_for_selector('.toast >> text=Restored', timeout=120000)
            assert page.evaluate("window.__sawProgress") and page.locator('#restore-progress').count() == 0, 'a progress card shows while restoring and goes after'
            where = page.evaluate(f"window.planner.images.whereText({IMAGES}.find(r => r.name === '{pick['name']}'))")
            assert where.endswith(f"/images/{pick['name']}"), where
            back = page.evaluate(f"{IMAGES}.filter(r => r.name === '{pick['name']}').map(r => [r.size, r.opacity, r.status])")
            assert back == [[pick['size'], 40, 'ready']], back
            assert page.evaluate(f"{IMAGES}.length") == n_img, 'pictures that were listed are not added twice'
            close_sheets(page)

            # a picture still syncing when the backup is opened is taken by itself once it has arrived whole
            INNER = "(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('bk-test'); for await (const [n, hd] of d.entries()) if (hd.kind === 'directory') return hd.getDirectoryHandle('images'); })()"
            page.evaluate(f"(async () => {{ const im = await {INNER}; const f = await (await im.getFileHandle('{pick['name']}')).getFile(); window.__held = new Blob([await f.arrayBuffer()]); await im.removeEntry('{pick['name']}'); const w = await (await im.getFileHandle('{pick['name']}', {{ create: true }})).createWritable(); await w.write(window.__held.slice(0, 1000)); await w.close(); }})()")
            P = panel(page, device)
            page.click(f'{P} .pimg:has-text("{pick["name"]}") [data-act="i-menu"]')
            page.click('.choice[data-key="remove"]')
            page.click('#confirm-yes')
            page.wait_for_function(f"{IMAGES}.filter(r => r.name === '{pick['name']}' && !r.preview).length === 0")
            close_sheets(page)
            clear_toasts(page)
            page.evaluate("window.planner.backup.open()")
            page.click('#bk-open-folder')
            if page.locator('#confirm-yes').count():
                page.click('#confirm-yes')
            page.wait_for_selector('.toast >> text=not in the folder yet', timeout=120000)
            page.evaluate(f"(async () => {{ const im = await {INNER}; const w = await (await im.getFileHandle('{pick['name']}')).createWritable(); await w.write(window.__held); await w.close(); }})()")
            page.evaluate("window.planner.backup.lookForPictures()")
            page.wait_for_selector('.toast >> text=arrived in the folder', timeout=60000)
            back = page.evaluate(f"{IMAGES}.filter(r => r.name === '{pick['name']}').map(r => [r.size, r.status, !!r.preview, r.opacity])")
            assert back == [[pick['size'], 'ready', False, 40]], back
            # after a reload a picture may wait for its file again: the folder it came from gives it back in one go
            page.evaluate(f"window.planner.store.set({{ images: {IMAGES}.map(r => r.name === '{pick['name']}' ? {{ ...r, status: 'missing', handle: null }} : r) }})")
            assert page.evaluate("window.planner.backup.reconnect(true)") >= 1
            assert page.evaluate(f"{IMAGES}.find(r => r.name === '{pick['name']}').status") == 'ready'
            close_sheets(page)

            # sharing to one folder copies the pictures once; sharing again leaves those that lie there as they are
            clear_toasts(page)
            page.evaluate("window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test', { create: true })")
            page.evaluate("window.planner.backup.open()")
            page.click('#bk-share')
            page.wait_for_function("document.querySelector('#bk-status')?.textContent.startsWith('Shared')", timeout=120000)
            first = page.evaluate("document.querySelector('#bk-status').textContent")
            assert 'pictures copied' in first and 'there already' not in first, first
            lying = page.evaluate("(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test'); const out = {}; const im = await d.getDirectoryHandle('images'); for await (const [m, fh] of im.entries()) if (fh.kind === 'file') out[m] = (await fh.getFile()).size; return out; })()")
            assert lying.get(pick['name']) == pick['size'], (pick, lying)
            page.click('#bk-share-again')
            page.wait_for_function("document.querySelector('#bk-status')?.textContent.includes('there already')", timeout=120000)
            again = page.evaluate("document.querySelector('#bk-status').textContent")
            assert 'pictures copied' not in again and 'picture copied' not in again, again
            close_sheets(page)

            # after sharing, each change is saved into the shared folder by itself a few seconds later
            SHARED_JSON = "(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test'); const f = await (await d.getFileHandle('planner-backup.json')).getFile(); return JSON.parse(await f.text()); })()"
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs(window.planner.M.addGroup(ws, 'Auto saved', 'g-auto')); })()")
            page.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to the shared folder')", timeout=60000)
            # saving shows as a word beside the label at the top, not over the map; a tap shows the whole message under it
            assert page.is_visible('#save-chip') and page.inner_text('#save-chip').startswith('Saved') and page.is_hidden('#shared-status')
            chip, pill = page.evaluate("[document.querySelector('#save-chip').getBoundingClientRect().top, document.querySelector('#where-pill').getBoundingClientRect().top]")
            assert abs(chip - pill) < 12, (chip, pill)
            page.click('#save-chip')
            assert page.is_visible('#shared-status')
            shot(page, f'{device}-shared-saved')
            page.click('#save-chip')
            assert page.is_hidden('#shared-status')
            held = page.evaluate(SHARED_JSON)
            assert 'Auto saved' in [g['name'] for g in held['workspace']['workspace']['groups']], [g['name'] for g in held['workspace']['workspace']['groups']]
            # a change the log does not name (a colour) is saved into the master too; showing and hiding is not
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs({ ...ws, groups: ws.groups.map((g) => g.id === 'g-auto' ? { ...g, style: { ...g.style, color: '#123456' } } : g) }, { style: true }); })()")
            page.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to the shared folder')", timeout=60000)
            assert [g for g in page.evaluate(SHARED_JSON)['workspace']['workspace']['groups'] if g['id'] == 'g-auto'][0]['style']['color'] == '#123456'
            assert page.evaluate("!localStorage.getItem('planner-unsaved')"), 'saved means not unsaved'
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs({ ...ws, groups: ws.groups.map((g) => g.id === 'g-auto' ? { ...g, visible: false } : g) }); })()")
            page.wait_for_timeout(5500)
            assert page.evaluate("document.querySelector('#shared-status').textContent") == '', 'hiding a season is not saved'
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs({ ...ws, groups: ws.groups.map((g) => g.id === 'g-auto' ? { ...g, visible: true } : g) }); })()")
            # each ortho says whether it lies in the sync folder; one that is not there goes in with "Add to the sync folder"
            page.evaluate("window.planner.backup.refreshFolder()")
            page.wait_for_function(f"{IMAGES}.find(r => r.name === {json.dumps(pick['name'])}) && window.planner.images.inFolder({IMAGES}.find(r => r.name === {json.dumps(pick['name'])})) === true")
            page.evaluate(f"(async () => {{ const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test')).getDirectoryHandle('images'); await d.removeEntry({json.dumps(pick['name'])}); await window.planner.backup.refreshFolder(); }})()")
            pid = page.evaluate(f"{IMAGES}.find(r => r.name === {json.dumps(pick['name'])}).id")
            assert page.evaluate(f"window.planner.images.inFolder({IMAGES}.find(r => r.id === '{pid}'))") is False
            P = panel(page, device)
            page.wait_for_selector(f'{P} .pimg:has-text({json.dumps(pick["name"])}) .itag.notinfolder')
            shot(page, f'{device}-not-in-folder')
            close_sheets(page)
            page.evaluate(f"window.planner.backup.addToFolder('{pid}')")
            page.wait_for_selector('.toast >> text=is in the sync folder', timeout=60000)
            lying = page.evaluate("(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test'); const out = {}; const im = await d.getDirectoryHandle('images'); for await (const [m, fh] of im.entries()) if (fh.kind === 'file') out[m] = (await fh.getFile()).size; return out; })()")
            assert lying.get(pick['name']) == pick['size'] and page.evaluate(f"window.planner.images.inFolder({IMAGES}.find(r => r.id === '{pid}'))") is True, lying
            page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
            # a picture that is not in the folder and whose file cannot be read now: the save says why, and its button gets the file
            # (the file chooser stands in: it gives a copy of the same .tif) and copies it in, after which the note is gone
            page.evaluate(f"""(async () => {{
              const root = await navigator.storage.getDirectory(), im = await (await root.getDirectoryHandle('shared-test')).getDirectoryHandle('images');
              const src = await (await im.getFileHandle({json.dumps(pick['name'])})).getFile();
              const keep = await (await root.getDirectoryHandle('picked', {{ create: true }})).getFileHandle({json.dumps(pick['name'])}, {{ create: true }});
              const w = await keep.createWritable(); await w.write(src); await w.close();
              await im.removeEntry({json.dumps(pick['name'])});
              window.showOpenFilePicker = async () => [keep];
              const P = window.planner.images;
              window.__fileOf = P.fileOf; P.fileOf = async (id) => (id === '{pid}' ? null : window.__fileOf(id));
              window.__pick = P.pick; P.pick = (...a) => {{ P.fileOf = window.__fileOf; window.__picked = a[0]; return window.__pick(...a); }};
            }})()""")
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs({ ...ws, groups: ws.groups.map((g) => g.id === 'g-auto' ? { ...g, name: 'Auto saved unread' } : g) }); })()")
            page.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to the shared folder')", timeout=60000)
            said = page.evaluate("document.querySelector('#shared-status').textContent")
            assert 'cannot read the file now' in said and pick['name'] in said and page.locator('#shared-status #shared-fetch-0').count() == 1, said
            assert 'not copied' in page.inner_text('#save-chip'), page.inner_text('#save-chip')
            page.click('#save-chip')
            shot(page, f'{device}-shared-unread')
            page.evaluate("document.querySelector('#shared-status span').textContent = ''")
            page.click('#shared-status #shared-fetch-0')
            page.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to the shared folder')", timeout=60000)
            assert page.evaluate("window.__picked") == pid, 'the button chose the file of that picture'
            said = page.evaluate("document.querySelector('#shared-status').textContent")
            assert pick['name'] not in said, said      # the others of this check are still not readable here
            lying = page.evaluate("(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test'); const out = {}; const im = await d.getDirectoryHandle('images'); for await (const [m, fh] of im.entries()) if (fh.kind === 'file') out[m] = (await fh.getFile()).size; return out; })()")
            assert lying.get(pick['name']) == pick['size'], lying
            page.evaluate("window.planner.images.pick = window.__pick")
            page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
            # a colleague saved something newer: nothing is overwritten until a choice is made
            page.evaluate(f"(async () => {{ const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test'); const j = await {SHARED_JSON}; j.saved = new Date(Date.now() + 3600e3).toISOString(); j.workspace.workspace.groups.push({{ ...j.workspace.workspace.groups[0], id: 'g-theirs', name: 'Theirs' }}); const w = await (await d.getFileHandle('planner-backup.json')).createWritable(); await w.write(JSON.stringify(j)); await w.close(); }})()")
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs({ ...ws, groups: ws.groups.map((g) => g.id === 'g-auto' ? { ...g, name: 'Auto saved 2' } : g) }); })()")
            page.wait_for_selector('#shared-status #shared-mine', timeout=60000)
            shot(page, f'{device}-shared-conflict')
            assert 'Theirs' in [g['name'] for g in page.evaluate(SHARED_JSON)['workspace']['workspace']['groups']]
            page.evaluate("document.querySelector('#shared-status span').textContent = ''")
            page.click('#shared-mine')
            page.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to the shared folder')", timeout=60000)
            names = [g['name'] for g in page.evaluate(SHARED_JSON)['workspace']['workspace']['groups']]
            assert 'Auto saved 2' in names and 'Theirs' not in names, names
            # theirs is not lost: a dated copy is in history/, and Earlier versions puts it back, here and in the folder
            hist = page.evaluate("(async () => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test')).getDirectoryHandle('history'); const out = []; for await (const [n] of d.entries()) out.push(n); return out.sort(); })()")
            assert any('_replaced' in n for n in hist) and len(hist) >= 2, hist
            page.evaluate("window.planner.backup.versionsSheet()")
            page.wait_for_selector('#versions-list tr[data-version]')
            shot(page, f'{device}-earlier-versions')
            page.click('#versions-list tr[data-name*="_replaced"] [data-act="put-back"]')
            page.click('#confirm-yes')
            page.wait_for_function("window.planner.store.get().ws.groups.some(g => g.name === 'Theirs')", timeout=60000)
            page.wait_for_function(f"{SHARED_JSON}.then(j => j.workspace.workspace.groups.some(g => g.name === 'Theirs'))", timeout=60000)
            close_sheets(page)
            page.wait_for_timeout(1600)       # the put-back has settled
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs({ ...ws, groups: ws.groups.filter((g) => g.id !== 'g-theirs') }); })()")
            page.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to the shared folder')", timeout=60000)
            # view mode: the master stays as it is, a change goes into a copy of one's own; the label at the top says which
            assert page.inner_text('#where-pill') == 'Editing master', page.inner_text('#where-pill')      # who shared it keeps the master
            page.evaluate("localStorage.setItem('planner-mode', 'view'); localStorage.setItem('planner-copyid', 'me'); window.planner.backup.paintWhere()")
            page.wait_for_function("document.querySelector('#where-pill').textContent === 'Master (view)'")
            # a colleague starts a copy of their own on purpose from the label at the top
            page.click('#where-pill')
            page.wait_for_selector('.choice[data-key="start"]')
            shot(page, f'{device}-start-copy')
            close_sheets(page)
            # viewing the master is read only: a change is refused, and nothing is written anywhere
            page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
            assert page.evaluate("window.planner.setWs(window.planner.M.addGroup(window.planner.store.get().ws, 'Mine', 'g-mine'))") is False
            page.wait_for_selector('.toast #ro-copy')
            shot(page, f'{device}-read-only')
            assert not page.evaluate("window.planner.store.get().ws.groups.some(g => g.name === 'Mine')")
            assert page.evaluate("(async () => { try { await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test')).getDirectoryHandle('users'); return true; } catch { return false; } })()") is False, 'no copy starts by itself'
            # showing and hiding still works while viewing
            assert page.evaluate("(() => { const ws = window.planner.store.get().ws; return window.planner.setWs({ ...ws, groups: ws.groups.map((g, i) => i === 0 ? { ...g, visible: !g.visible } : g) }); })()") is not False
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            # the name comes from the set-up at the start; asked here only when it was put off ("Later")
            page.evaluate("localStorage.removeItem('mgis2x.me')")
            page.click('.toast #ro-copy')
            page.wait_for_selector('#name-input', timeout=3000)
            page.fill('#name-input', 'me')
            page.click('#name-save')
            page.wait_for_function("document.querySelector('#where-pill').textContent === 'My copy'", timeout=60000)
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs(window.planner.M.addGroup(ws, 'Mine', 'g-mine')); })()")
            page.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to your own copy')", timeout=60000)
            assert 'Mine' not in [g['name'] for g in page.evaluate(SHARED_JSON)['workspace']['workspace']['groups']]
            mine = page.evaluate("(async () => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test')).getDirectoryHandle('users'); const f = await (await d.getFileHandle('me.json')).getFile(); return JSON.parse(await f.text()).workspace.workspace.groups.map(g => g.name); })()")
            assert 'Mine' in mine, mine
            # in one's own copy the master's seasons stay as they are; one's own can be changed
            master_gid = page.evaluate("window.planner.store.get().ws.groups.find(g => g.id !== 'g-mine').id")
            assert page.evaluate(f"(() => {{ const ws = window.planner.store.get().ws; return window.planner.setWs({{ ...ws, groups: ws.groups.map(g => g.id === '{master_gid}' ? {{ ...g, name: 'Renamed' }} : g) }}); }})()") is False
            page.wait_for_selector('.toast >> text=belongs to the master')
            assert page.evaluate("(() => { const ws = window.planner.store.get().ws; return window.planner.setWs({ ...ws, groups: ws.groups.map(g => g.id === 'g-mine' ? { ...g, name: 'Mine' } : g) }); })()") is not False
            shot(page, f'{device}-my-copy')
            assert page.evaluate("window.planner.backup.viewMaster()")
            page.wait_for_function("!window.planner.store.get().ws.groups.some(g => g.name === 'Mine') && document.querySelector('#where-pill').textContent === 'Master (view)'")
            assert page.evaluate("window.planner.backup.openMyCopy()")
            page.wait_for_function("window.planner.store.get().ws.groups.some(g => g.name === 'Mine') && document.querySelector('#where-pill').textContent === 'My copy'")
            page.evaluate("window.planner.backup.copiesSheet()")
            page.wait_for_selector('[data-copy="me"]')
            assert 'Start my own copy' in page.inner_text('#copies-how')
            # putting a copy into the master offers only what is new or changed there; the rest on asking
            page.click('[data-copy="me"]')
            page.wait_for_selector('#take-list')
            shown = page.locator('#take-list input[type=checkbox]').count()
            assert shown == 0 and page.locator('#take-none').count() == 1, shown
            page.click('#take-all')
            in_copy = page.evaluate("(async () => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test')).getDirectoryHandle('users'); const f = await (await d.getFileHandle('me.json')).getFile(); return Object.keys(JSON.parse(await f.text()).workspace.workspace.fields).length; })()")
            assert page.locator('#take-list input[data-state="same"]').count() == in_copy, in_copy
            shot(page, f'{device}-take-from-copy')
            close_sheets(page)
            # back to editing: the master is shown again, the copy stays
            # the first editor sets the editor password; from then on the master is edited only with it
            page.click('#where-pill')
            page.click('.choice[data-key="edit"]')
            page.click('#confirm-yes')
            page.wait_for_selector('#pw-again')
            page.fill('#pw-input', 'field2026')
            page.fill('#pw-again', 'field2027')
            page.click('#pw-ok')
            assert 'do not match' in page.inner_text('#pw-error')
            page.fill('#pw-again', 'field2026')
            shot(page, f'{device}-set-password')
            page.click('#pw-ok')
            page.wait_for_function("document.querySelector('#where-pill').textContent === 'Editing master' && !window.planner.store.get().ws.groups.some(g => g.name === 'Mine')", timeout=60000)
            close_sheets(page)
            lock = page.evaluate("(async () => JSON.parse(await (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test')).getFileHandle('editor.json')).getFile()).text()))()")
            assert lock['hash'] and 'field2026' not in json.dumps(lock), lock
            # another browser (no key): back to viewing, and a wrong password does not open the master
            page.evaluate("localStorage.removeItem('planner-editor-key'); window.planner.backup.paintWhere()")
            page.wait_for_function("document.querySelector('#where-pill').textContent === 'Master (view)'")
            page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
            page.click('#where-pill')
            page.click('.choice[data-key="edit"]')
            page.click('#confirm-yes')
            page.wait_for_selector('#pw-input')
            assert page.evaluate("!document.querySelector('#pw-again')")
            page.fill('#pw-input', 'wrong')
            page.click('#pw-ok')
            page.wait_for_selector('.toast >> text=not the editor password')
            assert page.inner_text('#where-pill') == 'Master (view)'
            page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
            page.click('#where-pill')
            page.click('.choice[data-key="edit"]')
            page.click('#confirm-yes')
            page.fill('#pw-input', 'field2026')
            page.click('#pw-ok')
            page.wait_for_function("document.querySelector('#where-pill').textContent === 'Editing master'", timeout=60000)
            close_sheets(page)
            page.evaluate("document.querySelector('#shared-status').textContent = ''")
            page.evaluate("(() => { const ws = window.planner.store.get().ws; window.planner.setWs({ ...ws, groups: ws.groups.filter((g) => g.id !== 'g-auto') }); })()")
            page.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to the shared folder')", timeout=60000)

        # one .zip holds the workspace, every picture file and the small levels made for it, for any browser
        clear_toasts(page)
        files_held = page.evaluate(f"(async () => {{ const out = []; for (const r of {IMAGES}) if (!r.made && await window.planner.images.fileOf(r.id)) out.push(r.name); return out; }})()")
        page.evaluate("window.planner.backup.open()")
        with page.expect_download(timeout=180000) as dl:
            page.click('#bk-zip')
        zp = os.path.join(tmp, f'backup-{device}.zip')
        dl.value.save_as(zp)
        page.wait_for_function("document.querySelector('#bk-status')?.textContent.startsWith('Saved')", timeout=60000)
        close_sheets(page)
        import zipfile
        with zipfile.ZipFile(zp) as z:
            in_zip = z.namelist()
            assert z.testzip() is None
            zjson = json.loads(z.read('planner-backup.json'))
        assert files_held and all(f'images/{n}' in in_zip for n in files_held), (files_held, in_zip)
        assert len(zjson['images']) == page.evaluate(f"{IMAGES}.length")
        prepared = [n for n in in_zip if n.startswith('images/prepared/') and n.endswith('/meta.json')]
        # opened through Open a workspace file in a browser without folders, the pictures come back whole
        ctx3, p3 = open_page(b, 'phone', 'about:blank', errors)
        stand_in_tiles(ctx3)
        p3.add_init_script("window.showDirectoryPicker = undefined")
        p3.goto(url + 'planner/')
        p3.wait_for_function("window.planner && window.planner.store.get().ready")
        p3.set_input_files('#file-workspace', zp)
        p3.wait_for_selector('#confirm-yes, .toast:has-text("Restored")', timeout=180000)
        if p3.locator('#confirm-yes').count():
            p3.click('#confirm-yes')
        p3.wait_for_selector('.toast >> text=Restored', timeout=180000)
        p3.wait_for_function(f"{IMAGES}.filter(r => r.status === 'ready' && !r.preview).length >= {len(files_held)}", timeout=180000)
        if prepared:
            p3.wait_for_function(f"(async () => {{ let n = 0; for (const r of {IMAGES}) if ((await window.planner.images.keptLevels(r.id)).length) n++; return n; }})()", timeout=60000)
        p3.evaluate("window.planner.backup.open()")
        assert p3.locator('#bk-nofolder').count() == 1 and p3.locator('#bk-folder').count() == 0
        shot(p3, f'{device}-zip-restored')
        # after a reload the pictures read from the .zip are gone; opening the .zip again brings them back, not twice
        n3 = p3.evaluate(f"{IMAGES}.length")
        p3.reload()
        p3.wait_for_function("window.planner && window.planner.store.get().ready")
        clear_toasts(p3)
        p3.set_input_files('#file-workspace', zp)
        p3.wait_for_selector('#confirm-yes, .toast:has-text("Restored")', timeout=180000)
        if p3.locator('#confirm-yes').count():
            p3.click('#confirm-yes')
        p3.wait_for_selector('.toast >> text=Restored', timeout=180000)
        assert 'open it again' in p3.inner_text('.toast:has-text("Restored")')
        p3.wait_for_function(f"{IMAGES}.filter(r => r.status === 'ready' && !r.preview).length >= {len(files_held)}", timeout=180000)
        assert p3.evaluate(f"{IMAGES}.length") == n3, (n3, p3.evaluate(f"{IMAGES}.map(r => [r.name, r.status, !!r.preview])"))
        # a workspace whose pictures are not cloud optimized and came without their small levels: they are shown from the file at once,
        # nothing is made by itself (no work that holds up the page), and making the levels is offered instead
        if prepared:
            bare_zip = os.path.join(tmp, f'backup-{device}-bare.zip')
            with zipfile.ZipFile(zp) as zi, zipfile.ZipFile(bare_zip, 'w') as zo:
                for item in zi.infolist():
                    if not item.filename.startswith('images/prepared/'):
                        zo.writestr(item, zi.read(item.filename))
                if 'images/Without overviews.tif' not in zi.namelist():     # the .tif itself, without the levels made for it
                    zo.write(noov, 'images/Without overviews.tif')
            ctx6, p6 = open_page(b, 'desktop', 'about:blank', errors)
            stand_in_tiles(ctx6)
            p6.add_init_script("window.showDirectoryPicker = undefined")
            p6.goto(url + 'planner/')
            p6.wait_for_function("window.planner && window.planner.store.get().ready")
            p6.set_input_files('#file-workspace', bare_zip)
            p6.wait_for_selector('#confirm-yes, .toast:has-text("Restored")', timeout=180000)
            if p6.locator('#confirm-yes').count():
                p6.click('#confirm-yes')
            p6.wait_for_selector('.toast >> text=Restored', timeout=180000)
            p6.wait_for_selector('.toast.warn >> text=not cloud optimized', timeout=60000)
            bare = p6.evaluate(f"{IMAGES}.filter(r => r.pending && r.status === 'ready').map(r => r.id)")
            assert len(bare) == len(prepared), (bare, prepared)
            assert p6.locator('.sheet').count() == 0
            p6.wait_for_timeout(1500)
            kept6 = p6.evaluate(STORED)
            assert all(kept6[i] == ['meta.json'] for i in bare), kept6         # nothing made by itself
            assert p6.locator('#panel .ilevels:has-text("Making")').count() == 0
            # Manage: every ortho with where it is, how it is shown, synced, optimized and light, and what to do about it
            p6.click('#i-manage')
            p6.wait_for_selector('#img-manager .mlist li')
            row6 = f'#img-manager li[data-image="{bare[0]}"]'
            t6 = p6.text_content(row6)
            assert 'Without overviews.tif' in t6 and 'No: shown only when zoomed in' in t6 and 'No: Make small levels makes it' in t6 and 'Full resolution, read from the .tif' in t6, t6
            assert 'No sync folder open in this browser' in t6 and 'inside backup-' in t6, t6
            assert len(p6.evaluate(f"{IMAGES}.filter(r => r.status === 'ready')")) == p6.locator('#img-manager .mlist li').count()
            p6.click('#m-q-light')
            assert p6.evaluate("localStorage.getItem('planner-quality')") == 'light' and p6.get_attribute('#m-q-light', 'aria-pressed') == 'true'
            p6.click('#m-q-full')
            shot(p6, f'{device}-manage-images')
            # made on asking, in the background; the list says how far it is and then that it is done
            p6.click(f'{row6} [data-m="m-levels"]')
            p6.wait_for_selector(f'{row6} [data-m="m-stop"]')
            p6.wait_for_selector('.toast >> text=It now shows when zoomed out as well', timeout=120000)
            p6.wait_for_function(f"document.querySelector('{row6}').textContent.includes('Small levels made here')")
            assert 'Yes: made here' in p6.text_content(row6) and p6.locator(f'{row6} [data-m="m-levels"]').count() == 0
            p6.click('.sheet .sheet-top button')
            assert not p6.evaluate(f"{IMAGES}.find(r => r.id === '{bare[0]}').pending")
            assert len(p6.evaluate(STORED)[bare[0]]) > 1
            shot(p6, f'{device}-restored-not-optimized')
            ctx6.close()
        # a backup folder (the .zip unpacked) opens with Restore from a folder too, in a browser that cannot write folders
        unpacked = os.path.join(tmp, f'unpacked-{device}', 'planner-backup_1')
        with zipfile.ZipFile(zp) as z:
            z.extractall(unpacked)
        ctx3.close()
        # (a plain context: the phone settings of open_page keep Playwright from handing a folder to the page)
        ctx4 = in_language(named(b.new_context()))
        p4 = ctx4.new_page()
        p4.on('pageerror', lambda e: errors.append(f'{device} folder: {e}'))
        stand_in_tiles(ctx4)
        p4.add_init_script("window.showDirectoryPicker = undefined")
        p4.goto(url + 'planner/')
        p4.wait_for_function("window.planner && window.planner.store.get().ready")
        p4.evaluate("window.planner.backup.open()")
        p4.wait_for_selector('#bk-open-folder')
        p4.set_input_files('#bk-folder-files', os.path.dirname(unpacked))
        p4.wait_for_selector('#confirm-yes, .toast:has-text("Restored")', timeout=180000)
        if p4.locator('#confirm-yes').count():
            p4.click('#confirm-yes')
        p4.wait_for_selector('.toast >> text=Restored', timeout=180000)
        assert 'the folder' in p4.inner_text('.toast:has-text("Restored")')
        p4.wait_for_function(f"{IMAGES}.filter(r => r.status === 'ready' && !r.preview).length >= {len(files_held)}", timeout=180000)
        assert p4.evaluate(f"{IMAGES}.length") == n3
        ctx4.close()
        # light on this computer: the pictures come from their prepared levels and the .tif files are not opened
        print('prepared in the zip:', len(prepared), flush=True)
        if prepared:
            ctx5 = in_language(named(b.new_context()))
            p5 = ctx5.new_page()
            p5.on('pageerror', lambda e: errors.append(f'{device} light: {e}'))
            stand_in_tiles(ctx5)
            p5.add_init_script("window.showDirectoryPicker = undefined; localStorage.setItem('planner-quality', 'light')")
            p5.goto(url + 'planner/')
            p5.wait_for_function("window.planner && window.planner.store.get().ready")
            p5.evaluate("window.planner.backup.open()")
            p5.wait_for_selector('#bk-q-light[aria-pressed="true"]')
            p5.set_input_files('#bk-folder-files', os.path.dirname(unpacked))
            p5.wait_for_selector('#confirm-yes, .toast:has-text("Restored")', timeout=180000)
            if p5.locator('#confirm-yes').count():
                p5.click('#confirm-yes')
            p5.wait_for_selector('.toast >> text=light (half resolution', timeout=120000)
            lights = p5.evaluate(f"{IMAGES}.filter(r => r.light && r.status === 'ready').map(r => r.name)")
            assert len(lights) == len(prepared), (lights, prepared)
            got = p5.evaluate(f"(async () => {{ const id = {IMAGES}.find(r => r.light).id, t = window.planner.images.tiles.get(id); const b = await t.tile(0, 0, 0); return [t.light, t.meta.levels.length, b ? b.size : 0]; }})()")
            assert got[0] and got[1] >= 1 and got[2] > 0, got
            P = panel(p5, 'desktop')
            p5.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
            while p5.locator('.sheet').count():
                p5.locator('.sheet [aria-label="Close"]').last.click()
            p5.evaluate(f"window.planner.mapview.fit(window.planner.mapview.imageExtent({IMAGES}.find(r => r.light).id), false)")
            p5.wait_for_timeout(1200)
            shot(p5, f'{device}-light-pictures')
            # it stays light after a reload, without the files
            p5.reload()
            p5.wait_for_function("window.planner && window.planner.store.get().ready")
            assert p5.evaluate(f"{IMAGES}.filter(r => r.light && r.status === 'ready').length") == len(prepared)
            # a light .zip holds the levels and no .tif
            p5.evaluate("window.planner.backup.open()")
            with p5.expect_download(timeout=120000) as dl:
                p5.click('#bk-zip-light')
            zl = os.path.join(tmp, f'light-{device}.zip')
            dl.value.save_as(zl)
            with zipfile.ZipFile(zl) as z:
                names = z.namelist()
            assert not any(n.lower().endswith(('.tif', '.tiff')) for n in names) and sum(n.endswith('/meta.json') for n in names) == len(prepared), names
            # the full .tif, synced with a new date, turns a light picture into the full one in place: same entry, same order
            close_sheets(p5)
            on_disk = set(os.listdir(os.path.join(unpacked, 'images')))
            was = p5.evaluate(f"(() => {{ const r = {IMAGES}.find(r => r.light && {json.dumps(sorted(on_disk))}.includes(r.name)) || {IMAGES}.find(r => r.light); return [r.id, r.name, r.order]; }})()")
            src = os.path.join(unpacked, 'images', was[1])
            if not os.path.exists(src):
                src = os.path.join(tmp, was[1])
            if os.path.exists(src):
                synced = os.path.join(tmp, f'synced-{device}', was[1])
                os.makedirs(os.path.dirname(synced), exist_ok=True)
                shutil.copyfile(src, synced)
                os.utime(synced, (1_760_000_000, 1_760_000_000))
                p5.set_input_files('#file-images', synced)
                p5.wait_for_function(f"(() => {{ const r = {IMAGES}.find(r => r.id === '{was[0]}'); return r && !r.light && r.status === 'ready'; }})()", timeout=120000)
                assert p5.evaluate(f"[{IMAGES}.filter(r => r.name === {json.dumps(was[1])}).length, {IMAGES}.find(r => r.id === '{was[0]}').order]") == [1, was[2]]
            else:
                print('no .tif next to the light backup to test with:', src, flush=True)
            ctx5.close()

        # names that start with a date: the list goes by season, with a switch for each season
        n0 = page.evaluate(f"{DEBUG}.images.length")
        for k, d in enumerate(dated):
            add(page, d, n0 + k + 1)
        clear_toasts(page)
        P = panel(page, device)
        page.wait_for_selector(f'{P} .igroup[data-igroup="2026"]')
        labels = page.locator(f'{P} .igroup .pname').all_inner_texts()
        assert labels == ['2026', '2025', 'No date in the name'], labels
        assert page.locator(f'{P} .draghandle').count() == 0
        assert '3 Jul 2026 · Lindmark · M3M' in page.inner_text(f'{P} .pimg:has-text("20260703 Lindmark M3M.tif")') or page.evaluate("window.planner.store.get().imagesCompact")
        vis_of = lambda year: page.evaluate(f"{IMAGES}.filter(r => r.name.startsWith('{year}')).map(r => r.visible !== false)")
        page.click(f'{P} [data-act="i-gtoggle"][data-id="2026"]')
        page.wait_for_function(f"{IMAGES}.filter(r => r.name.startsWith('2026')).every(r => r.visible === false)")
        assert vis_of('2025') == [True]
        page.click(f'{P} [data-act="i-gtoggle"][data-id="2026"]')
        page.wait_for_function(f"{IMAGES}.filter(r => r.name.startsWith('2026')).every(r => r.visible !== false)")
        page.wait_for_timeout(300)
        shot(page, f'{device}-images-seasons')
        page.click(f'{P} [data-act="i-gmenu"][data-id="2026"]')
        page.click('.choice[data-key="newest"]')
        page.wait_for_function(f"JSON.stringify({IMAGES}.filter(r => r.name.startsWith('2026')).map(r => [r.name.slice(0, 8), r.visible !== false]).sort()) === JSON.stringify([['20260520', false], ['20260703', true]])")
        P = panel(page, device)
        page.click(f'{P} [data-act="i-gexpand"][data-id="2026"]')
        page.wait_for_function("!document.querySelector('.pimg[data-image] .pname')?.textContent.startsWith('2026')")
        assert page.locator(f'{P} .pimg:has-text("20260703 Lindmark M3M.tif")').count() == 0
        page.click(f'{P} [data-act="i-by"][data-id="location"]')
        P = panel(page, device)
        page.wait_for_selector(f'{P} .igroup[data-igroup="lindmark"]')
        assert page.locator(f'{P} .igroup .pname').all_inner_texts() == ['Granholt', 'Lindmark', 'No location in the name']
        page.click(f'{P} [data-act="i-by"][data-id="list"]')
        P = panel(page, device)
        page.wait_for_selector(f'{P} .draghandle')
        assert page.locator(f'{P} .igroup').count() == 0
        # by area: pictures over the same ground together; the switch is in plain sight
        page.click(f'{P} [data-act="i-by"][data-id="area"]')
        P = panel(page, device)
        page.wait_for_selector(f'{P} .igroup')
        groups = page.evaluate("window.planner.images.groupsNow().map(g => [g.label, g.items.length])")
        assert sum(k for _, k in groups) == page.evaluate(f"{IMAGES}.length") and len(groups) >= 2, groups
        shot(page, f'{device}-images-by-area')
        page.click(f'{P} [data-act="i-by"][data-id="list"]')
        P = panel(page, device)
        page.wait_for_selector(f'{P} .draghandle')
        close_sheets(page)
        # the picture under the pointer: its date and place from the name
        top = page.evaluate(f"(() => {{ const r = {IMAGES}.find(r => r.status === 'ready' && r.visible !== false && r.name.startsWith('2026')); if (!r) return null; window.planner.mapview.fit(window.planner.mapview.imageExtent(r.id), false); return r.id; }})()")
        if top:
            page.wait_for_timeout(500)
            box = page.locator('#map').bounding_box()
            page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
            page.mouse.move(box['x'] + box['width'] / 2 + 3, box['y'] + box['height'] / 2 + 3)
            page.wait_for_selector('#ortho-here:not([hidden])')
            want = page.evaluate(f"(() => {{ const c = window.planner.mapview.map.getView().getCenter(); return window.planner.images.describe(window.planner.images.topAt(c), c).facts; }})()")
            assert want in page.inner_text('#ortho-here'), (want, page.inner_text('#ortho-here'))
            shot(page, f'{device}-ortho-here')

        # a backup in one file holds a light preview of each picture; a phone without the files shows those
        clear_toasts(page)
        page.evaluate("window.planner.backup.open()")
        with page.expect_download(timeout=120000) as dl:
            page.click('#bk-file')
        one = os.path.join(tmp, f'backup-{device}.json')
        dl.value.save_as(one)
        close_sheets(page)
        held = json.load(open(one))['images']
        with_preview = [e for e in held if str(e.get('preview', '')).startswith('data:image/')]
        assert len(with_preview) >= 3 and all(e['geo']['epsg'] and len(e['preview']) < 3_000_000 for e in with_preview), [(e['name'], len(e.get('preview', ''))) for e in held]
        ctx2, p2 = open_page(b, 'phone', 'about:blank', errors)
        stand_in_tiles(ctx2)
        p2.goto(url + 'planner/')
        p2.wait_for_function("window.planner && window.planner.store.get().ready")
        p2.evaluate("window.planner.backup.open()")
        p2.set_input_files('#bk-files', one)
        p2.wait_for_selector('.toast >> text=light preview', timeout=60000)
        got = p2.evaluate(f"{IMAGES}.map(r => [r.name, !!r.preview, r.status])")
        assert sorted(n for n, pv, st in got if pv and st == 'ready') == sorted(e['name'] for e in with_preview), got
        p2.wait_for_function(f"{DEBUG}.images.length === {len(with_preview)}")
        p2.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        p2.evaluate(f"(() => {{ const id = {IMAGES}.find(r => r.name.startsWith('20260703')).id; window.planner.store.set({{ images: {IMAGES}.map(r => ({{ ...r, visible: r.id === id }})) }}); window.planner.mapview.fit(window.planner.mapview.imageExtent(id), false); }})()")
        p2.wait_for_timeout(1200)
        shot(p2, f'{device}-preview-on-phone')
        r, g, bl = pixel(p2, 600350, 6615262.5)          # the middle of the ramp picture: about 125, 125, 90
        assert abs(r - 125) < 14 and abs(g - 125) < 14 and abs(bl - 90) < 14, (r, g, bl)
        # it is still there after a reload, and the full file takes its place
        p2.reload()
        p2.wait_for_function("window.planner && window.planner.store.get().ready")
        p2.wait_for_function(f"{IMAGES}.filter(r => r.preview && r.status === 'ready').length === {len(with_preview)}")
        P2 = panel(p2, 'phone')
        assert p2.locator(f'{P2} .pimg:has-text("20260703 Lindmark M3M.tif") .itag.preview').count() == 1
        close_sheets(p2)
        p2.set_input_files('#file-images', dated[0])
        p2.wait_for_function(f"{IMAGES}.filter(r => r.name === '20260703 Lindmark M3M.tif').length === 1 && !{IMAGES}.find(r => r.name === '20260703 Lindmark M3M.tif').preview", timeout=120000)
        ctx2.close()
        ctx.close()

# the user's files are exactly as they were
for p, was in before.items():
    assert (sha(p), os.path.getsize(p), os.path.getmtime(p)) == was, f'{p} changed'
finish('images', errors)
