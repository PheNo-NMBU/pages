"""The list of images: sort by name, and change the order by dragging (finger and mouse), with the arrow keys, or from the menu.
The image at the top of the list is drawn over the others; the order is kept."""
import os
import shutil
import tempfile

from common import ROOT, browser, finish, open_page, server, shot, stand_in_tiles

FIX = os.path.join(ROOT, 'planner', 'tests', 'fixtures')
errors = []
IMAGES = "window.planner.store.get().images"
NAMES = ['Field 10 2026-06-01.tif', 'Field 2 2026-07-15.tif', 'Akershus.tif', 'Field 2 2026-06-01.tif']
tmp = tempfile.mkdtemp()
paths = []
for name in NAMES:
    paths.append(os.path.join(tmp, name))
    shutil.copy2(os.path.join(FIX, 'tiles-deflate.tif'), paths[-1])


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


def listed(page, P):
    return page.evaluate(f"[...document.querySelectorAll('{P} .pimg .pname')].map((e) => e.textContent)")


def check_order(page, P, want):
    try:
        page.wait_for_function(f"JSON.stringify({IMAGES}.map((r) => r.name)) === JSON.stringify({want!r})", timeout=5000)
    except Exception:
        raise AssertionError((want, page.evaluate(f"{IMAGES}.map((r) => r.name)")))
    page.wait_for_timeout(80)
    assert listed(page, P) == want, listed(page, P)
    # drawn in that order: the first of the list on top
    z = page.evaluate(f"(() => {{ const d = window.planner.mapview.debug().images; return {IMAGES}.map((r) => d.find((x) => x.id === r.id).z); }})()")
    assert z == sorted(z, reverse=True) and len(set(z)) == len(z), z


def centre(page, selector):
    b = page.locator(selector).bounding_box()
    return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2


def drag(page, device, cdp, start, end):
    """Press at start, move in steps to end, let go."""
    steps = 14
    pts = [(start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps) for i in range(steps + 1)]
    if device == 'phone':
        touch = lambda kind, p: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': p[0], 'y': p[1]}] if p else []})
        touch('touchStart', pts[0])
        for p in pts[1:]:
            touch('touchMove', p)
            page.wait_for_timeout(25)
        return lambda: touch('touchEnd', None)
    page.mouse.move(*pts[0])
    page.mouse.down()
    for p in pts[1:]:
        page.mouse.move(*p)
        page.wait_for_timeout(25)
    return lambda: page.mouse.up()


with server() as url, browser() as b:
    for device in ('phone', 'desktop'):
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
        cdp = ctx.new_cdp_session(page)
        page.goto(url + 'planner-next/')
        page.wait_for_selector('#empty:not([hidden])')
        page.evaluate("window.planner.store.set({ ws: { ...window.planner.store.get().ws, background: 'none' } })")

        # one image: nothing to put in order, so no handle and no Sort
        page.set_input_files('#file-images', paths[0])
        page.wait_for_function(f"{IMAGES}.length === 1")
        P = panel(page, device)
        assert page.locator(f'{P} .draghandle').count() == 0 and page.locator(f'{P} [data-act="i-sort"]').count() == 0
        page.set_input_files('#file-images', paths[1:])
        page.wait_for_function(f"{IMAGES}.length === 4 && {IMAGES}.every((r) => r.status === 'ready')", timeout=60000)
        page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")
        check_order(page, P, NAMES[::-1])         # the image added last is on top

        # sort by name: numbers and dates in the names are in order, not letter by letter
        page.click(f'{P} [data-act="i-sort"]')
        assert [t.strip().split('\n')[0] for t in page.locator('.sheet >> nth=-1').locator('.choice').all_inner_texts()] == ['Name, A to Z', 'Name, Z to A', 'Date in the name, newest on top', 'Added last, first', 'Added first, first']
        shot(page, f'{device}-sort')
        page.click('.choice[data-key="name"]')
        by_name = ['Akershus.tif', 'Field 2 2026-06-01.tif', 'Field 2 2026-07-15.tif', 'Field 10 2026-06-01.tif']
        check_order(page, P, by_name)
        assert 'sorted' in page.inner_text('#images-live')
        page.click(f'{P} [data-act="i-sort"]')
        page.click('.choice[data-key="name-desc"]')
        check_order(page, P, by_name[::-1])
        page.click(f'{P} [data-act="i-sort"]')
        page.click('.choice[data-key="old"]')
        check_order(page, P, NAMES)
        page.click(f'{P} [data-act="i-sort"]')
        page.click('.choice[data-key="name"]')
        check_order(page, P, by_name)

        # arrow keys on the handle move the image; the handle keeps the focus and the move is said aloud
        handle = lambda name: f'{P} .pimg:has-text("{name}") .draghandle'
        assert 'Move Akershus.tif' in page.get_attribute(handle('Akershus.tif'), 'aria-label')
        page.focus(handle('Akershus.tif'))
        page.keyboard.press('ArrowDown')
        check_order(page, P, [by_name[1], by_name[0], by_name[2], by_name[3]])
        page.wait_for_function("document.activeElement?.classList.contains('draghandle')")
        assert page.evaluate("document.activeElement.closest('.pimg').querySelector('.pname').textContent") == 'Akershus.tif'
        assert page.inner_text('#images-live') == 'Akershus.tif moved to place 2 of 4.'
        page.keyboard.press('End')
        check_order(page, P, [by_name[1], by_name[2], by_name[3], by_name[0]])
        page.keyboard.press('ArrowDown')              # already last: stays
        page.keyboard.press('ArrowUp')
        check_order(page, P, [by_name[1], by_name[2], by_name[0], by_name[3]])
        page.keyboard.press('Home')
        check_order(page, P, by_name)

        # drag the handle: the first image down past the third
        a, c = centre(page, handle(by_name[0])), centre(page, handle(by_name[2]))
        let_go = drag(page, device, cdp, a, (a[0], c[1] + 6))
        assert page.locator(f'{P} .pimg.dragging').count() == 1
        shot(page, f'{device}-dragging')
        let_go()
        check_order(page, P, [by_name[1], by_name[2], by_name[0], by_name[3]])
        assert page.locator(f'{P} .pimg.dragging').count() == 0 and page.locator(f'{P}.reordering').count() == 0
        # ... and the last one up to the top
        a, c = centre(page, handle(by_name[3])), centre(page, handle(by_name[1]))
        drag(page, device, cdp, a, (a[0], c[1] - 14))()
        check_order(page, P, [by_name[3], by_name[1], by_name[2], by_name[0]])
        # a short drag that does not pass a neighbour changes nothing; neither does a tap on the handle
        a = centre(page, handle(by_name[1]))
        drag(page, device, cdp, a, (a[0], a[1] + 12))()
        page.wait_for_timeout(120)
        check_order(page, P, [by_name[3], by_name[1], by_name[2], by_name[0]])
        if device == 'phone':
            assert page.locator('.sheet .panelbody').count() == 1, 'dragging a handle closed the sheet'

        # the menu does the same without dragging
        page.click(f'{P} .pimg:has-text("{by_name[0]}") [data-act="i-menu"]')
        keys = page.evaluate("[...document.querySelectorAll('.sheet:last-child .choice')].map((c) => c.dataset.key)")
        assert 'top' in keys and 'up' in keys and 'down' not in keys and 'bottom' not in keys, keys
        page.click('.choice[data-key="top"]')
        check_order(page, P, [by_name[0], by_name[3], by_name[1], by_name[2]])
        page.click(f'{P} .pimg:has-text("{by_name[0]}") [data-act="i-menu"]')
        page.click('.choice[data-key="down"]')
        check_order(page, P, [by_name[3], by_name[0], by_name[1], by_name[2]])
        page.click(f'{P} .pimg:has-text("{by_name[3]}") [data-act="i-menu"]')
        page.click('.choice[data-key="bottom"]')
        final = [by_name[0], by_name[1], by_name[2], by_name[3]]
        check_order(page, P, final)
        shot(page, f'{device}-order')

        # the order is kept
        page.wait_for_timeout(300)
        page.reload()
        page.wait_for_function("window.planner.store.get().ready")
        assert page.evaluate(f"{IMAGES}.map((r) => r.name)") == final
        # a picture that is not available here (only this browser had it) is cleared with one button
        page.evaluate(f"window.planner.store.set({{ images: {IMAGES}.map((r) => r.name === {final[0]!r} ? {{ ...r, status: 'missing' }} : r) }})")
        P = panel(page, device)
        page.wait_for_selector(f'{P} .pimg:has-text("{final[0]}") .itag.missing')
        stay = page.evaluate(f"{IMAGES}.filter((r) => r.status === 'ready').length")       # after a reload a file from the plain chooser is not found again
        page.click(f'{P} #i-clear-gone')
        page.click('#confirm-yes')
        page.wait_for_function(f"{IMAGES}.length === {stay}")
        assert page.locator(f'{P} #i-clear-gone').count() == 0
        ctx.close()
finish('image order', errors)
