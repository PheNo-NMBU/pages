"""Selecting shapes of one layer and changing them: the lock, moving, deleting, other layers, the table, a read-only view."""
import os

from common import browser, finish, open_page, sample_file, server, shot, stand_in_tiles

errors = []
sample = sample_file()
DEBUG = "window.planner.mapview.debug()"
SEL = "(() => { const s = window.planner.edit.selection(); return s ? s.rows : []; })()"
EDITING = "(() => { const e = window.planner.edit.editing(); return e ? `${e.fieldId}:${e.n}` : null; })()"


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(60)


def no_toasts(page):
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")


def at(page, fid, n, i):
    """The middle of a shape on the screen."""
    return page.evaluate("""([id, n, i]) => { const c = window.planner.shapes()[id][n].features[i].coords, m = [c.reduce((a, p) => a + p[0], 0) / c.length, c.reduce((a, p) => a + p[1], 0) / c.length],
        px = window.planner.mapview.pixelOf(m), r = document.querySelector('#map').getBoundingClientRect(); return [r.left + px[0], r.top + px[1]]; }""", [fid, n, i])


def first_point(page, fid, n, i):
    return page.evaluate("([id, n, i]) => window.planner.shapes()[id][n].features[i].coords[0].slice(0, 2)", [fid, n, i])


def last_lines(page, k=1):
    """The newest lines of the history."""
    return page.evaluate("k => window.planner.store.get().ws.log.slice(-k).map(e => e.what)", k)


def count(page, fid, n):
    return page.evaluate("([id, n]) => window.planner.shapes()[id][n].features.length", [fid, n])


with server() as url, browser() as b:
    for device in os.environ.get('ONLY', 'phone tablet desktop').split():
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
        page.goto(url + 'planner/')
        page.wait_for_selector('#empty:not([hidden])')
        page.set_input_files('#file-layers', sample)
        page.wait_for_function(f"{DEBUG}.vectors.length === 10")
        close_sheets(page)
        no_toasts(page)
        # two fields with plots (layer 0) and AB lines (layer 1)
        fa, fb = page.evaluate("Object.values(window.planner.store.get().ws.fields).filter(f => f.layers.length > 1 && f.layers[0].kind === 'plots').slice(0, 2).map(f => f.id)")
        name_a = page.evaluate("id => window.planner.store.get().ws.fields[id].name", fa)
        page.evaluate("id => window.planner.mapview.fit(window.planner.mapview.fieldExtent(id), false)", fa)
        page.wait_for_timeout(500)
        n0 = count(page, fa, 0)

        # --- selecting: a tap selects one shape, Ctrl adds and takes out; nothing is open for changes ---
        page.mouse.click(*at(page, fa, 0, 3))
        page.wait_for_function(f"{DEBUG}.picked === 1")
        assert page.evaluate(SEL) == [3] and page.evaluate(EDITING) is None and page.is_hidden('#editbar')
        page.keyboard.down('Control'); page.mouse.click(*at(page, fa, 0, 4)); page.keyboard.up('Control')
        page.wait_for_function(f"{DEBUG}.picked === 2")
        assert page.evaluate(SEL) == [3, 4]
        page.keyboard.down('Control'); page.mouse.click(*at(page, fa, 0, 3)); page.keyboard.up('Control')
        page.wait_for_function(f"{DEBUG}.picked === 1")
        assert page.evaluate(SEL) == [4]
        # dragging a selected shape does nothing while its layer is locked (the map moves instead)
        before = first_point(page, fa, 0, 4)
        x, y = at(page, fa, 0, 4)
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 30, y + 10, steps=4); page.mouse.up()
        page.wait_for_timeout(300)
        assert first_point(page, fa, 0, 4) == before, 'a locked layer does not move'
        page.evaluate("id => window.planner.mapview.fit(window.planner.mapview.fieldExtent(id), false)", fa)
        page.wait_for_timeout(400)

        # --- a right click on a shape: the menu of the selected shapes, not of the layer ---
        page.mouse.click(*at(page, fa, 0, 4), button='right')
        page.wait_for_selector('[data-key="delete"]')
        menu = page.locator('#ctx-menu, .sheet').last
        assert '1 area' in (menu.get_attribute('aria-label') or '') and name_a in (menu.get_attribute('aria-label') or ''), menu.get_attribute('aria-label')
        for key in ('details', 'zoom', 'table', 'copy', 'drag', 'moveby', 'move', 'delete', 'clear', 'layer'):
            assert page.locator(f'[data-key="{key}"]').count() == 1, key
        shot(page, f'{device}-edit-menu')
        page.keyboard.press('Escape')
        page.wait_for_function("!document.querySelector('[data-key=\"delete\"]')")
        assert page.evaluate(SEL) == [4], 'closing the menu keeps the selection'
        # a right click on a shape that is not selected selects it; "Move it on the map" asks before the layer is opened
        page.mouse.click(*at(page, fa, 0, 5), button='right')
        page.wait_for_selector('[data-key="drag"]')
        assert page.evaluate(SEL) == [5]
        page.click('[data-key="drag"]')
        page.wait_for_selector('#confirm-yes')
        text = page.inner_text('.sheet >> nth=-1')
        assert 'Allow changes to' in text and name_a in text and 'locked again' in text and 'not touched' in text, text
        assert page.evaluate(EDITING) is None, 'nothing is open before the user allowed it'
        shot(page, f'{device}-edit-ask')
        page.click('#confirm-yes')
        page.wait_for_selector('#editbar:not([hidden])')
        assert page.evaluate(EDITING) == f'{fa}:0' and page.evaluate(SEL) == [5], 'opening the layer keeps the selection'
        assert page.evaluate(f"{DEBUG}.scope") == f'{fa}:0' and page.evaluate(f"{DEBUG}.movable")
        assert '1 area selected' in page.inner_text('#editbar-text')
        no_toasts(page)

        # --- moving: drag the selected shape; undo brings it back; the layer stays open ---
        before = first_point(page, fa, 0, 5)
        other = first_point(page, fa, 0, 6)
        x, y = at(page, fa, 0, 5)
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 20, y + 5, steps=3); page.mouse.move(x + 40, y + 10, steps=3); page.mouse.up()
        page.wait_for_function("([id, b]) => window.planner.shapes()[id][0].features[5].coords[0][0] !== b[0]", arg=[fa, before])
        after = first_point(page, fa, 0, 5)
        assert after[0] > before[0] and after[1] < before[1], (before, after)
        assert first_point(page, fa, 0, 6) == other, 'only the selected shape moved'
        assert page.evaluate(SEL) == [5] and page.evaluate(f"{DEBUG}.picked") == 1, 'a moved shape stays selected, to move it again'
        assert 'Moved 1 area' in page.inner_text('.toast >> nth=-1')
        shot(page, f'{device}-edit-moved')
        page.click('#edit-undo-move')
        page.wait_for_function("([id, b]) => window.planner.shapes()[id][0].features[5].coords[0][0] === b[0]", arg=[fa, before])
        assert page.evaluate(EDITING) == f'{fa}:0' and page.evaluate(SEL) == [], 'undo keeps the layer open and lets the selection go'
        no_toasts(page)
        # by a distance: 2 m east, 1 m south
        page.mouse.click(*at(page, fa, 0, 5))
        page.wait_for_function(f"{SEL}.length === 1")
        page.click('#edit-moveby')
        page.fill('#mv-east', '2'); page.fill('#mv-north', '-1')
        page.click('#mv-go')
        page.wait_for_function("([id, b]) => Math.abs(window.planner.shapes()[id][0].features[5].coords[0][0] - b[0] - 2) < 1e-6 && Math.abs(window.planner.shapes()[id][0].features[5].coords[0][1] - b[1] + 1) < 1e-6", arg=[fa, before])
        assert '2.24 m' in page.inner_text('.toast >> nth=-1')
        assert last_lines(page) == [f'Moved area 106 of "{name_a}" by 2.24 m'], last_lines(page)
        page.keyboard.press('Control+z')
        page.wait_for_function("([id, b]) => window.planner.shapes()[id][0].features[5].coords[0][0] === b[0]", arg=[fa, before])
        no_toasts(page)

        # --- only the open layer answers: a shape of another layer cannot be picked by mistake ---
        page.evaluate("ids => { const e = ids.map(id => window.planner.mapview.fieldExtent(id)); window.planner.mapview.fit([Math.min(e[0][0], e[1][0]), Math.min(e[0][1], e[1][1]), Math.max(e[0][2], e[1][2]), Math.max(e[0][3], e[1][3])], false); }", [fa, fb])
        page.wait_for_timeout(500)
        page.mouse.click(*at(page, fa, 0, 2))
        page.wait_for_function(f"{SEL}.length === 1")
        page.mouse.click(*at(page, fb, 0, 2))
        page.wait_for_timeout(450)
        assert page.evaluate(SEL) == [] and page.evaluate(EDITING) == f'{fa}:0', 'a tap on another layer selects nothing there'
        assert 'is open for changes' in page.inner_text('.toast >> nth=-1'), 'and a message says why'
        no_toasts(page)
        page.mouse.click(*at(page, fb, 0, 2), button='right')
        page.wait_for_timeout(300)
        assert page.locator('[data-key="delete"]').count() == 0 and page.locator('#add-draw').count() == 0, 'no menu for a shape of another layer'
        page.evaluate("id => window.planner.mapview.fit(window.planner.mapview.fieldExtent(id), false)", fa)
        page.wait_for_timeout(500)

        # --- Shift and drag: a box selects the shapes of the open layer; "Select many" lets taps add ---
        a, c = at(page, fa, 0, 0), at(page, fa, 0, 1)
        lo = [min(a[0], c[0]) - 3, min(a[1], c[1]) - 3]; hi = [max(a[0], c[0]) + 3, max(a[1], c[1]) + 3]
        page.keyboard.down('Shift'); page.mouse.move(*lo); page.mouse.down(); page.mouse.move((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, steps=3); page.mouse.move(*hi, steps=3); page.mouse.up(); page.keyboard.up('Shift')
        page.wait_for_function(f"{SEL}.length >= 2")
        boxed = page.evaluate(SEL)
        assert 0 in boxed and 1 in boxed, boxed
        page.click('#edit-many')
        # the last plot that is not selected and not under the bar (how tall the bar is depends on the fonts of the machine)
        far = next(i for i in range(n0 - 1, 0, -1) if i not in boxed and page.evaluate("([x, y]) => !!document.elementFromPoint(x, y)?.closest('#map') && !document.elementFromPoint(x, y).closest('button')", at(page, fa, 0, i)))
        page.mouse.click(*at(page, fa, 0, far))
        page.wait_for_function(f"{SEL}.length === {len(boxed) + 1}")
        page.click('#edit-many')
        shot(page, f'{device}-edit-box')

        # --- deleting: asks once, takes them out, selects nothing; undo brings them back ---
        page.mouse.click(*at(page, fa, 0, 0))
        page.wait_for_function(f"{SEL}.length === 1")
        page.keyboard.press('Delete')
        page.wait_for_selector('#confirm-yes')
        assert 'Delete 1 area?' in page.inner_text('.sheet >> nth=-1')
        page.click('#confirm-yes')
        page.wait_for_function("([id, n]) => window.planner.shapes()[id][0].features.length === n - 1", arg=[fa, n0])
        assert page.evaluate(SEL) == [] and page.evaluate(f"{DEBUG}.picked") == 0 and page.evaluate(EDITING) == f'{fa}:0'
        assert last_lines(page) == [f'Deleted area 101 from "{name_a}"'], last_lines(page)
        page.keyboard.press('Control+z')
        page.wait_for_function("([id, n]) => window.planner.shapes()[id][0].features.length === n", arg=[fa, n0])
        assert last_lines(page) == [f'Undid: Deleted area 101 from "{name_a}"'], last_lines(page)
        no_toasts(page)

        # --- the table: its ticked rows are the selection on the map, and back; only its layer answers ---
        page.evaluate("id => { window.planner.openTable(id, 0); }", fa)
        page.wait_for_selector('#at-wrap tr[data-row]')
        assert page.evaluate(EDITING) == f'{fa}:0' and page.get_attribute('#at-edit', 'aria-pressed') == 'true', 'the table of the open layer keeps it open'
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.click('#at-wrap tr[data-row="1"] td.at-n input')
        page.wait_for_function(f"{DEBUG}.picked === 2")
        assert page.evaluate(SEL) == [0, 1]
        # the table lies over the lower part of the map: bring the field into what is left of it
        page.evaluate("id => { const mv = window.planner.mapview, t = document.querySelector('.sheet.dock').getBoundingClientRect(), m = document.querySelector('#map').getBoundingClientRect(); mv.fit(mv.fieldExtent(id), false, [0, 0, Math.max(0, m.bottom - t.top), 0]); }", fa)
        page.wait_for_timeout(500)
        page.mouse.click(*at(page, fa, 0, 6))
        page.wait_for_function("document.querySelector('#at-wrap tr[data-row=\"6\"] td.at-n input')?.checked && !document.querySelector('#at-wrap tr[data-row=\"0\"] td.at-n input').checked")
        assert page.evaluate(SEL) == [6] and '1 ticked' in page.inner_text('#at-count')
        page.keyboard.down('Control'); page.mouse.click(*at(page, fa, 0, 7)); page.keyboard.up('Control')
        page.wait_for_function(f"{SEL}.length === 2")
        assert page.evaluate("[...document.querySelectorAll('#at-wrap tr[data-row] td.at-n input:checked')].map(e => e.closest('tr').dataset.row)") == ['6', '7']
        shot(page, f'{device}-edit-table')
        # the ticked rows go to a new layer: the layer is open already, so nothing more is asked; then nothing is ticked
        fields0 = page.evaluate("Object.keys(window.planner.store.get().ws.fields).length")
        page.click('#at-move')
        page.click('.choice[data-key="+new"]')
        page.fill('#name-input', 'Taken out')
        page.click('#name-save')
        page.wait_for_function("n => Object.keys(window.planner.store.get().ws.fields).length === n + 1", arg=fields0)
        assert count(page, fa, 0) == n0 - 2 and page.evaluate(SEL) == [] and 'ticked' not in page.inner_text('#at-count')
        assert page.evaluate("() => { const f = Object.values(window.planner.store.get().ws.fields).find(x => x.name === 'Taken out'); return [f.layers[0].kind, f.layers[0].count]; }") == ['plots', 2]
        assert f'Moved 2 areas from "{name_a}" to "Taken out"' in last_lines(page, 2), last_lines(page, 2)
        # one Undo takes the whole move back: the shapes are in their layer again and the new layer is gone; redo does it again
        page.evaluate("window.planner.undo()")
        page.wait_for_function("([id, n, k]) => window.planner.shapes()[id][0].features.length === n && Object.keys(window.planner.store.get().ws.fields).length === k", arg=[fa, n0, fields0])
        page.evaluate("window.planner.redo()")
        page.wait_for_function("([id, n, k]) => window.planner.shapes()[id][0].features.length === n - 2 && Object.keys(window.planner.store.get().ws.fields).length === k + 1", arg=[fa, n0, fields0])
        # a layer that is locked against changes is not offered as a place to move to, so nothing can get lost on the way
        page.evaluate("id => { const p = window.planner, ws = p.store.get().ws; p.setWs({ ...ws, fields: { ...ws.fields, [id]: { ...ws.fields[id], protected: true } } }, { force: true }); }", fb)
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.click('#at-move')
        page.wait_for_selector('.choice[data-key="+new"]')
        assert page.locator(f'.choice[data-key="{fb}|0"]').count() == 0 and page.locator('.choice[data-key$="|0"]').count() >= 1
        page.keyboard.press('Escape')
        page.evaluate("id => { const p = window.planner, ws = p.store.get().ws; p.setWs({ ...ws, fields: { ...ws.fields, [id]: { ...ws.fields[id], protected: false } } }, { force: true }); }", fb)
        no_toasts(page)

        # --- the table of another layer locks the first one; a change there asks again, and keeps the ticks ---
        page.evaluate("id => { window.planner.openTable(id, 1); }", fb)
        page.wait_for_selector('#at-wrap tr[data-row]')
        page.wait_for_function(f"{EDITING} === null")
        assert page.is_hidden('#editbar') and 'is locked again' in page.inner_text('.toast >> nth=-1')
        assert page.get_attribute('#at-edit', 'aria-pressed') == 'false' and page.evaluate(f"{DEBUG}.scope") == f'{fb}:1'
        no_toasts(page)
        nb = count(page, fb, 1)
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.click('#at-wrap tr[data-row="2"] td.at-n input')
        page.click('#at-wrap tr[data-row="1"] td[data-col="(label)"]')
        page.wait_for_selector('#confirm-yes')
        assert 'Allow changes to' in page.inner_text('.sheet >> nth=-1') and 'change a value' in page.inner_text('.sheet >> nth=-1')
        page.keyboard.press('Escape')
        page.wait_for_function("!document.querySelector('#confirm-yes')")
        assert page.locator('#at-wrap .at-input').count() == 0 and page.evaluate(EDITING) is None, 'not allowed: nothing can be typed'
        assert page.evaluate(SEL) == [0, 2], 'the ticks stay'
        # the switch in the table opens the layer, and the ticks stay
        page.click('#at-edit')
        page.click('#confirm-yes')
        page.wait_for_selector('#editbar:not([hidden])')
        assert page.evaluate(EDITING) == f'{fb}:1' and page.evaluate(SEL) == [0, 2] and page.get_attribute('#at-edit', 'aria-pressed') == 'true'
        page.click('#at-wrap tr[data-row="1"] td[data-col="(label)"]')
        page.wait_for_selector('#at-wrap .at-input')
        page.keyboard.type('Typed'); page.keyboard.press('Enter')
        page.wait_for_function("id => window.planner.shapes()[id][1].features[1].label === 'Typed'", arg=fb)
        # copying asks nothing and leaves the layer as it is; the copies are in the other layer and nothing stays ticked
        page.click('#at-edit')
        page.wait_for_function(f"{EDITING} === null")
        assert page.evaluate(SEL) == [0, 2], 'locking keeps the ticks'
        fields1 = page.evaluate("Object.keys(window.planner.store.get().ws.fields).length")
        page.click('#at-copy')
        page.click('.choice[data-key="+new"]')
        page.fill('#name-input', 'Copied lines')
        page.click('#name-save')
        page.wait_for_function("n => Object.keys(window.planner.store.get().ws.fields).length === n + 1", arg=fields1)
        assert count(page, fb, 1) == nb and page.evaluate(EDITING) is None and page.evaluate(SEL) == []
        # deleting from a locked layer: one question that allows and deletes
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.click('#at-delete')
        page.wait_for_selector('#confirm-yes')
        assert page.inner_text('#confirm-yes') == 'Allow and delete' and 'delete 1 line' in page.inner_text('.sheet >> nth=-1')
        page.click('#confirm-yes')
        page.wait_for_function("([id, n]) => window.planner.shapes()[id][1].features.length === n - 1", arg=[fb, nb])
        assert page.evaluate(EDITING) == f'{fb}:1' and page.evaluate(SEL) == []
        no_toasts(page)

        # --- other work locks the layer again: a tool on the map, and the top bar ---
        page.evaluate("window.planner.draw.start('lines')")
        page.wait_for_function(f"{EDITING} === null")
        assert page.is_hidden('#editbar')
        page.evaluate("window.planner.draw.stop()")
        close_sheets(page)
        page.evaluate("id => { window.planner.edit.toggle(id, 0); }", fa)
        page.click('#confirm-yes')
        page.wait_for_selector('#editbar:not([hidden])')
        page.click('#edit-done')
        page.wait_for_function(f"{EDITING} === null")
        page.evaluate("id => { window.planner.edit.toggle(id, 0); }", fa)
        page.click('#confirm-yes')
        page.wait_for_selector('#editbar:not([hidden])')
        page.dispatch_event('header.top', 'pointerdown')
        page.wait_for_function(f"{EDITING} === null")
        assert 'is locked again' in page.inner_text('.toast >> nth=-1')
        no_toasts(page)
        # a locked season refuses, and says how to unlock
        page.evaluate("id => { const p = window.planner, ws = p.store.get().ws; p.setWs({ ...ws, fields: { ...ws.fields, [id]: { ...ws.fields[id], protected: true } } }, { force: true }); }", fa)
        page.evaluate("id => { window.planner.edit.toggle(id, 0); }", fa)
        page.wait_for_function("document.querySelector('.toast')?.textContent.includes('is locked')")
        assert page.locator('#confirm-yes').count() == 0 and page.evaluate(EDITING) is None
        page.evaluate("id => { const p = window.planner, ws = p.store.get().ws; p.setWs({ ...ws, fields: { ...ws.fields, [id]: { ...ws.fields[id], protected: false } } }, { force: true }); }", fa)
        no_toasts(page)

        # --- a read-only view: nothing that changes a layer is offered anywhere ---
        page.evaluate("id => { window.planner.edit.toggle(id, 0); }", fa)
        page.click('#confirm-yes')
        page.wait_for_selector('#editbar:not([hidden])')
        page.evaluate("window.planner.backup.role = () => 'view'; window.planner.store.set({ picking: false })")
        page.wait_for_function(f"{EDITING} === null")
        assert page.is_hidden('#editbar'), 'a layer open for changes is locked when the view becomes read only'
        page.evaluate("id => { window.planner.openTable(id, 0); }", fa)
        page.wait_for_selector('#at-wrap tr[data-row]')
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.wait_for_function(f"{DEBUG}.picked === 1")
        for sel in ('#at-edit', '#at-add', '#at-move', '#at-copy', '#at-delete', '#at-fill'):
            assert page.is_hidden(sel), f'{sel} shows in a read-only view'
        assert not page.is_hidden('#at-show'), 'looking stays'
        page.click('#at-wrap tr[data-row="1"] td[data-col="(label)"]')
        page.wait_for_timeout(250)
        assert page.locator('#at-wrap .at-input').count() == 0 and page.locator('#confirm-yes').count() == 0
        page.click('#at-wrap .at-col[data-col="ENTRY"]') if page.locator('#at-wrap .at-col[data-col="ENTRY"]').count() else page.click('#at-wrap .at-col >> nth=1')
        page.wait_for_selector('.choice[data-key="values"]')
        for key in ('rename', 'fill', 'remove', 'label', 'colour'):
            assert page.locator(f'.choice[data-key="{key}"]').count() == 0, key
        page.keyboard.press('Escape')
        page.keyboard.press('Delete')
        page.wait_for_timeout(250)
        assert page.locator('#confirm-yes').count() == 0 and count(page, fa, 0) == n0 - 2
        page.mouse.click(*at(page, fa, 0, 3), button='right')
        page.wait_for_selector('[data-key="zoom"]')
        for key in ('copy', 'drag', 'moveby', 'move', 'delete'):
            assert page.locator(f'[data-key="{key}"]').count() == 0, f'{key} is offered in a read-only view'
        shot(page, f'{device}-edit-readonly')
        page.click('[data-key="layer"]')
        page.wait_for_selector('.choice[data-key="export"]')
        for key in ('edit', 'draw', 'totrial', 'colour', 'rename', 'move', 'copy', 'protect', 'remove'):
            assert page.locator(f'.choice[data-key="{key}"]').count() == 0, f'{key} is in the menu of a layer in a read-only view'
        close_sheets(page)
        page.evaluate("id => { window.planner.featureSheet({ fieldId: id, layer: 0, index: 3 }); }", fa)
        page.wait_for_selector('#feature-table')
        for sel in ('#feature-remove', '#feature-move', '#feature-copy', '#feature-colour', '#feature-more', '#feature-offset', '#feature-split', '#feature-merge'):
            assert page.locator(sel).count() == 0, f'{sel} shows in a read-only view'
        assert 'read only' in page.inner_text('#feature-note') and page.locator('#feature-table td.fs-edit').count() == 0
        close_sheets(page)
        assert page.evaluate("id => window.planner.edit.toggle(id, 0)", fa) is False and page.evaluate(EDITING) is None
        ctx.close()

finish('edit', errors)
