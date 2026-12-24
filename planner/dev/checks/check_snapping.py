"""What a point catches on, with a finger and with a mouse, in the measure tool: a corner on its own from far, one among
others only from close by, an edge without being pulled to its corner, and a layer that is switched on while measuring."""
from common import browser, finish, open_page, server, shot, stand_in_tiles

errors = []
WS = 'window.planner.store.get().ws'
# one big area on its own, and to the east a block of plots of 1.5 x 8 m (invented)
LAYER = """async (rects) => window.planner.importLayerFiles([new File([JSON.stringify({ type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'EPSG:25832' } },
  features: rects.map(([x, y, w, h], i) => ({ type: 'Feature', properties: { NAME: String(i + 1) }, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] } })) })], 'Shapes.geojson', { type: 'application/json' })])"""
E0, N0 = 600000, 6615000


def caught(page):
    text = page.inner_text('#toolbar-text')
    return text.split('Caught: ')[1].split('.')[0] if 'Caught: ' in text else ''


with server() as url, browser() as b:
    for device in ('phone', 'desktop'):
        ctx, page = open_page(b, device, 'about:blank', errors)
        page.set_default_timeout(20000)
        stand_in_tiles(ctx)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && window.planner.store.get().ready")
        page.evaluate(LAYER, [[E0, N0, 60, 60]] + [[E0 + 200 + 1.5 * c, N0 + 10 * r, 1.5, 8] for c in range(12) for r in range(4)])
        page.wait_for_function(f"Object.keys({WS}.fields).length === 1")
        page.wait_for_timeout(800)
        page.evaluate("document.querySelectorAll('.sheet [aria-label=\"Close\"]').forEach(x => x.click()); document.querySelectorAll('.toast').forEach(t => t.remove())")
        touch = device == 'phone'
        box = page.evaluate("(() => { const r = document.querySelector('#map').getBoundingClientRect(); return [r.left, r.top]; })()")

        def look(e, n, res):
            page.evaluate(f"(() => {{ const v = window.planner.mapview.map.getView(); v.cancelAnimations(); v.setCenter([{e}, {n}]); v.setResolution({res}); window.planner.mapview.map.renderSync(); }})()")

        def tap(e, n, dx=0, dy=0):
            """Tap dx pixels right of and dy below a place."""
            p = page.evaluate(f"window.planner.mapview.pixelOf([{e}, {n}])")
            x, y = box[0] + p[0] + dx, box[1] + p[1] + dy
            page.touchscreen.tap(x, y) if touch else page.mouse.click(x, y)
            page.wait_for_timeout(400)

        points = lambda: page.evaluate("window.planner.mapview.shapePoints()")

        def first(e, n, dx, dy):
            """Start a measurement with this tap: what it caught, and where the point is."""
            tap(e, n, dx, dy)
            got = caught(page), points()[0]
            page.click('#tool-undo')
            return got

        page.evaluate("window.planner.tools.measure(false)")
        page.wait_for_selector('#toolbar:not([hidden])')
        far, at_edge = (26, 24) if touch else (15, 13)

        look(E0, N0, 0.2)
        what, p = first(E0, N0, -far, far)
        assert what == 'end or corner' and p == [E0, N0], (device, what, p)
        assert first(E0, N0, -far - 6, far + 6)[0] == '', 'further off it lets go'
        what, p = first(E0, N0, far * 1.4, -2)
        assert what == 'on the line' and abs(p[1] - N0) < 1e-6 and p[0] > E0 + 3, (device, what, p)
        # an area closes on its first corner from as far as that corner catches
        page.click('#tool-area')
        for e, n in ((E0, N0), (E0 + 25, N0 - 5), (E0 + 20, N0 + 20)):
            tap(e, n)
        assert len(points()) == 3
        shot(page, f'{device}-snap-area')
        tap(E0, N0, -far, far)
        page.wait_for_selector('#tool-copy')
        page.click('#tool-line')

        # the block of plots, 1.5 m = 60 pixels: the corners catch, the middle of a plot is free
        look(E0 + 206, N0 + 9, 0.025)
        what, p = first(E0 + 206, N0 + 8, 10, 8)
        assert what == 'end or corner' and p == [E0 + 206, N0 + 8], (device, what, p)
        assert first(E0 + 206.75, N0 + 6.2, 0, 0)[0] == '', 'the middle of a plot is free'
        tap(E0 + 206, N0 + 8, 6, 6)
        tap(E0 + 207.5, N0 + 8, 6, 6)
        assert '1.50 m' in page.inner_text('#toolbar-text'), page.inner_text('#toolbar-text')
        shot(page, f'{device}-snap-plots')
        page.click('#tool-undo'); page.click('#tool-undo')

        # a layer that is switched off catches nothing, and catches again when it comes back while the tool is on
        fid = page.evaluate(f"Object.keys({WS}.fields)[0]")
        look(E0 + 200, N0, 0.1)
        for on in (False, True):
            page.evaluate(f"window.planner.setWs(window.planner.M.toggleField({WS}, '{fid}', {str(on).lower()}))")
            page.wait_for_timeout(300)
            assert (first(E0 + 200, N0, -8, 8)[0] != '') == on, (device, on)
        ctx.close()
finish('SNAPPING', errors)
