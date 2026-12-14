"""Trial builder: design, place, position, undo, history, final, bin, reload."""
import sys

from common import DEVICES, browser, finish, open_page, server, shot, stand_in_tiles

errors = []
TRACE = '-v' in sys.argv


def field_ids(page):
    return page.evaluate("Object.values(planner.store.get().ws.fields).filter(f => f.trial).map(f => f.id)")


def record(page, fid):
    return page.evaluate("id => planner.store.get().ws.fields[id].trial.record", fid)


with server() as base, browser() as b:
    for device in DEVICES:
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
        r0 = record(page, fid)
        assert r0['method'] == 'trial/1' and r0['bearing_udeg'] == 90000000 and isinstance(r0['origin_e_mm'], int)
        stored = page.evaluate("""async () => { const db = await new Promise(r => { const q = indexedDB.open('pheno-planner'); q.onsuccess = () => r(q.result); });
            return await new Promise(r => { const q = db.transaction('fields').objectStore('fields').getAll(); q.onsuccess = () => r(q.result.length); }); }""")
        assert stored == 0, 'no plot shapes are stored for a trial'

        print('the position sheet opened: type an easting, turn around a corner, undo', flush=True) if TRACE else None
        # the position sheet opened: type an easting, turn around a corner, undo
        page.wait_for_selector('#pos-e')
        page.wait_for_timeout(400)
        shot(page, f'trial-placed-{device}')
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
        page.click('.sheet [aria-label="Close"]')

        print('final: frozen until reopened with a note', flush=True) if TRACE else None
        # final: frozen until reopened with a note
        page.evaluate("id => { planner.trials.trialMenu(id); }", fid)
        page.click('.choice[data-key="final"]')
        page.wait_for_function("id => planner.store.get().ws.fields[id].trial.record.final === true", arg=fid)
        page.evaluate("id => { planner.trials.positionSheet(id); }", fid)
        assert page.is_visible('#pos-final') and page.is_disabled('#pos-e')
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
        page.click('#tb-place')
        page.click('.choice:not([data-key="+new"])')      # into the season that is there
        page.wait_for_function("Object.values(planner.store.get().ws.fields).filter(f => f.trial).length === 2")
        fid2 = [f for f in field_ids(page) if f != fid][0]
        page.wait_for_selector('#pos-e')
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
        ctx.close()

finish('trials', errors)
sys.exit(0)
