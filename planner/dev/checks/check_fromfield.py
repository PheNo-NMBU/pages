"""An imported MiniGIS field (plots and AB lines) opened in the trial builder: from its menu and from New trial, refusals and undo."""
import os

from common import browser, finish, open_page, sample_file, server, shot, stand_in_tiles

errors = []
sample = sample_file()
DEBUG = "window.planner.mapview.debug()"
FIELDS = "Object.values(window.planner.store.get().ws.fields)"


def no_toasts(page):
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(60)


def menu(page, fid):
    """Select a field and open its menu from its bar."""
    page.evaluate("id => window.planner.selectField(id)", fid)
    page.click('#in-more')
    page.wait_for_selector('.sheet .choice')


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
        src = page.evaluate(f"{FIELDS}.find(f => f.layers.length > 1 && f.layers[0].kind === 'plots').id")
        name = page.evaluate("id => window.planner.store.get().ws.fields[id].name", src)
        before = page.evaluate("id => JSON.stringify(window.planner.shapes()[id])", src)
        total = page.evaluate(f"{FIELDS}.length")

        # what was found is shown first, and Cancel changes nothing
        menu(page, src)
        page.click('.choice[data-key="totrial"]')
        page.wait_for_selector('#ft-found')
        text = page.inner_text('#ft-found')
        assert 'Every plot comes out at the same place' in text and 'AB lines come out on the same line' in text and 'ENTRY' in text, text
        if device != 'tablet':
            shot(page, f'fromfield-found-{device}')
        close_sheets(page)
        assert page.evaluate(f"{FIELDS}.length") == total

        # Make: the trial lies beside the field in the list, the field is switched off and keeps its shapes, the builder is open
        menu(page, src)
        page.click('.choice[data-key="totrial"]')
        page.click('#ft-make')
        page.wait_for_selector('#tb-place')
        new = page.evaluate(f"{FIELDS}.find(f => f.trial).id")
        assert page.evaluate("id => window.planner.store.get().ws.fields[id].name", new) == f'{name} trial'
        assert page.evaluate("([a, b]) => { const g = window.planner.store.get().ws.groups.find(x => x.fields.includes(a)); return g.fields.indexOf(b) - g.fields.indexOf(a); }", [src, new]) == 1
        assert page.evaluate("id => window.planner.store.get().ws.fields[id].visible", src) is False
        assert page.evaluate("id => JSON.stringify(window.planner.shapes()[id])", src) == before
        # its plots lie where the imported ones do, with their numbers and columns
        far = page.evaluate("""([a, b]) => { const A = window.planner.shapes()[a][0].features, B = window.planner.shapes()[b][0].features, mid = c => [0, 1].map(k => c.slice(0, 4).reduce((s, p) => s + p[k], 0) / 4);
            return Math.max(...A.map(f => { const g = B.find(x => x.label === f.label), p = mid(f.coords), q = mid(g.coords); return g.attrs.ENTRY === f.attrs.ENTRY ? Math.hypot(p[0] - q[0], p[1] - q[1]) : 99; })); }""", [src, new])
        assert far < 0.002, far
        no_toasts(page)
        if device != 'tablet':
            shot(page, f'fromfield-builder-{device}')
        # the sizes are open for typing: one row more, wider plots, and the trial follows
        rows = int(page.input_value('#tb-rows'))
        assert page.is_enabled('#tb-width') and page.input_value('#tb-width') == '2'
        page.fill('#tb-rows', str(rows + 1))
        page.fill('#tb-width', '2.2')
        page.click('#tb-place')
        page.wait_for_function("id => window.planner.store.get().ws.fields[id].trial.versions.length === 2", arg=new)
        assert page.evaluate("id => window.planner.store.get().ws.fields[id].trial.design.pattern.rows", new) == rows + 1
        close_sheets(page)

        # New trial offers the imported fields too, and a second trial of the same field gets a name of its own
        no_toasts(page)
        page.evaluate("window.planner.trials.openBuilder()")
        page.locator('#tb-from-field:visible, #tb-from-field-small:visible').click()
        page.click(f'.choice[data-key="{src}"]')
        page.click('#ft-make')
        page.wait_for_selector('#tb-place')
        assert page.evaluate(f"{FIELDS}.some(f => f.name === '{name} trial 2')")
        close_sheets(page)

        # one undo takes that trial away again
        page.evaluate("document.activeElement?.blur()")
        page.keyboard.press('Control+z')
        page.wait_for_function(f"!{FIELDS}.some(f => f.name === '{name} trial 2')")

        # plots that are not a grid are refused with a reason
        no_toasts(page)
        page.evaluate("id => { window.planner.shapes()[id][0].features[5].coords.forEach(p => { p[0] += 0.4; }); }", src)
        menu(page, src)
        page.click('.choice[data-key="totrial"]')
        page.wait_for_selector('#ft-refused')
        assert 'away from where its row and column put it' in page.inner_text('#ft-refused')
        close_sheets(page)
        ctx.close()

finish('fromfield', errors)
