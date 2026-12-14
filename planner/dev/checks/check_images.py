"""Orthomosaics: convert once, keep, reuse, remove; position and colours on the map; the original is never changed."""
import hashlib
import io
import os
import shutil
import tempfile

import numpy as np
import tifffile
from PIL import Image

from common import ROOT, browser, finish, open_page, server, shot, stand_in_tiles

FIX = os.path.join(ROOT, 'planner', 'tests', 'fixtures')
fx = lambda n: os.path.join(FIX, n)
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
errors = []
DEBUG = "window.planner.mapview.debug()"
STORED = """(async () => { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('planner-images'); const n = []; for await (const k of d.keys()) n.push(k); return n; } catch { return []; } })()"""

# a larger image, slow enough to cancel half way
tmp = tempfile.mkdtemp()
slow = os.path.join(tmp, 'Large field.tif')
rng = np.random.default_rng(5)
tifffile.imwrite(slow, rng.integers(0, 255, (7000, 7000, 3), dtype='uint8'), rowsperstrip=64, photometric='rgb',
                 extratags=[(33550, 'd', 3, (0.02, 0.02, 0.0), False), (33922, 'd', 6, (0, 0, 0, 600500.0, 6615500.0, 0), False),
                            (34735, 'H', 16, (1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 25832), False)])
copy = os.path.join(tmp, 'Field A 2026-06-01.tif')
shutil.copy2(fx('tiles-deflate.tif'), copy)
before = {p: (sha(p), os.path.getsize(p), os.path.getmtime(p)) for p in (copy, slow)}


def pixel(page, e, n):
    """Colour drawn on the map at a ground position."""
    box = page.locator('#map').bounding_box()
    px = page.evaluate(f"window.planner.mapview.map.getPixelFromCoordinate([{e}, {n}])")
    im = Image.open(io.BytesIO(page.screenshot()))
    return im.convert('RGB').getpixel((int(box['x'] + px[0]), int(box['y'] + px[1])))


def panel(page, device):
    if device != 'phone':
        return '#panel'
    if page.locator('.sheet .panelbody').count() == 0:
        page.click('#btn-layers')
        page.wait_for_selector('.sheet .panelbody')
    return '.sheet .panelbody'


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(60)


def convert(page, path, n_after):
    page.set_input_files('#file-images', path)
    page.wait_for_selector('#convert-go')
    assert 'only read, never changed' in page.inner_text('#convert-status')
    page.click('#convert-go')
    page.wait_for_function(f"{DEBUG}.images.length === {n_after}", timeout=120000)
    page.wait_for_selector('.sheet', state='detached')


with server() as url, browser() as b:
    for device in ('phone', 'desktop'):
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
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

        # convert: facts and space are shown first; then the image is on the map and in the list
        page.set_input_files('#file-images', copy)
        page.wait_for_selector('#convert-go')
        text = page.inner_text('.sheet')
        assert '150 × 110 pixels' in text and 'Deflate packed' in text and 'ETRS89 / UTM zone 32N' in text and 'will take about' in text, text
        shot(page, f'{device}-convert')
        page.click('#convert-go')
        page.wait_for_function(f"{DEBUG}.images.length === 1", timeout=60000)
        page.wait_for_selector('.sheet', state='detached')
        assert page.evaluate(f"{DEBUG}.zone") == 25832
        page.wait_for_timeout(900)
        # the picture sits where its position says: red marker top-left, blue marker bottom-right, colour ramp between
        r, g, bl = pixel(page, 600002.5, 6615107.5)
        assert r > 200 and g < 60 and bl < 60, (r, g, bl)
        r, g, bl = pixel(page, 600072.5, 6615057.5)
        assert bl > 200 and r < 60 and g < 60, (r, g, bl)
        r, g, bl = pixel(page, 600037.5, 6615082.5)   # x 75, y 55 of 150 x 110
        assert abs(r - 127) < 14 and abs(g - 128) < 14, (r, g, bl)
        r, g, bl = pixel(page, 599995, 6615082.5)     # just outside the image: the map behind
        assert not (abs(r - g) > 40), 'something is drawn outside the image'
        shot(page, f'{device}-image')

        # JPEG- and LZW-packed files give the same picture at the same place
        for name in ('geo-jpeg.tif', 'geo-lzw.tif'):
            page.evaluate(f"(async () => {{ for (const r of window.planner.store.get().images) r.visible = false; window.planner.store.set({{ images: [...window.planner.store.get().images] }}); }})()")
            convert(page, fx(name), page.evaluate(f"{DEBUG}.images.length") + 1)
            page.wait_for_timeout(900)
            r, g, bl = pixel(page, 600002.5, 6615107.5)
            assert r > 190 and g < 70 and bl < 70, (name, r, g, bl)
            r, g, bl = pixel(page, 600037.5, 6615082.5)
            assert abs(r - 127) < 16 and abs(g - 128) < 16, (name, r, g, bl)

        # the same file again: shown at once, nothing converted, still one entry for it
        n = page.evaluate(f"{DEBUG}.images.length")
        page.set_input_files('#file-images', copy)
        page.wait_for_selector('.toast >> text=already converted')
        assert page.locator('#convert-go').count() == 0 and page.evaluate(f"{DEBUG}.images.length") == n
        assert len(page.evaluate(STORED)) == n

        # list: opacity, switch, details; and everything is still there after closing and reopening the page
        P = panel(page, device)
        row = f'{P} .prow[data-image]:has-text("Field A 2026-06-01.tif")'
        assert '150 × 110' in page.inner_text(row)
        page.evaluate("""(() => { const e = [...document.querySelectorAll('[data-act="i-opacity"]')].at(-1); e.value = 40; e.dispatchEvent(new Event('input', { bubbles: true })); })()""")
        page.wait_for_function(f"{DEBUG}.images.some(i => Math.abs(i.opacity - 0.4) < 0.01)")
        page.click(f'{row} [data-act="i-menu"]')
        page.click('.choice[data-key="details"]')
        d = page.inner_text('.sheet >> nth=-1')
        assert 'Copy for the map' in d and 'Conversion to the map\tnone' in d and '50.00 cm' in d, d
        close_sheets(page)
        page.wait_for_timeout(300)
        page.reload()
        page.wait_for_function(f"{DEBUG}.images.length === {n}")
        assert page.evaluate("window.planner.store.get().images.find(r => r.name.startsWith('Field A')).opacity") == 40

        # a WGS 84 image on an ETRS89 map is drawn, with a warning about the possible offset
        convert(page, fx('wgs84-utm.tif'), n + 1)
        P = panel(page, device)
        assert 'WGS 84 image on an ETRS89 map' in page.inner_text(f'{P} .prow[data-image]:has-text("wgs84-utm.tif")')
        close_sheets(page)

        # an image with no coordinate system asks for it
        page.set_input_files('#file-images', fx('no-crs.tif'))
        page.wait_for_selector('.sheet .choice[data-key="25833"]')
        assert 'Coordinate system of no-crs.tif' in page.inner_text('.sheet h2')
        page.keyboard.press('Escape')
        page.wait_for_selector('.toast.warn >> text=was not added')
        assert page.evaluate(f"{DEBUG}.images.length") == n + 1

        # cancel half way: nothing is kept
        stored = len(page.evaluate(STORED))
        page.set_input_files('#file-images', slow)
        page.wait_for_selector('#convert-go')
        assert '7,000 × 7,000 pixels' in page.inner_text('.sheet')
        page.click('#convert-go')
        page.wait_for_function("document.querySelector('#convert-status').textContent.includes('%')", timeout=60000)
        page.click('#convert-cancel')
        page.wait_for_selector('.toast.warn >> text=cancelled', timeout=60000)
        assert len(page.evaluate(STORED)) == stored and page.evaluate(f"{DEBUG}.images.length") == n + 1

        # the converted copy is gone from the browser: the entry stays and asks for the file again
        page.evaluate("""(async () => { const id = window.planner.store.get().images.find(r => r.name.startsWith('Field A')).id;
            await (await (await navigator.storage.getDirectory()).getDirectoryHandle('planner-images')).removeEntry(id, { recursive: true }); })()""")
        page.reload()
        page.wait_for_function("window.planner.store.get().ready")
        P = panel(page, device)
        row = f'{P} .prow[data-image]:has-text("Field A 2026-06-01.tif")'
        assert 'File needed again' in page.inner_text(row)
        page.evaluate("document.querySelector('[data-act=\"i-file\"]').click()")
        page.set_input_files('#file-images', fx('wgs84-utm.tif'))
        page.wait_for_selector('.toast.bad >> text=not the file')
        page.click('.toast.bad .iconbtn')
        close_sheets(page)
        P = panel(page, device)
        page.evaluate("document.querySelector('[data-act=\"i-file\"]').click()")
        close_sheets(page)
        page.set_input_files('#file-images', copy)
        page.wait_for_selector('#convert-go')
        assert page.inner_text('#convert-go') == 'Convert again'
        page.click('#convert-go')
        page.wait_for_function("window.planner.store.get().images.find(r => r.name.startsWith('Field A')).status === 'ready'", timeout=60000)

        # remove: leaves the list, the copy is deleted, the confirmation says the original is not touched
        P = panel(page, device)
        stored = len(page.evaluate(STORED))
        page.click(f'{P} .prow[data-image]:has-text("wgs84-utm.tif") [data-act="i-menu"]')
        page.click('.choice[data-key="remove"]')
        assert 'original file is not touched' in page.inner_text('.sheet >> nth=-1')
        page.click('#confirm-yes')
        page.wait_for_function(f"window.planner.store.get().images.length === {n}")
        assert len(page.evaluate(STORED)) == stored - 1
        close_sheets(page)
        page.wait_for_timeout(300)
        shot(page, f'{device}-images-list')
        ctx.close()

# the user's files are exactly as they were
for p, was in before.items():
    assert (sha(p), os.path.getsize(p), os.path.getmtime(p)) == was, f'{p} changed'
finish('images', errors)
