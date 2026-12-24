"""Trial builder: design, place, position, undo, history, final, bin, reload."""
import base64
import json
import os
import math
import sys
import zipfile

DEBUG = "window.planner.mapview.debug()"
from common import DEVICES, SHOTS, browser, finish, open_page, server, shot, stand_in_tiles

errors = []
TRACE = '-v' in sys.argv


def field_ids(page):
    return page.evaluate("Object.values(planner.store.get().ws.fields).filter(f => f.trial).map(f => f.id)")


def record(page, fid):
    return page.evaluate("id => planner.store.get().ws.fields[id].trial.record", fid)


with server() as base, browser() as b:
    for device in (os.environ.get('ONLY') or ' '.join(DEVICES)).split():
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
        page.goto(base + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")
        page.set_default_timeout(8000)
        wide = DEVICES[device]['viewport']['width'] >= 1000

        print('the builder opens from Add, with the default design drawn', flush=True) if TRACE else None
        # the builder opens from Add, with the default design drawn
        page.click('#btn-add2')
        page.click('#add-trial')
        page.wait_for_selector('#tb-preview svg')
        assert page.locator('#tb-preview polygon').count() == 50, 'default design: 50 plots'
        assert '50 plots' in page.inner_text('#tb-summary')
        page.wait_for_timeout(400)
        shot(page, f'trial-builder-{device}')
        # the drawing fills its box, and zooms
        boxh = page.evaluate("document.querySelector('#tb-preview').getBoundingClientRect().height")
        svgh = page.evaluate("document.querySelector('#tb-preview svg').getBoundingClientRect().height")
        assert abs(boxh - svgh) < 4 and (not wide or boxh > DEVICES[device]['viewport']['height'] * 0.45), (boxh, svgh)
        assert page.is_disabled('#tb-zoom-fit')
        page.click('#tb-zoom-in')
        assert page.get_attribute('#tb-preview', 'data-zoom') == '1.50'
        page.click('#tb-zoom-fit')
        assert page.get_attribute('#tb-preview', 'data-zoom') == '1.00'

        print('pick a starter design', flush=True) if TRACE else None
        # pick a starter design
        if wide:
            page.click('[data-design="Plots with maintenance lines"]')
        else:
            page.click('#tb-pick')
            page.click('.choice:has-text("Plots with maintenance lines")')
        page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 72")
        assert page.locator('#tb-preview .tp-maint').count() > 0
        assert 'Maintenance lines' in page.inner_text('#tb-legend')

        # ground control points: shown in the drawing where they will lie, and they follow the design
        assert page.locator('#tb-preview .tp-gcp').count() == 0
        page.click('#tb-gcp')
        page.wait_for_function("document.querySelectorAll('#tb-preview .tp-gcp').length === 4")
        assert page.locator('#tb-legend .tp-gcp').count() == 1 and '4 GCP' in page.inner_text('#tb-summary')
        page.fill('#tb-gcpSpacing', '15')
        page.wait_for_function("document.querySelectorAll('#tb-preview .tp-gcp').length > 4")
        page.locator('#tb-preview').scroll_into_view_if_needed()
        shot(page, f'trial-builder-gcps-{device}')
        page.evaluate("""() => { const d = document.querySelector('#tb-drawing'), r = document.querySelector('#tb-preview .tp-gcpring').getBoundingClientRect();
            for (let i = 0; i < 6; i++) d.dispatchEvent(new WheelEvent('wheel', { deltaY: -350, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true, cancelable: true })); }""")
        shot(page, f'trial-builder-gcp-close-{device}')
        ring = page.evaluate("document.querySelector('#tb-preview .tp-gcpring').getBoundingClientRect().width")
        assert 9 < ring < 16, ring      # the ring keeps its size on screen; the square grows with the drawing
        page.click('#tb-zoom-fit')
        page.click('#tb-gcp')
        page.wait_for_function("document.querySelectorAll('#tb-preview .tp-gcp').length === 0")

        # a large, long trial: drawn turned where that is larger, with numbers along the edges; the legend and the button change the drawing only
        kept = {k: page.input_value(f'#tb-{k}') for k in ('rows', 'cols', 'width', 'length', 'way', 'base')}
        for k, v in dict(rows='8', cols='97', width='1.65', length='5', way='2.2', base='0').items():
            page.fill(f'#tb-{k}', v)
        page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 776")
        size = page.evaluate("(() => { const r = document.querySelector('#tb-preview').getBoundingClientRect(); return [r.width, r.height]; })()")
        turned = page.get_attribute('#tb-preview', 'data-turned')
        assert turned == ('true' if size[1] > size[0] else 'false'), (size, turned)
        page.locator('#tb-preview').scroll_into_view_if_needed()
        shot(page, f'trial-builder-large-{device}')
        page.click('#tb-turn')
        page.wait_for_function("t => document.querySelector('#tb-preview').dataset.turned !== t", arg=turned)
        page.fill('#tb-cols', '96')
        page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 768")
        assert page.get_attribute('#tb-preview', 'data-turned') != turned, 'the button is not overruled'
        shot(page, f'trial-builder-large-other-way-{device}')
        page.click('#tb-turn')
        before = page.inner_text('#tb-summary')
        for key, cls in (('guides', 'tp-guide'), ('maint', 'tp-maint')):
            assert page.locator(f'#tb-preview .{cls}').count() > 0
            page.click(f'[data-shows="{key}"]')
            assert page.locator(f'#tb-preview .{cls}').count() == 0 and page.get_attribute(f'[data-shows="{key}"]', 'aria-pressed') == 'false'
            page.click(f'[data-shows="{key}"]')
            assert page.locator(f'#tb-preview .{cls}').count() > 0
        assert page.inner_text('#tb-summary') == before
        for k, v in kept.items():
            page.fill(f'#tb-{k}', v)

        print('a wrong value is explained beside its field and nothing can be placed', flush=True) if TRACE else None
        # a wrong value is explained beside its field and nothing can be placed
        page.fill('#tb-cols', 'many')
        assert page.is_visible('#tb-cols-err') and page.is_disabled('#tb-place')
        page.fill('#tb-cols', '8')
        page.fill('#tb-width', '3 1.5')
        page.fill('#tb-rowsPerBlock', '2')
        page.fill('#tb-blockGap', '4')
        page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 48")
        assert not page.is_visible('#tb-cols-err') and page.is_enabled('#tb-place')
        page.fill('#tb-name', 'Oats 2027')
        shot(page, f'trial-builder-changed-{device}')

        # tractors: kept with the seasons; one fills in the machine and the way between rows
        way_was, machine_was = page.input_value('#tb-way'), page.get_attribute('#tb-machine', 'aria-pressed')
        page.select_option('#tb-tractor', '+manage')
        page.wait_for_selector('#tr-add')
        page.click('#tr-add')
        row = '#tr-list .trrow:last-child'
        page.fill(f'{row} [data-key="name"]', 'Fendt 3 m')
        page.fill(f'{row} [data-key="width"]', 'wide')
        page.click('#tr-save')
        assert 'working width' in page.inner_text('#tr-error')
        page.fill(f'{row} [data-key="width"]', '3')
        page.fill(f'{row} [data-key="sections"]', '2')
        page.fill(f'{row} [data-key="way"]', '1,25')
        shot(page, f'trial-tractors-{device}')
        page.click('#tr-save')
        page.wait_for_function("(planner.store.get().ws.tractors || []).length === 1")
        page.wait_for_function("[...document.querySelectorAll('#tb-tractor option')].some(o => o.value === 'Fendt 3 m')")
        page.select_option('#tb-tractor', 'Fendt 3 m')
        assert page.input_value('#tb-machineWidth') == '3' and page.input_value('#tb-sections') == '2' and page.input_value('#tb-way') == '1.25'
        assert page.get_attribute('#tb-machine', 'aria-pressed') == 'true'
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.fill('#tb-way', way_was)
        if machine_was != 'true':
            page.click('#tb-machine')
        page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 48")

        print('save as a design of my own', flush=True) if TRACE else None
        # save as a design of my own
        page.click('#tb-save')
        page.fill('#name-input', 'Oats blocks')
        page.click('#name-save')
        page.fill('#name-input', 'Cereals')
        page.click('#name-save')
        page.wait_for_function("planner.trials.designs().length === 1")

        print('place: it becomes a field of a new season, in the middle of the view', flush=True) if TRACE else None
        # place: it becomes a field of a new season, in the middle of the view
        page.click('#tb-place')
        page.wait_for_function("Object.values(planner.store.get().ws.fields).some(f => f.trial)")
        fid = field_ids(page)[0]
        page.wait_for_function("id => planner.mapview.debug().vectors.some(v => v.key === id + ':0' && v.n === 48)", arg=fid)
        ws = page.evaluate("planner.store.get().ws")
        assert ws['groups'][0]['fields'] == [fid] and ws['fields'][fid]['name'] == 'Oats 2027'
        assert [l['kind'] for l in ws['fields'][fid]['layers']] == ['plots', 'ab']
        # the checkered squares of GCPs are painted on the map, and are in no layer: tried on a turned copy, then taken away
        page.wait_for_timeout(300)
        page.wait_for_function("!planner.mapview.map.getView().getAnimating()")      # the zoom to the new trial comes first
        cpid = page.evaluate("""async (id) => {
            const T = await import('./trials.js'), R = await import('./trial/record.js'), ws = planner.store.get().ws, f = ws.fields[id];
            const made = T.newTrialField('Gcp trial', { design: { ...f.trial.design, gcp: { distance: 2, spacing: 15 } }, record: R.makeRecord({ zone: f.trial.record.zone, position: [f.trial.record.origin_e_mm / 1000 + 300, f.trial.record.origin_n_mm / 1000], angle: 25, ground: false }) });
            planner.shapes()[made.field.id] = made.shapes;
            planner.setWs({ ...ws, fields: { ...ws.fields, [made.field.id]: made.field }, groups: ws.groups.map((g, i) => (i ? g : { ...g, fields: [...g.fields, made.field.id] })) }, { style: true });
            return made.field.id; }""", fid)
        page.wait_for_function("id => planner.mapview.debug().vectors.some(v => v.key.startsWith(id))", arg=cpid)
        got = page.evaluate("""(id) => new Promise((done) => {
            const n = planner.store.get().ws.fields[id].layers.findIndex((l) => l.name.endsWith('_GCP')), map = planner.mapview.map;
            const layer = map.getLayers().getArray().find((l) => l.get('ref')?.fieldId === id && l.get('ref').n === n), squares = layer.get('targets');
            planner.mapview.renderAt({ center: layer.getSource().getFeatures()[0].getGeometry().getCoordinates(), ground: [2, 2], px: [400, 400] }).then((c) => {
                // half a metre is 100 pixels here: look at the four quarters of the square, turned 25 degrees, and just outside it
                const k = c.width / 400, x = c.getContext('2d'), at = (u, v) => { const t = 25 * Math.PI / 180; return [...x.getImageData(Math.round((200 + u * Math.cos(t) - v * Math.sin(t)) * k), Math.round((200 - u * Math.sin(t) - v * Math.cos(t)) * k), 1, 1).data.slice(0, 3)].reduce((a, b) => a + b) / 3; };
                done({ squares: squares.length, features: layer.getSource().getFeatures().length, stored: planner.shapes()[id][n].features.length, kinds: [...new Set(layer.getSource().getFeatures().map((f) => f.getGeometry().getType()))],
                    side: Math.hypot(squares[0][1][0] - squares[0][0][0], squares[0][1][1] - squares[0][0][1]), quarters: [at(-25, 25), at(25, 25), at(25, -25), at(-25, -25)], edge: [at(46, 46), at(-46, 46)], picture: c.toDataURL() });
            }); })""", cpid)
        with open(f'{SHOTS}/trial-gcp-on-map-{device}.png', 'wb') as out:
            out.write(base64.b64decode(got.pop('picture').split(',')[1]))
        q, edge = got['quarters'], got['edge']
        assert q[0] < 60 and q[2] < 60 and q[1] > 235 and q[3] > 235 and edge[0] > 235 and edge[1] < 60, got
        assert got['squares'] == got['features'] == got['stored'] > 4 and got['kinds'] == ['Point'] and abs(got['side'] - 0.5) < 0.001, got
        page.evaluate("""(id) => { const ws = planner.store.get().ws, fields = { ...ws.fields }; delete fields[id]; delete planner.shapes()[id];
            planner.setWs({ ...ws, fields, groups: ws.groups.map((g) => ({ ...g, fields: g.fields.filter((x) => x !== id) })) }, { style: true }); }""", cpid)
        r0 = record(page, fid)
        assert r0['method'] == 'trial/1' and r0['bearing_udeg'] == 90000000 and isinstance(r0['origin_e_mm'], int)
        stored = page.evaluate("""async () => { const db = await new Promise(r => { const q = indexedDB.open('pheno-planner'); q.onsuccess = () => r(q.result); });
            return await new Promise(r => { const q = db.transaction('fields').objectStore('fields').getAll(); q.onsuccess = () => r(q.result.length); }); }""")
        assert stored == 0, 'no plot shapes are stored for a trial'

        print('the position sheet opened: type an easting, turn around a corner, undo', flush=True) if TRACE else None
        # the position sheet opened: type an easting, turn around a corner, undo
        page.wait_for_selector('#pos-tab-move[aria-selected="true"]')   # the sheet opens on Move; Exact holds the typed numbers
        page.wait_for_timeout(400)
        shot(page, f'trial-placed-{device}')
        page.click('#pos-tab-exact')
        page.fill('#pos-e', f"{r0['origin_e_mm'] / 1000 + 10:.3f}")
        page.press('#pos-e', 'Enter')
        page.wait_for_function("([id, e]) => planner.store.get().ws.fields[id].trial.record.origin_e_mm === e", arg=[fid, r0['origin_e_mm'] + 10000])
        r1 = record(page, fid)
        assert r1['origin_n_mm'] == r0['origin_n_mm'] and r1['bearing_udeg'] == r0['bearing_udeg'], 'a move east changes only the easting'
        page.click('#pos-corner [data-key="tr"]')
        page.click('#pos-turn [data-turn="10"]')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.bearing_udeg === 100000000", arg=fid)
        r2 = record(page, fid)
        assert r2['corner'] == 'tr'
        tr_before = page.evaluate("id => planner.shapes()[id][0].features.at(-1).coords[1]", fid)   # last plot's top-right corner = the grid's tr
        assert abs(tr_before[0] - r2['origin_e_mm'] / 1000) < 0.002 and abs(tr_before[1] - r2['origin_n_mm'] / 1000) < 0.002, 'the pivot corner stays where it is'
        page.fill('#pos-bearing', 'north')
        page.press('#pos-bearing', 'Enter')
        assert record(page, fid)['bearing_udeg'] == 100000000
        page.wait_for_timeout(300)
        shot(page, f'trial-turned-{device}')
        page.click('#pos-undo')
        page.click('#pos-undo')
        page.wait_for_function("([id, e]) => planner.store.get().ws.fields[id].trial.record.origin_e_mm === e", arg=[fid, r0['origin_e_mm']])
        versions = page.evaluate("id => planner.store.get().ws.fields[id].trial.versions.map(v => v.what)", fid)
        assert len(versions) == 5 and versions[-1] == 'Undo', versions
        # move and turn: arrows along the trial's own sides by a step, turning around its middle, the dial
        page.click('#pos-tab-move')
        CENTRE = "id => { const fs = planner.shapes()[id][0].features.filter(f => !f.removed); let e = 0, n = 0, k = 0; for (const f of fs) for (const c of f.coords.slice(0, 4)) { e += c[0]; n += c[1]; k++; } return [e / k, n / k]; }"
        page.click('#mt-step [data-key="5"]')
        before, m0 = record(page, fid), page.evaluate(CENTRE, fid)
        page.click('#mt-right')
        page.wait_for_function("([id, e]) => planner.store.get().ws.fields[id].trial.record.origin_e_mm !== e", arg=[fid, before['origin_e_mm']])
        page.wait_for_timeout(200)
        after, m1 = record(page, fid), page.evaluate(CENTRE, fid)
        moved = ((m1[0] - m0[0]) ** 2 + (m1[1] - m0[1]) ** 2) ** 0.5
        assert abs(moved - 5) < 0.005 and after['bearing_udeg'] == before['bearing_udeg'], (m0, m1)
        page.click('#pos-tab-exact')
        page.fill('#mt-along', '-5')
        page.click('#mt-move')
        page.click('#pos-tab-move')
        page.wait_for_function(f"([id, m]) => {{ const c = ({CENTRE})(id); return Math.hypot(c[0] - m[0], c[1] - m[1]) < 0.005; }}", arg=[fid, m0])
        page.click('#mt-around [data-key="centre"]')
        MIDDLE = "() => { const c = planner.mapview.debug().frame.corners; return [(c.bl[0] + c.tr[0]) / 2, (c.bl[1] + c.tr[1]) / 2]; }"
        c0 = page.evaluate(MIDDLE)
        ta = page.evaluate("planner.mapview.debug().frame.turnAt")
        assert ta and abs(ta[0] - c0[0]) < 0.01 and abs(ta[1] - c0[1]) < 0.01, ('the point it turns around shows on the map', ta, c0)
        page.click('#mt-turnstep [data-key="15"]')
        page.click('#mt-cw')
        page.wait_for_function("([id, b]) => planner.store.get().ws.fields[id].trial.record.bearing_udeg === b", arg=[fid, (before['bearing_udeg'] + 15000000) % 360000000])
        page.wait_for_timeout(200)
        c1 = page.evaluate(MIDDLE)
        assert abs(c0[0] - c1[0]) < 0.02 and abs(c0[1] - c1[1]) < 0.02, ('turning around the middle keeps the middle', c0, c1)
        page.focus('#mt-dial')
        page.keyboard.press('ArrowLeft')
        page.wait_for_function("([id, b]) => planner.store.get().ws.fields[id].trial.record.bearing_udeg === b", arg=[fid, before['bearing_udeg']])
        page.wait_for_timeout(300)
        shot(page, f'trial-move-turn-{device}')
        page.click('.sheet [aria-label="Close"]')

        print('on the map: drag inside the frame to move, a corner to turn, keys to nudge', flush=True) if TRACE else None
        # on the map: drag inside the frame to move, a corner to turn, keys to nudge
        page.evaluate("id => { planner.trials.positionSheet(id); }", fid)
        page.wait_for_function("planner.mapview.debug().frame")
        page.wait_for_timeout(700)      # the trial is brought into the part of the map the sheet leaves free
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")

        def px(corner=None):
            return page.evaluate("""k => { const m = planner.mapview.map, f = planner.mapview.debug().frame.corners, r = m.getTargetElement().getBoundingClientRect();
                const c = k ? f[k] : [(f.bl[0] + f.tr[0]) / 2, (f.bl[1] + f.tr[1]) / 2], p = m.getPixelFromCoordinate(c); return [p[0] + r.left, p[1] + r.top, m.getView().getResolution()]; }""", corner)

        def drag(start, dx, dy, release=True):
            page.mouse.move(start[0], start[1])
            page.mouse.down()
            for i in range(1, 6):
                page.mouse.move(start[0] + dx * i / 5, start[1] + dy * i / 5)
            if release:
                page.mouse.up()

        if True:
            m0 = record(page, fid)
            c = px()
            drag(c, 40, -20, release=False)
            assert 'Moving' in page.inner_text('#pos-live')
            page.keyboard.press('Escape')
            page.mouse.up()
            assert record(page, fid) == m0 and page.is_visible('#pos-tab-move'), 'Escape gives up the drag and keeps the sheet'
            drag(px(), 40, -20)
            page.wait_for_function("([id, e]) => planner.store.get().ws.fields[id].trial.record.origin_e_mm !== e", arg=[fid, m0['origin_e_mm']])
            m1 = record(page, fid)
            assert abs((m1['origin_e_mm'] - m0['origin_e_mm']) / 1000 - 40 * c[2]) < c[2] * 1.5 and abs((m1['origin_n_mm'] - m0['origin_n_mm']) / 1000 - 20 * c[2]) < c[2] * 1.5, (m0, m1, c)
            assert m1['bearing_udeg'] == m0['bearing_udeg']
            # tap a corner: it becomes the pivot; drag another corner: the trial turns and the pivot stays
            p = px('br')
            page.mouse.click(p[0], p[1])
            page.wait_for_function("planner.mapview.debug().frame.pivot === 'br'")
            pivot_before = page.evaluate("planner.mapview.debug().frame.corners.br")
            drag(px('tl'), 30, 30)
            page.wait_for_function("([id, b]) => planner.store.get().ws.fields[id].trial.record.bearing_udeg !== b", arg=[fid, m1['bearing_udeg']])
            pivot_after = page.evaluate("planner.mapview.debug().frame.corners.br")
            assert abs(pivot_before[0] - pivot_after[0]) < 0.002 and abs(pivot_before[1] - pivot_after[1]) < 0.002, 'the pivot corner does not move'
            page.wait_for_timeout(300)
            shot(page, f'trial-frame-{device}')
            page.click('#pos-revert')
            assert record(page, fid)['origin_e_mm'] == m0['origin_e_mm'] and record(page, fid)['bearing_udeg'] == m0['bearing_udeg']
        k0 = record(page, fid)
        n0 = page.evaluate("id => planner.store.get().ws.fields[id].trial.versions.length", fid)
        page.locator('.sheet.side').focus()
        for key in ['ArrowRight', 'ArrowRight', 'Shift+ArrowUp', 'Alt+ArrowLeft', 'Period', 'Period', 'Alt+Comma']:
            page.keyboard.press(key)
        k1 = record(page, fid)
        assert k1['origin_e_mm'] - k0['origin_e_mm'] == 1900 and k1['origin_n_mm'] - k0['origin_n_mm'] == 10000, (k0, k1)
        assert (k1['bearing_udeg'] - k0['bearing_udeg']) % 360000000 == 1900000
        assert page.evaluate("id => planner.store.get().ws.fields[id].trial.versions.length", fid) == n0 + 1, 'nudges in a row are one version'
        page.click('#pos-undo')
        assert record(page, fid)['origin_e_mm'] == k0['origin_e_mm']
        page.click('.sheet [aria-label="Close"]')
        assert page.evaluate("planner.mapview.debug().frame") is None

        print('guide lines: draw with snapping, parallel and right-angle lines, lay the trial along them', flush=True) if TRACE else None
        # guide lines: draw with snapping, parallel and right-angle lines, lay the trial along them
        def map_px(coord):
            return page.evaluate("c => { const m = planner.mapview.map, r = m.getTargetElement().getBoundingClientRect(), p = m.getPixelFromCoordinate(c); return [p[0] + r.left, p[1] + r.top]; }", coord)

        def guides():
            return page.evaluate("planner.store.get().ws.guides")

        size = DEVICES[device]['viewport']
        # on a phone the map's buttons stand along the bottom: the trial is fitted above them
        page.evaluate("([id, c]) => planner.mapview.fit(planner.mapview.fieldExtent(id), false, c)", [fid, [60, 0, 0, 0] if size['width'] >= 1000 else [60, 70, 130, 70]])
        page.wait_for_timeout(300)
        bl = page.evaluate("id => planner.shapes()[id][0].features[0].coords[3]", fid)     # first plot's bottom-left corner
        page.evaluate("() => { planner.guides.draw(); }")
        assert 'starts' in page.inner_text('#modebar-text')
        page.keyboard.press('Escape')
        assert page.is_hidden('#modebar') and page.evaluate("planner.mapview.debug().mode") is None, 'Escape gives up drawing'
        page.evaluate("() => { planner.guides.draw(); }")
        p0 = map_px(bl)
        page.mouse.click(p0[0] + 4, p0[1] - 3)        # a little off the corner: it catches the corner
        page.wait_for_function("planner.mapview.debug().mode === 'draw:2'")
        assert 'ends' in page.inner_text('#modebar-text')
        page.mouse.move(p0[0] - 30, p0[1] - 100)
        page.mouse.click(p0[0] - 60, p0[1] - 200)
        page.wait_for_function("planner.store.get().ws.guides.length === 1")
        g1 = guides()[0]
        assert abs(g1['a'][0] - bl[0]) < 1e-6 and abs(g1['a'][1] - bl[1]) < 1e-6, 'the first point snapped to the plot corner'
        assert page.evaluate("planner.mapview.debug().guides") == 1 and page.is_hidden('#modebar')
        page.wait_for_timeout(600)       # the tap that ended the line must not open anything
        assert page.locator('.sheet').count() == 0
        for key, value in (('parallel', '-5'), ('perp-a', '-40')):
            page.evaluate("id => { planner.guides.guideSheet(id); }", g1['id'])
            page.click(f'.choice[data-key="{key}"]')
            page.fill('#name-input', value)
            page.click('#name-save')
        page.wait_for_function("planner.store.get().ws.guides.length === 3")
        g2, g3 = guides()[1:]
        gap = abs((g2['a'][0] - g1['a'][0]) * (g1['b'][1] - g1['a'][1]) - (g2['a'][1] - g1['a'][1]) * (g1['b'][0] - g1['a'][0])) / math.hypot(g1['b'][0] - g1['a'][0], g1['b'][1] - g1['a'][1])
        assert abs(gap - 5) < 1e-6, gap
        dot = (g3['b'][0] - g3['a'][0]) * (g1['b'][0] - g1['a'][0]) + (g3['b'][1] - g3['a'][1]) * (g1['b'][1] - g1['a'][1])
        assert abs(dot) < 1e-6 and g3['a'] == g1['a']
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")

        # lay the trial along the parallel line
        page.evaluate("id => { planner.trials.positionSheet(id); }", fid)
        page.click('#pos-tab-align')
        page.wait_for_selector('#pos-align1')
        v0 = page.evaluate("id => planner.store.get().ws.fields[id].trial.versions.length", fid)
        xs, ys = [g['a'][0] for g in (g1, g2, g3)] + [g['b'][0] for g in (g1, g2, g3)], [g['a'][1] for g in (g1, g2, g3)] + [g['b'][1] for g in (g1, g2, g3)]
        cover = [70, 0, int(size['height'] * 0.5), 0] if size['width'] < 1000 else [70, 0, 0, 480]
        page.evaluate("([e, c]) => planner.mapview.fit(e, false, c)", [[min(xs), min(ys), max(xs), max(ys)], cover])
        page.wait_for_timeout(300)
        mid = lambda g, k=0.6: map_px([g['a'][0] + (g['b'][0] - g['a'][0]) * k, g['a'][1] + (g['b'][1] - g['a'][1]) * k])
        page.click('#pos-align1')
        m = mid(g2)
        page.mouse.click(m[0], m[1])
        page.wait_for_selector('#al-edge')
        r = record(page, fid)
        want = math.degrees(math.atan2(g2['b'][0] - g2['a'][0], g2['b'][1] - g2['a'][1])) % 360
        assert abs(r['bearing_udeg'] / 1e6 - want) < 1e-5, (r, want)
        assert r['corner'] == 'bl' and abs(r['origin_e_mm'] / 1000 - g2['a'][0]) < 0.001 and abs(r['origin_n_mm'] / 1000 - g2['a'][1]) < 0.001
        page.click('#al-edge [data-key="left"]')
        assert record(page, fid)['corner'] == 'tl'
        page.click('#al-flip [data-key="true"]')
        page.fill('#al-offset', '2,5')
        page.wait_for_timeout(200)
        shot(page, f'trial-along-line-{device}')
        r = record(page, fid)
        off = abs((r['origin_e_mm'] / 1000 - g2['a'][0]) * (g2['b'][1] - g2['a'][1]) - (r['origin_n_mm'] / 1000 - g2['a'][1]) * (g2['b'][0] - g2['a'][0])) / math.hypot(g2['b'][0] - g2['a'][0], g2['b'][1] - g2['a'][1])
        assert abs(off - 2.5) < 0.002, off
        page.click('#al-done')
        assert page.evaluate("id => planner.store.get().ws.fields[id].trial.versions.length", fid) == v0 + 1, 'the choices are one version'

        # into the corner of two lines
        page.click('#pos-align2')
        # a spot on the line that no button on the map covers
        m = next(q for q in (mid(g1, k) for k in (0.6, 0.5, 0.7, 0.4, 0.8, 0.3)) if page.evaluate("p => !!document.elementFromPoint(p[0], p[1])?.closest('#map')", q))
        page.mouse.click(m[0], m[1])
        page.wait_for_function("document.querySelector('#modebar-text').textContent.includes('second')")
        page.wait_for_timeout(600)
        m = next(q for q in (mid(g3, k) for k in (0.6, 0.5, 0.7, 0.4, 0.8, 0.3)) if page.evaluate("p => !!document.elementFromPoint(p[0], p[1])?.closest('#map')", q))
        page.mouse.click(m[0], m[1])
        page.wait_for_function("([id, n]) => planner.store.get().ws.fields[id].trial.versions.length === n", arg=[fid, v0 + 2])
        r = record(page, fid)
        assert abs(r['origin_e_mm'] / 1000 - g1['a'][0]) < 0.001 and abs(r['origin_n_mm'] / 1000 - g1['a'][1]) < 0.001, 'a corner sits where the lines meet'
        # the start (row 1, column 1) goes into the corner first; any other corner can be chosen, and it stays where the lines meet
        page.wait_for_selector('#a2-corner')
        assert r['corner'] == 'bl' and page.get_attribute('#a2-corner [data-key="bl"]', 'aria-checked') == 'true'
        page.click('#a2-corner [data-key="tr"]')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.corner === 'tr'", arg=fid)
        r = record(page, fid)
        assert abs(r['origin_e_mm'] / 1000 - g1['a'][0]) < 0.001 and abs(r['origin_n_mm'] / 1000 - g1['a'][1]) < 0.001, 'the chosen corner sits where the lines meet'
        assert 'rows run along' in page.inner_text('#a2-note')
        page.wait_for_timeout(300)
        shot(page, f'trial-two-lines-{device}')
        page.click('#a2-corner [data-key="bl"]')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.corner === 'bl'", arg=fid)
        page.click('#a2-done')
        page.wait_for_timeout(300)
        # the frame shows where the tractor starts: the A end of the first AB line, by the row 1, column 1 corner
        fr = page.evaluate("planner.mapview.debug().frame")
        assert fr['start'] and abs(fr['start']['a'][0]) < 5 and abs(fr['start']['a'][1]) < 5, fr['start']
        # parallel, in place: the trial only turns, around its anchor corner, until its rows run along the line
        before = record(page, fid)
        page.click('#pos-parallel')
        m = mid(g2)
        page.mouse.click(m[0], m[1])
        page.wait_for_selector('#tp-edge')
        page.wait_for_function("([id, n]) => planner.store.get().ws.fields[id].trial.versions.length === n", arg=[fid, v0 + 3])
        r = record(page, fid)
        want = math.degrees(math.atan2(g2['b'][0] - g2['a'][0], g2['b'][1] - g2['a'][1])) % 360
        got = r['bearing_udeg'] / 1e6
        assert min(abs(got - want) % 180, 180 - abs(got - want) % 180) < 1e-4, (got, want)
        assert r['corner'] == before['corner'] and abs(r['origin_e_mm'] - before['origin_e_mm']) <= 1 and abs(r['origin_n_mm'] - before['origin_n_mm']) <= 1, 'the anchor corner stays where it was'
        page.wait_for_timeout(500)
        assert page.is_visible('#tp-done'), 'the parallel sheet stays open'
        # the corner that stays put is the one chosen, not always the anchor
        page.click('#tp-corner [data-key="tr"]')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.corner === 'tr'", arg=fid)
        tr0 = page.evaluate("id => { const r = planner.store.get().ws.fields[id].trial.record; return [r.origin_e_mm, r.origin_n_mm]; }", fid)
        page.click('#tp-edge [data-key="left"]')
        page.wait_for_timeout(200)
        tr1 = page.evaluate("id => { const r = planner.store.get().ws.fields[id].trial.record; return [r.origin_e_mm, r.origin_n_mm, r.corner]; }", fid)
        assert tr1[2] == 'tr' and abs(tr1[0] - tr0[0]) <= 1 and abs(tr1[1] - tr0[1]) <= 1, 'the chosen corner stays put'
        page.click('#tp-edge [data-key="bottom"]')
        page.click('#tp-corner [data-key="bl"]')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.corner === 'bl'", arg=fid)
        shot(page, f'trial-parallel-{device}')
        page.click('#tp-done')
        page.locator('.sheet.side [aria-label="Close"]').click()
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")

        print('labels: a plot gets a label and a kind, plots are taken out, colour by a value, problems', flush=True) if TRACE else None
        # labels: a plot gets a label and a kind, plots are taken out, colour by a value, problems
        page.evaluate("id => { planner.trials.labelsSheet(id); }", fid)
        page.wait_for_selector('#lab-help')
        cover = [70, 0, int(size['height'] * 0.5), 0] if size['width'] < 1000 else [70, 0, 0, 480]
        page.evaluate("([id, c]) => planner.mapview.fit(planner.mapview.fieldExtent(id), false, c)", [fid, cover])
        page.wait_for_timeout(400)

        def plot_px(i):
            c = page.evaluate("([id, i]) => { const c = planner.shapes()[id][0].features[i].coords; return [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2]; }", [fid, i])
            return map_px(c)

        def plots():
            return page.evaluate("id => planner.shapes()[id][0].features.map(f => ({label: f.label, category: f.category, removed: f.removed}))", fid)

        p = plot_px(9)
        page.mouse.click(p[0], p[1])
        page.wait_for_selector('#plot-label')
        page.fill('#plot-label', 'Check A')
        page.click('#plot-kind [data-key="other"]')
        page.click('#plot-save')
        page.wait_for_function("id => planner.shapes()[id][0].features[9].label === 'Check A'", arg=fid)
        assert plots()[9] == {'label': 'Check A', 'category': 'other', 'removed': False}
        p = plot_px(10)
        page.mouse.click(p[0], p[1])
        page.wait_for_selector('#plot-removed')
        page.click('#plot-removed')
        page.click('#plot-save')
        page.wait_for_function("id => planner.shapes()[id][0].features[10].removed === true", arg=fid)
        assert page.evaluate("id => planner.store.get().ws.fields[id].layers[0].count", fid) == 47
        assert '1 place without a plot' in page.inner_text('#lab-counts')
        page.wait_for_timeout(700)
        page.mouse.click(p[0], p[1])        # the dotted place can be tapped and brought back
        page.wait_for_selector('#plot-removed[aria-pressed="true"]')
        page.click('.sheet:not(.side) [aria-label="Close"]')
        page.click('#lab-outer')
        page.wait_for_function("id => planner.shapes()[id][0].features.filter(f => f.category === 'border').length === 24", arg=fid)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.wait_for_timeout(300)
        shot(page, f'trial-labels-{device}')
        page.click('#lab-restore')
        assert page.evaluate("id => planner.store.get().ws.fields[id].layers[0].count", fid) == 48
        page.locator('.sheet.side [aria-label="Close"]').click()
        page.wait_for_timeout(600)
        page.mouse.click(p[0], p[1])        # with the sheet closed a tap selects the plot, a double tap opens it
        page.wait_for_function("window.planner.mapview.debug().picked === 1")
        assert page.locator('#feature-table').count() == 0
        page.mouse.dblclick(p[0], p[1])
        page.wait_for_selector('#feature-table')
        page.click('.sheet [aria-label="Close"]')

        # colour by kind of plot: a legend on the map
        gid = page.evaluate("planner.store.get().ws.groups[0].id")
        page.evaluate("id => { document.querySelector(`[data-act='g-style'][data-id='${id}']`)?.click(); }", gid)
        if not page.locator('#colour-by').count():
            page.click('#btn-layers')
            page.click(f"[data-act='g-style'][data-id='{gid}']")
        page.click('#colour-by')
        page.click('.choice[data-key="category"]')
        page.wait_for_selector('#legend:not([hidden])')
        legend = page.inner_text('#legend')
        assert 'Kind of plot' in legend and 'Research plots' in legend and 'Border plots' in legend and 'Other plots' in legend, legend
        while page.locator('.sheet').count():
            page.locator('.sheet [aria-label="Close"]').last.click()
        page.wait_for_timeout(300)
        shot(page, f'trial-colour-by-{device}')
        # the legend folds: a field by its name, the whole legend by its head; it stays folded after a reload
        page.click('#legend .lgblock .lgtitle')
        page.wait_for_selector('#legend .lgblock.shut')
        assert 'Research plots' not in page.inner_text('#legend')
        page.click('#legend .lgblock .lgtitle')
        page.wait_for_function("document.querySelector('#legend').innerText.includes('Research plots')")
        page.click('#legend-toggle')
        page.wait_for_selector('#legend.closed')
        assert page.locator('#legend .lgblock').count() == 0 and 'Colours by value' in page.inner_text('#legend')
        shot(page, f'trial-legend-folded-{device}')
        page.reload()
        page.wait_for_function("window.planner && window.planner.store.get().ready")
        page.wait_for_selector('#legend.closed:not([hidden])')
        page.click('#legend-toggle')
        page.wait_for_selector('#legend:not(.closed) .lgblock')

        print('export: kinds of file, inset with a live summary, one zip', flush=True) if TRACE else None
        # export: kinds of file, inset with a live summary, one zip
        page.evaluate("id => { planner.trials.exportSheet(id); }", fid)
        page.wait_for_selector('#ex-summary')
        assert '48 plots' in page.inner_text('#ex-summary') and 'none collapse' in page.inner_text('#ex-summary')
        assert page.get_attribute('#xp-map', 'data-plots') == '48' and page.get_attribute('#xp-map', 'data-bounds') == '0', 'the map shows what is written'
        page.wait_for_function("document.querySelector('#xp-map canvas') && document.querySelector('#xp-map canvas').width > 100")
        page.fill('#ex-left', '0,25')
        page.fill('#ex-right', '0.25')
        page.wait_for_function("document.querySelector('#ex-summary').textContent.includes('2 different sizes')")
        page.fill('#ex-top', '9')
        assert page.is_visible('#ex-err') and page.is_disabled('#ex-go')
        page.fill('#ex-top', '')
        with page.expect_download() as dl:
            page.click('#ex-go')
        name = dl.value.suggested_filename
        assert name.startswith('Oats 2027_') and name.endswith('_plots_utm32.geojson'), name
        gj = json.loads(open(dl.value.path(), encoding='utf-8').read())
        assert len(gj['features']) == 48 and gj['crs']['properties']['name'].endswith('::25832')
        assert gj['features'][9]['properties']['label'] == 'Check A' and gj['features'][9]['properties']['category'] == 'other'
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.evaluate("id => { planner.trials.exportSheet(id); }", fid)
        assert page.input_value('#ex-left') == '0,25', 'the choices are kept for the next export'
        page.click('#ex-shp')
        page.click('#ex-kml')
        page.click('#ex-mgis2x')
        page.click('#ex-frame')
        page.wait_for_timeout(200)
        shot(page, f'trial-export-{device}')
        with page.expect_download() as dl:
            page.click('#ex-go')
        assert dl.value.suggested_filename.endswith('.zip')
        z = zipfile.ZipFile(dl.value.path())
        exts = sorted(n.rsplit('.', 1)[1] for n in z.namelist())
        assert exts == sorted(['geojson', 'geojson', 'kml', 'json'] + ['shp', 'shx', 'dbf', 'prj', 'cpg'] * 2), exts
        tf = json.loads(z.read(next(n for n in z.namelist() if n.endswith('.trial.json'))).decode('utf-8'))
        assert tf['schema'] == 'pheno-trial-file' and tf['epsg'] == 25832 and len(tf['plots']) == 48 and tf['lines'], 'trial file for MiniGIS'
        if os.environ.get('KEEP_TRIAL_FILE'):
            open(os.environ['KEEP_TRIAL_FILE'], 'w', encoding='utf-8').write(json.dumps(tf))
        assert z.testzip() is None
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")

        print('files for a machine: WINTERSTEIGER zip and the AgGPS folder', flush=True) if TRACE else None
        # files for a machine: WINTERSTEIGER zip and the AgGPS folder
        page.evaluate("id => { planner.trials.machineSheet(id); }", fid)
        page.wait_for_selector('#mc-note')
        with page.expect_download() as dl:
            page.click('#mc-go')
        assert dl.value.suggested_filename.startswith('WINTERSTEIGER_') and dl.value.suggested_filename.endswith('.zip')
        z = zipfile.ZipFile(dl.value.path())
        assert sorted(n.rsplit('.', 1)[1] for n in z.namelist()) == ['dbf', 'prj', 'shp', 'shx'] and z.testzip() is None
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.evaluate("id => { planner.trials.machineSheet(id); }", fid)
        page.click('#mc-kind [data-key="trimble"]')
        assert page.is_disabled('#mc-tmx'), 'no machine in this design'
        page.fill('#mc-client', 'Northlab')
        # farms: kept with the seasons and offered in the Farm box; a typed farm still goes
        page.click('#mc-farms-manage')
        page.click('#farm-add')
        page.click('#farm-save')
        assert 'needs a name' in page.inner_text('#farm-error')
        page.fill('#farm-list .farmrow:last-child [data-key="name"]', 'Lindmark')
        shot(page, f'trial-farms-{device}')
        page.click('#farm-save')
        page.wait_for_function("(planner.store.get().ws.farms || []).some(f => f.name === 'Lindmark')")
        page.wait_for_selector('#mc-farms option[value="Lindmark"]', state='attached')
        page.fill('#mc-farm', 'Lindmark')
        page.click('#mc-outlines')
        page.click('#xp-bounds [data-key="selected"]')
        assert page.get_attribute('#xp-map', 'data-bounds') == '1' and int(page.get_attribute('#xp-map', 'data-lines')) > 0
        page.wait_for_timeout(200)
        shot(page, f'trial-machine-{device}')
        with page.expect_download() as dl:
            page.click('#mc-go')
        z = zipfile.ZipFile(dl.value.path())
        names = z.namelist()
        ag = 'AgGPS/Data/Northlab/Lindmark/Oats 2027/'
        assert 'AgGPS/Prescriptions/' in names and ag + 'Sowing/' in names, names
        assert all(ag + n in names for n in ('AreaFeature.shp', 'AreaFeature.dbf', 'LineFeature.shx', 'Boundary.shp')), names
        assert any(n.endswith('N.pos') for n in names) and z.testzip() is None
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")

        print('lines from the tractor: the AgGPS zip comes back as a group of guide lines', flush=True) if TRACE else None
        # lines from the tractor: the package saved above, packed again with compression, comes back as a group of guide lines
        import io
        packed = io.BytesIO()
        with zipfile.ZipFile(packed, 'w', zipfile.ZIP_DEFLATED) as zz:
            for n in names:
                if not n.endswith('/'):
                    zz.writestr(n, z.read(n))
        g_before = len(guides())
        page.set_input_files('#file-tractor', {'name': 'stick.zip', 'mimeType': 'application/zip', 'buffer': packed.getvalue()})
        page.wait_for_function("n => planner.store.get().ws.guides.length > n", arg=g_before)
        tl = [g for g in guides() if g.get('group') == 'Tractor: Oats 2027']
        own = page.evaluate("id => planner.shapes()[id][1].features.map(f => f.coords)", fid)
        assert len(tl) >= len(own) and all(min(math.hypot(g['a'][0] - c[0][0], g['a'][1] - c[0][1]) for c in own) < 0.02 for g in tl[:len(own)]), 'the lines lie where the trial\'s own lines are'
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.evaluate("() => { const s = planner.store, G = s.get().ws.guides.filter(g => g.group !== 'Tractor: Oats 2027'); s.set({ ws: { ...s.get().ws, guides: G } }); }")
        page.wait_for_function("n => planner.store.get().ws.guides.length === n", arg=g_before)

        print('the export page for a season: ticked fields, boundaries of the season, the map follows', flush=True) if TRACE else None
        # the export page for a season: ticked fields, boundaries of the season, the map follows
        page.evaluate("() => { planner.exporter.open(planner.store.get().ws.groups[0].id, { tab: 'files' }); }")
        page.wait_for_selector('#xp-fields')
        n_all = page.locator('#xp-fields input').count()
        assert n_all >= 1 and page.locator('#xp-fields input:checked').count() == n_all, 'a season starts with every field ticked'
        if page.get_attribute('#ex-mgis2x', 'aria-pressed') == 'true':
            page.click('#ex-mgis2x')
        for k in ('kml', 'shp', 'frame'):
            if page.get_attribute(f'#ex-{k}', 'aria-pressed') == 'true':
                page.click(f'#ex-{k}')
        page.click('#xp-bounds [data-key="season"]')
        page.wait_for_function("n => document.querySelector('#xp-map').dataset.bounds === String(n)", arg=n_all)
        page.wait_for_timeout(300)
        shot(page, f'trial-export-page-{device}')
        box = page.locator('#xp-map').bounding_box()
        assert box['height'] >= 110 and box['width'] >= 200, box
        # zoom with the wheel and drag: the map is a real one
        scale0 = page.evaluate("document.querySelector('#xp-map .ol-scale-line-inner').textContent")
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        page.mouse.wheel(0, -600)
        page.wait_for_function("r => document.querySelector('#xp-map .ol-scale-line-inner').textContent !== r", arg=scale0)
        page.click('#xp-none')
        assert page.is_visible('#ex-err') and 'Tick at least one field' in page.inner_text('#ex-err') and page.is_disabled('#ex-go')
        page.click('#xp-all')
        with page.expect_download() as dl:
            page.click('#ex-go')
        if n_all > 1:
            z = zipfile.ZipFile(dl.value.path())
            assert any('_boundaries_' in n for n in z.namelist()) and any('/' in n for n in z.namelist()), z.namelist()
        else:
            assert dl.value.suggested_filename.endswith('.zip')
            z = zipfile.ZipFile(dl.value.path())
            bj = json.loads(z.read(next(n for n in z.namelist() if '_boundaries_' in n)).decode('utf-8'))
            assert len(bj['features']) == 1 and bj['features'][0]['properties']['category'] == 'boundary'
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.evaluate("() => { planner.exporter.open(planner.store.get().ws.groups[0].id, { tab: 'files' }); }")
        page.click('#xp-bounds [data-key="none"]')
        page.click('.sheet [aria-label="Close"]')

        print('does it suit the machine: widths, ways and headlands', flush=True) if TRACE else None
        # does it suit the machine: widths, ways and headlands
        page.evaluate("id => { planner.trials.fitSheet(id); }", fid)
        page.wait_for_selector('#fit-list li')
        page.fill('#fit-width', '0,75')
        page.fill('#fit-lift', '50')
        page.fill('#fit-turning', '6')
        page.wait_for_function("document.querySelectorAll('#fit-list li').length >= 3")
        levels = page.locator('#fit-list li').evaluate_all("els => els.map(e => e.dataset.level)")
        assert 'warn' in levels and 'info' in levels, levels
        assert 'needs 50.00 m to lift and lower' in page.inner_text('#fit-list') and 'Mark a field outline' in page.inner_text('#fit-list')
        page.wait_for_timeout(500)
        shot(page, f'trial-machine-fit-{device}')
        page.click('.sheet [aria-label="Close"]')

        print('after sowing: a drone picture against the plan', flush=True) if TRACE else None
        # after sowing: a picture with the plots sown 0.3 m further along than the plan and one plot left bare
        # (the plots of this trial touch side by side, so only a shift along them can show)
        from PIL import Image, ImageDraw
        info = page.evaluate("""id => { const s = planner.store.get(), f = s.ws.fields[id];
          return { zone: f.trial.record.zone, plots: planner.shapes()[id][0].features.filter(p => !p.removed).map(p => ({ id: p.id, coords: p.coords })) }; }""", fid)
        xs = [c[0] for q in info['plots'] for c in q['coords']]; ys = [c[1] for q in info['plots'] for c in q['coords']]
        res, e0, n1 = 0.05, math.floor(min(xs)) - 3, math.ceil(max(ys)) + 3
        w, hgt = int((max(xs) + 3 - e0) / res), int((n1 - (min(ys) - 3)) / res)
        img = Image.new('RGB', (w, hgt), (120, 95, 80)); dr = ImageDraw.Draw(img)
        bare = info['plots'][len(info['plots']) // 2]['id']
        c0 = info['plots'][0]['coords']; ln = math.hypot(c0[0][0] - c0[3][0], c0[0][1] - c0[3][1])
        de, dn = 0.3 * (c0[0][0] - c0[3][0]) / ln, 0.3 * (c0[0][1] - c0[3][1]) / ln
        for q in info['plots']:
            if q['id'] != bare:
                dr.polygon([((c[0] + de - e0) / res, (n1 - c[1] - dn) / res) for c in q['coords']], fill=(60, 140, 50))
        tif = os.path.join(SHOTS, 'sown.tif')
        img.save(tif, compression='tiff_lzw', tiffinfo={33550: (res, res, 0.0), 33922: (0.0, 0.0, 0.0, float(e0), float(n1), 0.0),
                                                           34735: (1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, info['zone'])})
        n_img = page.evaluate("planner.store.get().images.length")
        page.set_input_files('#file-images', tif)
        page.wait_for_function(f"planner.store.get().images.length === {n_img + 1}", timeout=120000)
        page.wait_for_selector('.sheet', state='detached')
        page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")
        page.evaluate("id => { planner.trials.flightSheet(id); }", fid)
        page.click('#fl-go')
        page.wait_for_selector('#fl-list li')
        text = page.inner_text('#fl-list')
        assert '1 plot is thin' in text and 'The sown plots seem to lie' in text, text
        import re
        got = {m.group(2): float(m.group(1)) * (1 if m.group(2) in ('east', 'north') else -1) for m in re.finditer(r'([0-9.]+) m (east|west|north|south)', text)}
        ge, gn = got.get('east', got.get('west', 0)), got.get('north', got.get('south', 0))
        assert math.hypot(ge - de, gn - dn) <= 0.12, (text, de, dn)
        page.wait_for_timeout(500)
        shot(page, f'trial-after-sowing-{device}')
        page.click('#fl-keep')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.data.columns.includes('GREEN_PCT')", arg=fid)
        kept = page.evaluate("id => Object.values(planner.store.get().ws.fields[id].trial.data.plots).filter(d => d.attrs && d.attrs.GREEN_PCT !== undefined).length", fid)
        assert kept == len(info['plots']), (kept, len(info['plots']))
        # the trial is slid onto the sown plots; compared again, it fits
        page.click('#fl-go')
        page.wait_for_selector('#fl-move:not([hidden])')
        e_before = page.evaluate("id => planner.store.get().ws.fields[id].trial.record.origin_e_mm", fid)
        page.click('#fl-move')
        page.wait_for_function("([id, e]) => planner.store.get().ws.fields[id].trial.record.origin_e_mm !== e", arg=[fid, e_before])
        page.click('#fl-go')
        page.wait_for_function("/lie where the plan has them/.test(document.querySelector('#fl-list').textContent)")
        page.evaluate("id => { planner.trials.positionSheet(id); }", fid)
        page.click('#pos-undo')
        page.wait_for_function("([id, e]) => planner.store.get().ws.fields[id].trial.record.origin_e_mm === e", arg=[fid, e_before])
        page.click('.sheet [aria-label="Close"]')
        page.click('.sheet [aria-label="Close"]')

        print('setting out with GPS: the way to a corner, and what the accuracy is good for', flush=True) if TRACE else None
        # setting out with GPS: the way to a corner, and what the accuracy is good for
        spot = page.evaluate("""async id => { const { transformer } = await import('./crs.js'); const s = planner.store.get(), f = s.ws.fields[id];
          const all = planner.shapes()[id][0].features.flatMap(q => q.coords), x = Math.min(...all.map(c => c[0])), y = Math.min(...all.map(c => c[1]));
          return transformer(f.trial.record.zone, 4326)([x - 12, y - 9]); }""", fid)
        ctx.grant_permissions(['geolocation'])
        ctx.set_geolocation({'longitude': spot[0], 'latitude': spot[1], 'accuracy': 4.6})
        page.evaluate("id => { planner.trials.stakeOut(id); }", fid)
        page.wait_for_function("/to go, towards/.test(document.querySelector('#stake-dist')?.textContent || '')")
        assert 'RTK' in page.inner_text('#stake-acc') and page.get_attribute('#stake-acc', 'data-level') == 'bad'
        assert 'north' in page.inner_text('#stake-way') or 'south' in page.inner_text('#stake-way')
        assert sorted(page.evaluate(f"{DEBUG}.here")) == ['accuracy', 'here', 'target', 'way']
        page.click('#stake-target')
        page.click('.sheet .choice >> text=The nearest plot corner')
        page.wait_for_function("/^Corner of plot/.test(document.querySelector('#stake-name')?.textContent || '')")
        page.wait_for_timeout(400)
        shot(page, f'trial-stake-out-{device}')
        near = page.evaluate("""async id => { const { transformer } = await import('./crs.js'); const f = planner.store.get().ws.fields[id];
          const c = planner.shapes()[id][0].features[0].coords[0]; return transformer(f.trial.record.zone, 4326)([c[0] + 0.01, c[1]]); }""", fid)
        ctx.set_geolocation({'longitude': near[0], 'latitude': near[1], 'accuracy': 0.02})
        page.wait_for_function("document.querySelector('#stake-dist')?.dataset.there === '1'")
        assert page.get_attribute('#stake-acc', 'data-level') == 'ok'
        page.click('#stake-stop')
        assert page.locator('#stake').count() == 0 and page.evaluate(f"{DEBUG}.here") == []

        # where am I: the position, what kind of fix it is, and the plot one stands in
        inplot = page.evaluate("""async id => { const { transformer } = await import('./crs.js'); const f = planner.store.get().ws.fields[id];
          const ring = planner.shapes()[id][0].features[0].coords, x = ring.reduce((a, c) => a + c[0], 0) / ring.length, y = ring.reduce((a, c) => a + c[1], 0) / ring.length;
          return [transformer(f.trial.record.zone, 4326)([x, y]), planner.shapes()[id][0].features[0].label]; }""", fid)
        ctx.set_geolocation({'longitude': inplot[0][0], 'latitude': inplot[0][1], 'accuracy': 0.02})
        page.click('#btn-here')
        page.wait_for_function("document.querySelector('#here-fix')?.textContent === 'RTK fix'")
        page.wait_for_function(f"(document.querySelector('#here-in')?.textContent || '').includes('plot {inplot[1]}')")
        assert page.get_attribute('#btn-here', 'aria-pressed') == 'true'
        page.wait_for_timeout(300)
        shot(page, f'where-am-i-{device}')
        ctx.set_geolocation({'longitude': spot[0], 'latitude': spot[1], 'accuracy': 4.6})
        page.wait_for_function("document.querySelector('#here-fix')?.textContent === 'GPS only'")
        page.wait_for_function("(document.querySelector('#here-in')?.textContent || '').startsWith('Not inside')")
        page.click('#here-stop')
        assert page.locator('#here').count() == 0 and page.get_attribute('#btn-here', 'aria-pressed') == 'false'

        print('fill the field: the largest grid inside the outline, undone again', flush=True) if TRACE else None
        # fill the field: the largest grid inside the outline, undone again
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        ring = [[cx - 70, cy - 45], [cx + 70, cy - 45], [cx + 70, cy + 45], [cx - 70, cy + 45]]
        gj = json.dumps({'type': 'FeatureCollection', 'crs': {'type': 'name', 'properties': {'name': f"EPSG:{info['zone']}"}},
                         'features': [{'type': 'Feature', 'properties': {'name': 'Field'}, 'geometry': {'type': 'Polygon', 'coordinates': [ring + ring[:1]]}}]})
        n_f = len(field_ids(page))
        page.evaluate("t => { window.__imp = planner.importLayerFiles([new File([t], 'Whole field.geojson')]); }", gj)
        page.wait_for_selector('.sheet .choice')
        page.locator('.sheet .choice').nth(1).click()
        page.evaluate("window.__imp")
        page.wait_for_function(f"Object.keys(planner.store.get().ws.fields).length === {n_f + 1}")
        page.evaluate("""() => { const s = planner.store.get(), id = Object.keys(s.ws.fields).find(k => s.ws.fields[k].name === 'Whole field');
          planner.store.set({ ws: { ...s.ws, outline: { fieldId: id, layer: 0, index: 0 } } }); }""")
        # a polygon of a layer becomes a farm's boundary: copied into a layer of its own in "Farms", and the trial lies in it
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.evaluate("void (() => { const s = planner.store.get(), id = Object.keys(s.ws.fields).find(k => s.ws.fields[k].name === 'Whole field'); planner.farmBoundaryFrom(id, 0, 0); })()")
        page.click('.sheet .choice[data-key="+new"]')
        page.fill('#name-input', 'Hogskole farm')
        page.click('#name-save')
        page.wait_for_function("(planner.store.get().ws.farms || []).some(f => f.name === 'Hogskole farm' && f.boundary)")
        fb = page.evaluate("(() => { const s = planner.store.get(), f = s.ws.farms.find(x => x.name === 'Hogskole farm'), b = s.ws.fields[f.boundary], g = s.ws.groups.find(x => x.fields.includes(f.boundary)); return { source: b.source, group: g.name, permanent: !!g.permanent, n: planner.shapes()[f.boundary][0].features.length }; })()")
        assert fb == {'source': 'Farm boundary', 'group': 'Farms', 'permanent': True, 'n': 1}, fb
        page.evaluate("void (() => { const s = planner.store.get(), id = Object.keys(s.ws.fields).find(k => s.ws.fields[k].name === 'Whole field'); planner.farmBoundaryFrom(id, 0, 0); })()")
        page.click('.sheet .choice >> text=Hogskole farm')
        page.wait_for_timeout(300)
        assert page.evaluate("Object.values(planner.store.get().ws.fields).filter(f => f.source === 'Farm boundary').length") == 1, 'choosing it again replaces the shape, no second layer'
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # the farm group is taken away again, so the rest of the check sees the seasons it expects
        page.evaluate("(() => { const ws = planner.store.get().ws, g = ws.groups.find(x => x.name === 'Farms'); const fields = { ...ws.fields }; for (const id of g.fields) delete fields[id]; planner.setWs({ ...ws, farms: (ws.farms || []).filter(f => f.name !== 'Hogskole farm'), groups: ws.groups.filter(x => x !== g), fields }); })()")
        before = page.evaluate("id => { const p = planner.store.get().ws.fields[id].trial.design.pattern; return [p.rows, p.cols]; }", fid)
        page.evaluate("id => { planner.trials.fillSheet(id); }", fid)
        page.wait_for_function("/plots fit/.test(document.querySelector('#fill-result')?.textContent || '')")
        page.wait_for_timeout(500)
        shot(page, f'trial-fill-field-{device}')
        page.click('#fill-go')
        page.wait_for_selector('#fill-go', state='detached')
        filled = page.evaluate("""id => { const s = planner.store.get(), f = s.ws.fields[id], p = f.trial.design.pattern, o = s.ws.outline;
          const ring = planner.shapes()[o.fieldId][0].features[0].coords, xs = ring.map(c => c[0]), ys = ring.map(c => c[1]);
          const all = planner.shapes()[id][0].features.flatMap(q => q.coords);
          return { rows: p.rows, cols: p.cols, n: planner.shapes()[id][0].features.length,
            margin: Math.min(...all.map(c => Math.min(c[0] - Math.min(...xs), Math.max(...xs) - c[0], c[1] - Math.min(...ys), Math.max(...ys) - c[1]))) }; }""", fid)
        assert filled['rows'] * filled['cols'] == filled['n'] and filled['n'] > before[0] * before[1], (filled, before)
        assert filled['margin'] >= 6, filled
        page.wait_for_timeout(600)
        shot(page, f'trial-filled-{device}')
        page.evaluate("id => { planner.trials.positionSheet(id); }", fid)
        page.click('#pos-undo')
        page.wait_for_function("([id, r, c]) => { const p = planner.store.get().ws.fields[id].trial.design.pattern; return p.rows === r && p.cols === c; }", arg=[fid, before[0], before[1]])
        page.click('.sheet [aria-label="Close"]')
        page.evaluate("""() => { const s = planner.store.get(), id = s.ws.outline.fieldId, fields = { ...s.ws.fields }; delete fields[id];
          planner.store.set({ ws: { ...s.ws, outline: null, fields, groups: s.ws.groups.map(g => ({ ...g, fields: g.fields.filter(x => x !== id) })) } }); }""")

        print('final: frozen until reopened with a note', flush=True) if TRACE else None
        # final: frozen until reopened with a note
        page.evaluate("id => { planner.trials.trialMenu(id); }", fid)
        page.click('.choice[data-key="final"]')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.final === true", arg=fid)
        page.evaluate("id => { planner.trials.positionSheet(id); }", fid)
        assert page.is_visible('#pos-final') and page.is_disabled('#pos-e')   # disabled on the Exact tab too
        page.click('.sheet [aria-label="Close"]')
        page.evaluate("id => { planner.trials.trialMenu(id); }", fid)
        page.click('.choice[data-key="final"]')
        page.fill('#name-input', 'wrong field')
        page.click('#name-save')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.final === false", arg=fid)

        print('change the design of the placed trial: it stays where it is', flush=True) if TRACE else None
        # change the design of the placed trial: it stays where it is
        page.evaluate("id => { planner.trials.openBuilder(id); }", fid)
        page.fill('#tb-rows', '5')
        page.click('#tb-place')
        page.wait_for_function("id => planner.store.get().ws.fields[id].layers[0].count === 40", arg=fid)
        assert record(page, fid)['origin_e_mm'] == r0['origin_e_mm']

        print('reload: the trial is built again from its numbers', flush=True) if TRACE else None
        # reload: the trial is built again from its numbers
        page.wait_for_timeout(600)
        page.reload()
        page.wait_for_function("window.planner && planner.store.get().ready")
        page.wait_for_function("id => planner.mapview.debug().vectors.some(v => v.key === id + ':0' && v.n === 40)", arg=fid)
        assert page.evaluate("planner.trials.designs().length") == 1
        assert page.evaluate("(planner.store.get().ws.designs || []).length") == 1, 'saved designs live in the workspace'
        # a deleted design goes to the bin and comes back from there
        page.evaluate("() => { planner.trials.openBuilder(); }")
        page.wait_for_selector('#tb-more')
        if page.is_visible('#tb-designs [aria-label^="Delete the design"]'):        # the gallery of cards is not shown on a phone
            page.click('#tb-designs [aria-label^="Delete the design"]')
            page.click('#confirm-yes')
            page.wait_for_function("planner.trials.designs().length === 0 && planner.store.get().ws.designBin.length === 1")
            page.click('#tb-more')
            page.click('.choice[data-key="bin"]')
            page.click('.choice >> nth=0')
            page.wait_for_function("planner.trials.designs().length === 1 && planner.store.get().ws.designBin.length === 0")
        while page.locator('.sheet').count():
            page.keyboard.press('Escape')
            page.wait_for_timeout(80)

        print('plot data: pasted cells set rows and columns; a seeder file brings its sizes', flush=True) if TRACE else None
        # plot data: pasted cells set rows and columns; a seeder file brings its sizes
        page.evaluate("() => { planner.trials.openBuilder(); }")
        page.wait_for_selector('#tb-preview svg')
        page.click('#tb-data-open')
        page.click('#data-use')
        assert page.is_visible('#data-err'), 'empty text is explained'
        page.fill('#data-text', 'Odin\tThor\tFrigg\nBalder\t\tLoke')
        page.click('#data-use')
        page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 6")
        assert page.input_value('#tb-rows') == '2' and page.input_value('#tb-cols') == '3' and page.is_disabled('#tb-rows')
        assert page.locator('#tb-preview .tp-removed').count() == 1
        assert '5 plots' in page.inner_text('#tb-summary') and '5 plots from pasted text' in page.inner_text('#tb-data-status')
        assert 'Balder' in page.inner_text('#tb-preview')
        page.click('#tb-data-open')
        page.select_option('#data-layout', 'piaf')
        rows = ['a;b;c;Variety;row;col;w;l;way'] + [f'x;y;z;V{r}{c};{r};{c};{3 if c == 2 else 1.5};{8 if r == 1 else 6};2' for r in (1, 2, 3) for c in (1, 2, 3, 4)]
        page.set_input_files('#data-file', {'name': 'plan.csv', 'mimeType': 'text/csv', 'buffer': '\n'.join(rows).encode('cp1252')})
        page.wait_for_function("document.querySelector('#data-text').value.length > 50")
        page.wait_for_timeout(400)
        shot(page, f'trial-data-sheet-{device}')
        page.click('#data-use')
        page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 12")
        status = page.inner_text('#tb-data-status')
        assert '12 plots from plan.csv' in status and 'plot widths, plot lengths and ways come from the file' in status, status
        assert page.is_disabled('#tb-width') and page.is_disabled('#tb-length') and page.is_disabled('#tb-way')
        assert '7.5 x 24 m' in page.inner_text('#tb-summary'), page.inner_text('#tb-summary')
        page.locator('#tb-data-status').scroll_into_view_if_needed()
        shot(page, f'trial-data-{device}')
        page.fill('#tb-name', 'Seeder plan')
        # the season it goes to is shown and chosen in the builder: the one that is there, or a new one
        gid = page.evaluate("planner.store.get().ws.groups[0].id")
        assert page.input_value('#tb-season') == gid and page.locator('#tb-season option').count() == 2
        assert page.evaluate("planner.store.get().ws.groups[0].name") in page.inner_text('#tb-place')
        page.select_option('#tb-season', '+new')
        assert 'new "Season' in page.inner_text('#tb-place')
        page.select_option('#tb-season', gid)
        page.click('#tb-place')
        page.wait_for_function("Object.values(planner.store.get().ws.fields).filter(f => f.trial).length === 2")
        fid2 = [f for f in field_ids(page) if f != fid][0]
        page.wait_for_selector('#pos-tab-move')
        tr2 = page.evaluate("id => planner.store.get().ws.fields[id].trial", fid2)
        assert tr2['design']['sizes']['parcel_widths'] == [1.5, 3, 1.5, 1.5] and tr2['data']['rows'] == 3
        f6 = page.evaluate("id => planner.shapes()[id][0].features[5]", fid2)
        assert f6['attrs']['Variety'] == 'V22' and abs(f6['attrs']['AREA'] - 18) < 0.2, f6['attrs']
        page.click('.sheet [aria-label="Close"]')
        # the data stays when the design is opened again, and can be taken off
        page.evaluate("id => { planner.trials.openBuilder(id); }", fid2)
        assert '12 plots from plan.csv' in page.inner_text('#tb-data-status') and page.is_disabled('#tb-cols')
        page.click('#tb-data-remove')
        assert page.is_enabled('#tb-cols') and page.is_enabled('#tb-width')
        page.click('.sheet [aria-label="Close"]')

        print('bin and back', flush=True) if TRACE else None
        # bin and back
        page.evaluate("id => { planner.trials.trialMenu(id); }", fid)
        page.click('.choice[data-key="remove"]')
        page.click('#confirm-yes')
        page.wait_for_function("planner.store.get().ws.bin.length === 1")
        assert not page.evaluate("id => planner.mapview.debug().vectors.some(v => v.key.startsWith(id))", fid)
        page.evaluate("() => { planner.trials.binSheet(); }")
        page.click(f'[data-restore="{fid}"]')
        page.wait_for_function("id => planner.mapview.debug().vectors.some(v => v.key === id + ':0' && v.n === 40)", arg=fid)
        assert page.evaluate("id => planner.store.get().ws.fields[id].trial.versions.length", fid) >= 8

        print('guide line groups, copies and the anchor corner', flush=True) if TRACE else None
        # guide lines go into a group that is switched off and on as one
        def close_sheets():
            while page.locator('.sheet').count():
                page.keyboard.press('Escape')
                page.wait_for_timeout(60)

        def panel():
            if device != 'phone':
                return '#panel'
            if page.locator('.sheet .panelbody').count() == 0:
                page.click('#btn-layers')
                page.wait_for_selector('.sheet .panelbody')
            return '.sheet .panelbody'

        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        close_sheets()
        gl = guides()
        assert len(gl) >= 2, gl
        shown0 = page.evaluate("planner.mapview.debug().guides")
        for k, g in enumerate(gl[:2]):
            page.evaluate("id => { planner.guides.guideSheet(id); }", g['id'])
            page.click('.choice[data-key="group"]')
            if k == 0:
                page.click('.choice[data-key="+new"]')
                page.fill('#name-input', 'North field')
                page.click('#name-save')
            else:
                page.click('.choice[data-key="=North field"]')
            page.wait_for_function("k => planner.store.get().ws.guides[k].group === 'North field'", arg=k)
        P = panel()
        page.wait_for_selector(f'{P} [data-guide-group="North field"]')
        assert '2 lines' in page.inner_text(f'{P} [data-guide-group="North field"]')
        # one line is hidden on its own and shown again; the group gets a colour; everything goes off and on with one button
        page.click(f'{P} [data-guide="{gl[0]["id"]}"] [data-act="l-toggle"]')
        page.wait_for_function("n => planner.mapview.debug().guides === n - 1", arg=shown0)
        P = panel()
        page.click(f'{P} [data-guide="{gl[0]["id"]}"] [data-act="l-toggle"]')
        page.wait_for_function("n => planner.mapview.debug().guides === n", arg=shown0)
        P = panel()
        page.click(f'{P} [data-guide-group="North field"] [data-act="lg-menu"] >> nth=0')
        page.click('.choice[data-key="colour"]')
        page.click('#colour-pop [data-colour="#257de0"]')
        page.wait_for_function("planner.store.get().ws.guideColors['North field'] === '#257de0'")
        P = panel()
        page.click(f'{P} [data-act="lg-all"]')
        page.wait_for_function("planner.mapview.debug().guides === 0")
        P = panel()
        page.click(f'{P} [data-act="lg-all"]')
        page.wait_for_function("n => planner.mapview.debug().guides === n", arg=shown0)
        P = panel()
        page.wait_for_timeout(300)
        shot(page, f'trial-guide-groups-{device}')
        page.click(f'{P} [data-guide-group="North field"] [data-act="lg-toggle"]')
        page.wait_for_function("n => planner.mapview.debug().guides === n - 2", arg=shown0)
        assert page.locator(f'{P} [data-guide="{gl[0]["id"]}"]').count() == 0, 'the lines of a hidden group are not listed'
        assert 'hidden' in page.inner_text(f'{P} [data-guide-group="North field"]')
        page.click(f'{P} [data-guide-group="North field"] [data-act="lg-toggle"]')
        page.wait_for_function("n => planner.mapview.debug().guides === n", arg=shown0)
        close_sheets()

        # the anchor corner: named by another corner the trial does not move; a wider design then grows away from it
        def ring(i):
            return page.evaluate("([id, i]) => planner.shapes()[id][0].features.at(i).coords", [fid, i])
        first0, last0 = ring(0), ring(-1)
        page.evaluate("id => { planner.trials.trialMenu(id); }", fid)
        page.click('.choice[data-key="anchor"]')
        page.click('.choice[data-key="tr"]')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.corner === 'tr'", arg=fid)
        assert all(abs(a - b) < 0.002 for p, q in zip(first0, ring(0)) for a, b in zip(p, q)), 'the trial stays where it is'
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        close_sheets()

        # a copy in the same season gets "copy" after its name and lies on the same place; a season is copied whole
        n_fields = len(field_ids(page))
        page.evaluate("id => { planner.trials.trialMenu(id); }", fid)
        page.click('.choice[data-key="copy"]')
        page.click('.choice >> nth=0')
        page.wait_for_function("n => Object.keys(planner.store.get().ws.fields).length === n + 1", arg=n_fields)
        copy = page.evaluate("id => { const ws = planner.store.get().ws, f = Object.values(ws.fields).find(x => x.name === ws.fields[id].name + ' copy'); return f && { id: f.id, corner: f.trial.record.corner, versions: f.trial.versions.length, final: f.trial.record.final }; }", fid)
        assert copy and copy['corner'] == 'tr' and copy['versions'] == 1 and not copy['final'], copy
        assert page.evaluate("([a, b]) => JSON.stringify(planner.shapes()[a][0].features[3].coords) === JSON.stringify(planner.shapes()[b][0].features[3].coords)", [fid, copy['id']])
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        close_sheets()
        gid = page.evaluate("planner.store.get().ws.groups[0].id")
        n_in = page.evaluate("planner.store.get().ws.groups[0].fields.length")
        P = panel()
        page.click(f'{P} .prow[data-group="{gid}"] [data-act="g-menu"] >> nth=-1')
        page.click('.choice[data-key="copy"]')
        page.click('.choice[data-key="+new"]')
        page.fill('#name-input', 'Season 2028')
        page.click('#name-save')
        page.wait_for_function("planner.store.get().ws.groups.some(g => g.name === 'Season 2028')")
        assert page.evaluate("planner.store.get().ws.groups.find(g => g.name === 'Season 2028').fields.length") == n_in
        page.wait_for_timeout(400)
        close_sheets()
        P = panel()
        shot(page, f'trial-copied-season-{device}')
        # the copies survive a reload
        page.reload()
        page.wait_for_function("window.planner && planner.store.get().ready && planner.store.get().ws.groups.some(g => g.name === 'Season 2028')")
        assert page.evaluate("planner.store.get().ws.guides[0].group") == 'North field'
        ctx.close()

finish('trials', errors)
sys.exit(0)
