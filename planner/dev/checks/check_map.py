"""Seasons, switches, styling, layer files and the workspace file, at phone, tablet and desktop size."""
import json
import os
import re
import subprocess
import tempfile

from common import ROOT, browser, finish, open_page, sample_file, server, shot, stand_in_tiles, open_settings

errors = []
sample = sample_file()
tmp = tempfile.mkdtemp()
# a longitude / latitude GeoJSON over the sample's first field, and a KML with one outline
geojson = os.path.join(tmp, 'Extra plots.geojson')
json.dump({'type': 'FeatureCollection', 'features': [
    {'type': 'Feature', 'properties': {'name': 'A1', 'yield': 5.5}, 'geometry': {'type': 'Polygon', 'coordinates': [[[10.7790, 59.6615], [10.7794, 59.6615], [10.7794, 59.6617], [10.7790, 59.6617], [10.7790, 59.6615]]]}},
    {'type': 'Feature', 'properties': {'name': 'post'}, 'geometry': {'type': 'Point', 'coordinates': [10.7792, 59.6619]}},
]}, open(geojson, 'w'))
kml = os.path.join(tmp, 'Outline.kml')
open(kml, 'w').write('<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>North</name>'
                     '<ExtendedData><Data name="plots"><value>48</value></Data></ExtendedData><Polygon><outerBoundaryIs><LinearRing>'
                     '<coordinates>10.7785,59.6612 10.7800,59.6612 10.7800,59.6620 10.7785,59.6620 10.7785,59.6612</coordinates>'
                     '</LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>')
bad = os.path.join(tmp, 'notes.geojson')
open(bad, 'w').write('not json at all')

DEBUG = "window.planner.mapview.debug()"
vis = lambda page, kind: page.evaluate(f"{DEBUG}.vectors.filter(v => v.kind === '{kind}' && v.visible).length")



def measure_btn(page, sel):
    """The three measure tools sit in the Measure flyout: open it first when it is shut."""
    if not page.is_visible(sel):
        page.click('#btn-measure')
        page.wait_for_selector(sel, state='visible')
    page.click(sel)

def reveal(page, sel):
    """Bring a row of the layer list into view below the heads that stay at the top (Playwright's own scroll may leave it under them)."""
    page.eval_on_selector(sel, 'el => el.scrollIntoView({ block: "start" })')


def panel(page, device):
    """The layer list: beside the map on wide screens, in a sheet on narrow ones."""
    if device == 'desktop' or device == 'tablet':
        return '#panel'
    if page.locator('.sheet .panelbody').count() == 0:
        page.click('#btn-layers')
        page.wait_for_selector('.sheet .panelbody')
    return '.sheet .panelbody'


def tab(page, P, key):
    """The side panel has three tabs: layers, images and map."""
    if page.get_attribute(f'{P} #ptab-{key}', 'aria-selected') != 'true':
        page.click(f'{P} #ptab-{key}')
        page.wait_for_selector(f'{P} #ptab-{key}[aria-selected="true"]')


def filters(page, P):
    """Where to search and the categories are behind the Filter button."""
    tab(page, P, 'layers')
    if not page.is_visible(f'{P} #p-filters'):
        page.click(f'{P} #p-filter')
        page.wait_for_selector(f'{P} #p-filters')


def allow(page):
    """A change to a layer's shapes or values first asks to open that layer for changes: say yes."""
    page.wait_for_selector('.sheet:has(#confirm-yes)')
    assert 'Allow changes to' in page.inner_text('.sheet:has(#confirm-yes)'), page.inner_text('.sheet:has(#confirm-yes)')
    page.click('#confirm-yes')
    page.wait_for_function("![...document.querySelectorAll('.sheet')].some(s => s.querySelector('#confirm-yes') && s.textContent.includes('Allow changes to'))")


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(60)


with server() as url, browser() as b:
    for device in ('phone', 'tablet', 'desktop'):
        tiles = []
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx, tiles)
        page.goto(url + 'planner/')
        page.wait_for_selector('#empty:not([hidden])')
        shot(page, f'{device}-empty')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'page scrolls sideways'

        # a MiniGIS project becomes one season with its fields
        page.set_input_files('#file-layers', sample)
        page.wait_for_function(f"{DEBUG}.vectors.length === 10")
        assert page.is_hidden('#empty')
        assert page.evaluate(f"{DEBUG}.zone") == 25832
        P = panel(page, device)
        assert page.inner_text(f'{P} .prow[data-group] .pname') == 'Demo trials 2026'
        assert page.inner_text(f'{P} #psum > span:first-child') == '1 of 1 season'
        assert page.locator(f'{P} .prow[data-field]').count() == 6
        assert '48 plots, 12 AB lines' in page.inner_text(f'{P} .prow[data-field] >> nth=0')
        page.wait_for_timeout(500)
        shot(page, f'{device}-season')

        # switches: one layer type, one field, the whole season
        assert vis(page, 'ab') == 4 and vis(page, 'plots') == 4
        page.click(f'{P} [data-act="st-toggle"][data-type="ab"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.kind === 'ab' && v.visible).length === 0")
        assert vis(page, 'plots') == 4
        page.click(f'{P} .prow[data-field] >> nth=0 >> [data-act="f-toggle"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.kind === 'plots' && v.visible).length === 3")
        page.click(f'{P} [data-act="g-toggle"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.visible).length === 0")
        assert page.inner_text(f'{P} #psum > span:first-child') == '0 of 1 season'
        page.click(f'{P} [data-act="g-toggle"]')
        page.click(f'{P} .prow[data-field] >> nth=0 >> [data-act="f-toggle"]')
        page.click(f'{P} [data-act="st-toggle"][data-type="ab"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.visible).length === 10")

        # a second season; a layer file asks which season; a KML and a broken file
        page.click(f'{P} [data-act="new-group"]')
        page.fill('#name-input', 'Season 2025')
        page.click('#name-save')
        page.wait_for_function("window.planner.store.get().ws.groups.length === 2")
        close_sheets(page)
        # search: everywhere, only what is shown, or one season
        P = panel(page, device)
        filters(page, P)
        page.click(f'{P} [data-act="search-scope"][data-id="shown"]')
        page.wait_for_selector(f'{P} [data-act="search-scope"][data-id="shown"][aria-pressed="true"]')
        page.select_option(f'{P} #p-search-season', index=1)
        page.wait_for_function("window.planner.store.get().searchScope !== 'all' && window.planner.store.get().searchScope !== 'shown'")
        page.click(f'{P} [data-act="search-scope"][data-id="all"]')
        page.wait_for_function("window.planner.store.get().searchScope === 'all'")
        page.click(f'{P} #p-filter')           # closes the filters again
        page.wait_for_selector(f'{P} #p-filters', state='detached')
        # the layer types are one row for every season together, not a row in each season
        P = panel(page, device)
        assert page.locator(f'{P} #season-types').count() == 1 and page.locator(f'{P} [data-act="t-toggle"]').count() == 0
        page.click(f'{P} #season-types [data-type="plots"]')
        page.wait_for_function("window.planner.store.get().ws.groups.filter(g => !g.permanent).every(g => g.types.plots === false)")
        page.click(f'{P} #season-types [data-type="plots"]')
        page.wait_for_function("window.planner.store.get().ws.groups.filter(g => !g.permanent).every(g => g.types.plots === true)")
        # layer names on the map: a click selects the layer, a double click opens its menu; the choice is kept
        page.click(f'{P} #names-toggle')
        page.wait_for_function("window.planner.store.get().fieldNames === true")
        close_sheets(page)
        page.evaluate("window.planner.mapview.fit(window.planner.mapview.allExtent(), false)")
        page.wait_for_selector('#field-names .fieldname', timeout=8000)
        fid = page.get_attribute('#field-names .fieldname', 'data-id')
        page.click('#field-names .fieldname')
        page.wait_for_function(f"window.planner.store.get().selField === '{fid}'")
        shot(page, f'{device}-layer-names')
        close_sheets(page)
        page.dblclick(f'#field-names .fieldname[data-id="{fid}"]')
        page.wait_for_selector('.sheet .choice >> text=Details')
        close_sheets(page)
        # turning a layer on in a hidden season shows the season too
        P = panel(page, device)
        g0, f0 = page.evaluate("(() => { const ws = window.planner.store.get().ws, g = ws.groups.find(g => g.fields.length); return [g.id, g.fields[0]]; })()")
        page.evaluate(f"(() => {{ const M = window.planner.M; let ws = window.planner.store.get().ws; ws = M.toggleGroup(M.toggleField(ws, '{f0}', false), '{g0}', false); window.planner.setWs(ws); window.planner.store.set({{ expanded: new Set([...window.planner.store.get().expanded, '{g0}']) }}); }})()")
        page.click(f'{P} [data-act="f-toggle"][data-id="{f0}"]')
        page.wait_for_function(f"(() => {{ const ws = window.planner.store.get().ws; return ws.fields['{f0}'].visible && ws.groups.find(g => g.id === '{g0}').visible; }})()")
        page.click(f'{P} #names-toggle')
        page.wait_for_function("window.planner.store.get().fieldNames === false && document.getElementById('field-names').hidden")
        page.set_input_files('#file-layers', geojson)
        page.wait_for_selector('.sheet .choice')
        assert page.locator('.sheet .choice').count() == 3   # new season, and the two that exist
        page.click('.sheet .choice >> text=Season 2025')
        page.wait_for_function(f"{DEBUG}.vectors.length === 12")
        page.set_input_files('#file-layers', kml)
        page.wait_for_selector('.sheet .choice')
        page.click('.sheet .choice >> text=Season 2025')
        page.wait_for_function(f"{DEBUG}.vectors.length === 13")
        page.set_input_files('#file-layers', bad)
        page.wait_for_selector('.toast.bad')
        assert 'not valid GeoJSON' in page.inner_text('.toast.bad')
        page.click('.toast.bad .iconbtn')
        ws = page.evaluate("window.planner.store.get().ws")
        g2 = ws['groups'][1]
        assert [ws['fields'][f]['name'] for f in g2['fields']] == ['Extra plots', 'Outline']
        assert ws['fields'][g2['fields'][0]]['epsg'] == 4326
        # the longitude / latitude plot is drawn where the projection code (unit-tested apart) puts it
        ex = page.evaluate(f"window.planner.mapview.fieldExtent('{g2['fields'][0]}')")
        want = json.loads(subprocess.run(['node', '-e', "import('./mgis2x/utm.js').then(m => console.log(JSON.stringify([Math.min(m.lonLatToUtm(10.7790, 59.6615, 32)[0], m.lonLatToUtm(10.7790, 59.6617, 32)[0]), m.lonLatToUtm(10.7790, 59.6615, 32)[1]])))"],
                                         cwd=ROOT, capture_output=True, text=True, check=True).stdout)
        assert abs(ex[0] - want[0]) < 0.01 and abs(ex[1] - want[1]) < 0.01, (ex, want)

        # colours differ between seasons; styling: separate colours, fill off, opacity, shape, labels
        colours = [g['style']['color'] for g in ws['groups']]
        assert colours[0] != colours[1]
        P = panel(page, device)
        page.click(f'{P} .prow[data-group] >> nth=1 >> [data-act="g-style"]')
        page.wait_for_selector('#style-preview')
        page.click('.sheet [data-key="separate"]')
        page.click('.sheet [aria-label="Plot colour"] [data-colour="#c2185b"]')
        page.click('.sheet [aria-label="Line colour"] [data-colour="#1565c0"]')
        page.click('.sheet [aria-label="Point colour"] [data-colour="#f9a825"]')
        page.click('.sheet [data-key="square"]')
        page.evaluate("(() => { const e = document.querySelector('#polygon-opacity'); e.value = 60; e.dispatchEvent(new Event('change', { bubbles: true })); })()")
        st = page.evaluate("window.planner.store.get().ws.groups[1].style")
        assert (st['mode'], st['polygon']['color'], st['line']['color'], st['point']['color'], st['point']['shape'], st['polygon']['opacity']) == ('separate', '#c2185b', '#1565c0', '#f9a825', 'square', 60), st
        assert 'rgba(194, 24, 91, 0.6)' in page.inner_html('#style-preview')
        shot(page, f'{device}-style')
        page.click('#polygon-fill')
        page.wait_for_function("window.planner.store.get().ws.groups[1].style.polygon.fill === false")
        assert page.locator('#polygon-opacity').count() == 0
        assert 'fill="none"' in page.inner_html('#style-preview')
        page.click('#label-source')
        assert page.locator('.choice >> text=Column yield').count() == 1
        page.click('.choice >> text=Column name')
        page.wait_for_function("window.planner.store.get().ws.groups[1].style.label.source === 'attr:name'")
        assert page.evaluate("window.planner.store.get().ws.groups[0].style.mode") == 'one', 'the other season is untouched'
        # line types for outlines, lines and AB lines; AB lines get a colour apart from the plots, or a chosen one
        G1 = "window.planner.store.get().ws.groups[1].style"
        assert page.get_attribute('#ab-dash [aria-checked="true"]', 'data-key') == 'dashed' and page.locator('#ab-dash .lsample svg line').count() >= 7 and page.get_attribute('#ab-auto', 'aria-pressed') == 'true'
        ab_stroke = page.get_attribute('#style-preview-ab', 'stroke')
        assert ab_stroke.lower() != '#c2185b' and 'stroke-dasharray' in page.evaluate("document.querySelector('#style-preview-ab').outerHTML")
        page.click('#polygon-dash [data-key="dotted"]')
        page.wait_for_function(f"{G1}.polygon.dash === 'dotted'")
        assert 'stroke-linecap="round"' in page.inner_html('#style-preview')
        page.click('#line-dash [data-key="dashdot"]')
        page.wait_for_function(f"{G1}.line.dash === 'dashdot'")
        page.click('#ab-dash [data-key="long"]')
        page.wait_for_function(f"{G1}.ab.dash === 'long'")
        page.click('#ab-auto')
        page.wait_for_selector('.sheet [aria-label="AB line colour"]')
        page.click('.sheet [aria-label="AB line colour"] [data-colour="#1565c0"]')
        page.wait_for_function(f"{G1}.ab.color === '#1565c0'")
        assert page.get_attribute('#style-preview-ab', 'stroke') == '#1565c0'
        page.wait_for_timeout(300)
        shot(page, f'{device}-style-lines')
        # the same line types in every season; colours stay
        page.click('#style-lines-all')
        page.wait_for_function("window.planner.store.get().ws.groups[0].style.polygon.dash === 'dotted'")
        g0 = page.evaluate("window.planner.store.get().ws.groups[0].style")
        assert g0['ab']['dash'] == 'long' and g0['line']['dash'] == 'dashdot' and g0['color'] == colours[0] and g0['ab']['color'] == '', g0
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # presets: save this look, it is in the workspace; reset; apply it again keeping the colours; a built-in one; remove
        page.click('#style-presets')
        page.click('.choice[data-key="save"]')
        page.fill('#name-input', 'Dotted map')
        page.keyboard.press('Enter')
        page.wait_for_function("(window.planner.store.get().ws.stylePresets || []).some(p => p.name === 'Dotted map')")
        page.click('#style-reset')
        page.wait_for_function(f"{G1}.polygon.dash === 'solid' && {G1}.mode === 'one' && {G1}.polygon.fill === true && {G1}.label.source === 'label'")
        assert page.evaluate(f"{G1}.color") == colours[1], 'a reset keeps the colour of the season'
        page.click('#style-presets')
        shot(page, f'{device}-style-presets')
        page.click('.choice >> text=Dotted map')
        page.click('.choice[data-key="all"]')
        page.wait_for_function(f"{G1}.polygon.dash === 'dotted' && {G1}.mode === 'separate' && {G1}.ab.color === '#1565c0' && {G1}.label.source === 'attr:name' && {G1}.polygon.fill === false")
        page.click('#style-preset-row [data-preset="builtin:outline"]')      # the presets sit in plain sight at the top
        page.wait_for_function(f"{G1}.polygon.width === 3 && {G1}.polygon.fill === false && {G1}.polygon.dash === 'solid'")
        page.click('#style-presets')
        page.click('.choice >> text=Dotted map')
        page.click('.choice[data-key="all"]')
        page.wait_for_function(f"{G1}.polygon.dash === 'dotted'")
        assert 'stylePresets' in page.evaluate("window.planner.M.serializeWorkspace(window.planner.store.get().ws, {})") if page.evaluate("!!window.planner.M") else True
        page.click('#style-presets')
        page.click('.choice[data-key="remove"]')
        page.click('.choice >> text=Dotted map')
        page.wait_for_function("!window.planner.store.get().ws.stylePresets")
        # back to what the checks below expect
        page.evaluate("window.planner.setWs((() => { const ws = structuredClone(window.planner.store.get().ws); for (const g of ws.groups) { g.style.polygon.dash = 'solid'; g.style.line.dash = 'solid'; g.style.ab = { color: '', width: 2, dash: 'dashed' }; } return ws; })(), { style: true })") if page.evaluate("!!window.planner.setWs") else None
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        close_sheets(page)

        # manage seasons: rename, reorder, move a field, remove with a confirmation that names what goes
        P = panel(page, device)
        page.click(f'{P} .prow[data-group] >> nth=1 >> [data-act="g-menu"]')
        page.click('.choice[data-key="rename"]')
        page.fill('#name-input', 'Old trials')
        page.click('#name-save')
        page.wait_for_function("window.planner.store.get().ws.groups[1].name === 'Old trials'")
        page.click(f'{P} .prow[data-group] >> nth=1 >> [data-act="g-menu"]')
        page.click('.choice[data-key="up"]')
        page.wait_for_function("window.planner.store.get().ws.groups[0].name === 'Old trials'")
        z = page.evaluate(f"{DEBUG}.vectors.map(v => v.z)")
        assert max(z) >= 1020, 'the first season draws on top'
        page.click(f'{P} .prow[data-group] >> nth=1 >> [data-act="g-expand"]') if page.locator(f'{P} .prow[data-field] >> text=Sign posts').count() == 0 else None
        page.click(f'{P} .prow[data-field]:has-text("Sign posts") [data-act="f-menu"]')
        page.click('.choice[data-key="move"]')
        page.click('.choice >> text=Old trials')
        page.wait_for_function("window.planner.store.get().ws.groups[0].fields.length === 3")
        page.click(f'{P} .prow[data-field]:has-text("Outline") [data-act="f-menu"]')
        page.click('.choice[data-key="remove"]')
        assert 'not touched' in page.inner_text('.sheet >> nth=-1')
        page.click('#confirm-yes')
        page.wait_for_function("window.planner.store.get().ws.groups[0].fields.length === 2")
        page.wait_for_function(f"{DEBUG}.vectors.length === 12")
        close_sheets(page)

        # tapping a plot shows its attributes; nothing can be edited
        page.evaluate("window.planner.mapview.fit(window.planner.mapview.fieldExtent(window.planner.store.get().ws.groups[1].fields[2]), false)")
        page.wait_for_timeout(500)
        box = page.locator('#map').bounding_box()
        px = page.evaluate("""(() => { const p = window.planner, ws = p.store.get().ws, id = ws.groups[1].fields[2];
            const c = p.shapes()[id][0].features[5].coords; const mid = [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2];
            return p.mapview.map.getPixelFromCoordinate(mid); })()""")
        # one click selects the plot and its layer (marked in the list, its season at the top); a double click opens it
        fid2 = page.evaluate("window.planner.store.get().ws.groups[1].fields[2]")
        page.mouse.click(box['x'] + px[0], box['y'] + px[1])
        page.wait_for_function(f"window.planner.store.get().selField === '{fid2}' && window.planner.mapview.debug().picked === 1")
        page.wait_for_timeout(400)
        assert page.locator('.sheet').count() == 0, 'one click opens nothing'
        if device != 'phone':
            seen = page.evaluate("""id => { const box = document.querySelector('#panel'), row = box.querySelector(`.prow.sel[data-field="${id}"]`), b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
                const head = box.querySelector(`.prow[data-group="${window.planner.store.get().ws.groups[1].id}"]`).getBoundingClientRect();
                return [r.top >= b.top && r.bottom <= b.bottom, Math.abs(head.top - b.top) < 4 || head.top >= b.top]; }""", fid2)
            assert all(seen), seen
        shot(page, f'{device}-selected')
        page.mouse.click(box['x'] + 5, box['y'] + box['height'] - 60)      # empty map: the selection goes
        page.wait_for_function("!window.planner.store.get().selField && window.planner.mapview.debug().picked === 0")
        page.mouse.dblclick(box['x'] + px[0], box['y'] + px[1])
        page.wait_for_selector('#feature-table')
        assert 'ENTRY' in page.inner_text('#feature-table') and 'Click a value to change it' in page.inner_text('.sheet')
        assert 'm²' in page.inner_text('#feature-measure') and 'm around' in page.inner_text('#feature-measure')
        assert page.locator('#feature-move').count() == 1, 'a plot can go to another layer of areas (asks first)'
        page.wait_for_timeout(300)
        shot(page, f'{device}-feature')
        shot(page, f'{device}-plot')
        close_sheets(page)

        # background: none stops every tile request; the choice is remembered
        P = panel(page, device)
        assert len(tiles) > 0, 'background tiles were requested'
        tab(page, P, 'map')
        page.click(f'{P} [data-act="bg"][data-id="none"]')
        page.wait_for_function(f"{DEBUG}.background === false")
        close_sheets(page)
        page.wait_for_timeout(400)
        before = len(tiles)
        page.mouse.move(box['x'] + 200, box['y'] + 200)
        page.mouse.down(); page.mouse.move(box['x'] + 80, box['y'] + 120, steps=5); page.mouse.up()
        page.mouse.wheel(0, 600)
        page.wait_for_timeout(700)
        assert len(tiles) == before, 'tiles requested with the background off'

        # everything is still there after a reload
        page.wait_for_timeout(600)
        page.reload()
        page.wait_for_function(f"{DEBUG}.vectors.length === 12")
        ws2 = page.evaluate("window.planner.store.get().ws")
        assert [g['name'] for g in ws2['groups']] == ['Old trials', 'Demo trials 2026'] and ws2['background'] == 'none'
        assert ws2['groups'][0]['style']['polygon']['color'] == '#c2185b' and ws2['groups'][0]['style']['polygon']['fill'] is False
        page.wait_for_timeout(500)
        shot(page, f'{device}-reloaded')

        # workspace file out, wipe, and in again
        page.click('#btn-add')
        with page.expect_download() as dl:
            page.click('#save-workspace')
        saved = dl.value.path()
        assert json.load(open(saved))['schema'] == 'pheno-planner-workspace'
        P = panel(page, device)
        for _ in range(2):
            page.click(f'{P} .prow[data-group] >> nth=0 >> [data-act="g-menu"]')
            page.click('.choice[data-key="remove"]')
            page.click('#confirm-yes')
            page.wait_for_timeout(150)
        page.wait_for_function("window.planner.store.get().ws.groups.length === 0")
        close_sheets(page)
        page.set_input_files('#file-workspace', saved)
        page.wait_for_function(f"{DEBUG}.vectors.length === 12")
        assert page.evaluate("window.planner.store.get().ws.groups[0].style.point.shape") == 'square'

        # search the layer list, tick what is shown, and act on all of it
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        close_sheets(page)
        P = panel(page, device)
        total = page.evaluate("Object.keys(window.planner.store.get().ws.fields).length")
        page.click(f'{P} #p-search')
        page.keyboard.type('north')
        page.wait_for_function("document.querySelector('#p-count') && /^[1-9]\\d* shown/.test(document.querySelector('#p-count').textContent)")
        assert page.evaluate("document.activeElement.id") == 'p-search', 'typing keeps the caret in the search box'
        shown = page.locator(f'{P} .prow[data-field] .pname').all_inner_texts()
        assert 0 < len(shown) < total and all('north' in n.lower() for n in shown), shown
        page.click(f'{P} [data-act="pick-all"]')
        page.wait_for_function("n => window.planner.store.get().picked.size === n", arg=len(shown))
        # how many are ticked: at the top, and beside each season or group that has ticked layers
        P = panel(page, device)
        assert page.inner_text(f'{P} #p-ticked') == f'{len(shown)} ticked'
        per = page.eval_on_selector_all(f'{P} .ticktag', 'els => els.map(e => Number(e.dataset.ticked))')
        assert per and sum(per) == len(shown), per
        page.click(f'{P} [data-act="bulk"]')
        page.click('.choice[data-key="category"]')
        page.click('.choice[data-key="tractor"]')
        page.wait_for_function("n => Object.values(window.planner.store.get().ws.fields).filter(f => f.category === 'tractor').length === n", arg=len(shown))
        assert page.evaluate("window.planner.store.get().picked.size") == 0, 'layers an action was done with are no longer ticked'
        P = panel(page, device)
        assert page.inner_text(f'{P} #p-ticked') == '0 ticked' and page.locator(f'{P} .ticktag').count() == 0
        # a tick goes when the search hides its layer, and every tick goes when the search ends
        P = panel(page, device)
        page.click(f'{P} [data-act="pick-all"]')
        page.wait_for_function("n => window.planner.store.get().picked.size === n", arg=len(shown))
        page.fill(f'{P} #p-search', 'zzz-nothing')
        page.wait_for_function("window.planner.store.get().picked.size === 0")
        page.fill(f'{P} #p-search', 'north')
        P = panel(page, device)
        page.click(f'{P} [data-act="pick-all"]')
        page.wait_for_function("n => window.planner.store.get().picked.size === n", arg=len(shown))
        page.fill(f'{P} #p-search', '')
        page.wait_for_function("window.planner.store.get().picked.size === 0")
        P = panel(page, device)
        page.fill(f'{P} #p-search', '')
        filters(page, P)
        page.click(f'{P} [data-act="cat-filter"][data-id="tractor"]')
        page.wait_for_function("n => document.querySelectorAll('.prow[data-field]').length >= n", arg=len(shown))
        assert page.locator(f'{P} .prow[data-field]').count() == len(shown), 'the category chip narrows the list'
        assert 'Tractor AB lines' in page.locator(f'{P} .prow[data-field] .psub').first.inner_text()
        page.wait_for_timeout(250)
        shot(page, f'{device}-search-categories')
        page.click(f'{P} [data-act="cat-filter"][data-id="tractor"]')
        # a category of my own
        page.click(f'{P} [data-act="cats-manage"]')
        page.click('.choice[data-key="+new"]')
        page.fill('#name-input', 'Weather stations')
        page.click('#name-save')
        page.click('#colour-pop .swdot[data-colour^="#"] >> nth=0')
        page.wait_for_function("(window.planner.store.get().ws.categories || []).length === 1")
        # moving to another season offers names with that season's year
        P = panel(page, device)
        page.click(f'{P} [data-act="new-group"]')
        page.fill('#name-input', 'Season 2027')
        page.click('#name-save')
        page.wait_for_function("window.planner.store.get().ws.groups.some(g => g.name === 'Season 2027')")
        gid27 = page.evaluate("window.planner.store.get().ws.groups.find(g => g.name === 'Season 2027').id")
        P = panel(page, device)
        page.fill(f'{P} #p-search', 'north')
        P = panel(page, device)
        page.click(f'{P} [data-act="pick-all"]')
        page.wait_for_function("n => window.planner.store.get().picked.size === n", arg=len(shown))
        page.click(f'{P} [data-act="bulk"]')
        page.click('.choice[data-key="move"]')
        page.click(f'.choice[data-key="{gid27}"]')
        page.click('#confirm-yes')
        page.wait_for_function("id => window.planner.store.get().ws.groups.find(g => g.id === id).fields.length > 0", arg=gid27)
        moved = page.evaluate("id => { const ws = window.planner.store.get().ws; return ws.groups.find(g => g.id === id).fields.map(f => ws.fields[f].name); }", gid27)
        assert len(moved) == len(shown) and all(n.startswith('27 ') for n in moved), moved
        assert page.evaluate("window.planner.store.get().picked.size") == 0, 'moved layers are no longer ticked'
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # the ticked fields as field outlines for Google My Maps, with a map of what is written
        P = panel(page, device)
        page.click(f'{P} [data-act="pick-all"]')
        page.wait_for_function("n => window.planner.store.get().picked.size === n", arg=len(shown))
        page.click(f'{P} [data-act="bulk"]')
        page.click('.choice[data-key="export"]')
        page.wait_for_selector('#xp-fields')
        for k, want in (('geojson_utm', False), ('kml', True)):
            if (page.get_attribute(f'#ex-{k}', 'aria-pressed') == 'true') != want:
                page.click(f'#ex-{k}')
        page.click('#xp-bounds [data-key="selected"]')
        page.click('#xp-only')
        page.wait_for_function("n => document.querySelector('#xp-map').dataset.bounds === String(n) && document.querySelector('#xp-map').dataset.plots === '0'", arg=len(shown))
        with page.expect_download() as dl:
            page.click('#ex-go')
        kml_text = open(dl.value.path(), encoding='utf-8').read()
        assert dl.value.suggested_filename.endswith('.kml') and kml_text.count('<Placemark>') == len(shown), dl.value.suggested_filename
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # fields from a file go to a machine: the export map shows their plots and lines over the background of the main map,
        # and ticking a field far down the list does not jump the list back to the top
        gid = page.evaluate("window.planner.store.get().ws.groups.slice().sort((a, b) => b.fields.length - a.fields.length)[0].id")
        page.evaluate("() => { const s = window.planner.store.get(); window.planner.store.set({ ws: { ...s.ws, background: s.backgrounds[0].id } }); }")
        page.evaluate("id => { window.planner.exporter.open(id, { tab: 'machine' }); }", gid)
        page.wait_for_selector('#mc-kind')
        page.wait_for_function("Number(document.querySelector('#xp-map').dataset.plots) > 0")
        assert page.get_attribute('#xp-map', 'data-background'), 'the background of the main map is under the shapes'
        page.click('#mc-kind [data-key="trimble"]')
        page.wait_for_function("Number(document.querySelector('#xp-map').dataset.lines) > 0")
        page.add_style_tag(content='#xp-fields { max-height: 80px !important; }')
        page.evaluate("document.querySelector('#xp-fields').scrollTop = 9999")
        top = page.evaluate("document.querySelector('#xp-fields').scrollTop")
        assert top > 0, 'the list scrolls in this check'
        page.locator('#xp-fields input').last.click()
        page.wait_for_timeout(200)
        assert abs(page.evaluate("document.querySelector('#xp-fields').scrollTop") - top) < 40, 'the list keeps its place'
        page.wait_for_timeout(400)
        shot(page, f'{device}-export-machine-stored')
        with page.expect_download() as dl:
            page.click('#mc-go')
        assert dl.value.suggested_filename.startswith('AgGPS_'), dl.value.suggested_filename
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # ticking needs no search: a tick on the season ticks its layers, and the actions appear
        P = panel(page, device)
        page.fill(f'{P} #p-search', '')
        page.evaluate("window.planner.store.set({ picked: new Set(), query: '', catFilter: new Set() })")
        page.wait_for_function("!document.querySelector('#p-bulk')")
        n_in = page.evaluate("id => window.planner.store.get().ws.groups.find(g => g.id === id).fields.length", gid)
        page.click(f'{P} #p-select')           # tick boxes show after Select
        page.click(f'{P} .prow[data-group="{gid}"] .ptick')
        page.wait_for_function("n => window.planner.store.get().picked.size === n", arg=n_in)
        assert page.locator(f'{P} #p-bulk [data-act="bulk"]').is_enabled()
        page.click(f'{P} [data-act="pick-none"]')
        # a click on the season's name shows all of it; its menu shows or hides every layer, and a right click opens the same menu
        page.evaluate("window.planner.store.set({ expanded: new Set() })")
        page.click(f'{P} .prow[data-group="{gid}"] [data-act="g-zoom"]')
        page.wait_for_function("id => window.planner.store.get().expanded.has(id)", arg=gid)
        P = panel(page, device)
        page.click(f'{P} .prow[data-group="{gid}"]', button='right', position={'x': 150, 'y': 12})
        page.wait_for_selector('#ctx-menu')      # a right click opens a small menu by the row; ⋯ keeps the full sheet
        assert page.locator('.sheet').count() == (1 if device == 'phone' else 0), 'no big sheet for a right click'
        row = page.locator(f'{P} .prow[data-group="{gid}"]').bounding_box()
        pop = page.locator('#ctx-menu').bounding_box()
        # right under or over the row; a menu taller than the room left beside it still covers the row's place
        assert abs(pop['y'] - (row['y'] + row['height'])) < 6 or abs(pop['y'] + pop['height'] - row['y']) < 6 or (pop['y'] <= row['y'] + row['height'] and pop['y'] + pop['height'] >= row['y']), (pop, row)
        assert page.locator('#ctx-menu .ctxhead').count() >= 3 and 'Switches each layer off' in page.get_attribute('#ctx-menu [data-key="hideall"]', 'title')
        shot(page, f'{device}-right-click')
        page.click('#ctx-menu [data-key="hideall"]')
        assert page.locator('#ctx-menu').count() == 0
        page.wait_for_function("id => { const ws = window.planner.store.get().ws, g = ws.groups.find(x => x.id === id); return g.visible && g.fields.every(f => !ws.fields[f].visible); }", arg=gid)
        page.click(f'{P} .prow[data-group="{gid}"] [data-act="g-menu"]')
        page.click('.choice[data-key="showall"]')
        page.wait_for_function("id => { const ws = window.planner.store.get().ws; return ws.groups.find(x => x.id === id).fields.every(f => ws.fields[f].visible); }", arg=gid)
        # export sits in every layer's menu, and a layer can be renamed there
        fid0 = page.evaluate("id => window.planner.store.get().ws.groups.find(g => g.id === id).fields[0]", gid)
        reveal(page, f'{P} .prow[data-field="{fid0}"]')
        page.click(f'{P} .prow[data-field="{fid0}"]', button='right', position={'x': 150, 'y': 12})
        page.click('#ctx-menu [data-key="export"]')
        page.wait_for_selector('#xp-fields')
        assert page.locator('#xp-fields input:checked').count() == 1
        page.click('.sheet [aria-label="Close"]')
        P = panel(page, device)
        # one layer inside a package has a menu of its own, by right click or by its ⋯
        multi = page.evaluate("id => window.planner.store.get().ws.groups.find(g => g.id === id).fields.find(f => window.planner.store.get().ws.fields[f].layers.length > 1)", gid)
        if multi:
            page.click(f'{P} .prow[data-field="{multi}"] [data-act="f-expand"]')
            page.click(f'{P} .prow.sub2[data-field="{multi}"][data-layer="1"]', button='right', position={'x': 150, 'y': 12})
            keys = page.eval_on_selector_all('#ctx-menu .ctxitem', 'els => els.map(e => e.dataset.key)')
            assert keys == ['zoom', 'table', 'toggle', 'edit', 'field'], keys
            page.click('#ctx-menu [data-key="toggle"]')
            page.wait_for_function("id => (window.planner.store.get().ws.fields[id].off || []).includes(1)", arg=multi)
            P = panel(page, device)
            page.click(f'{P} .prow.sub2[data-field="{multi}"][data-layer="1"] [data-act="fl-menu"]')
            page.click('.choice[data-key="toggle"]')
            page.wait_for_function("id => !(window.planner.store.get().ws.fields[id].off || []).includes(1)", arg=multi)
            P = panel(page, device)
            # a layer inside: every click flies to it and flashes it, nothing stays selected; a double click opens its table, and a second table takes the place of the first
            for _ in range(2):
                flashes = page.evaluate("window.planner.mapview.flashes()")
                P = panel(page, device)
                page.click(f'{P} .prow.sub2[data-field="{multi}"][data-layer="0"] [data-act="fl-table"]')
                page.wait_for_function("n => window.planner.mapview.flashes() > n", arg=flashes)
                page.wait_for_timeout(600)
                assert page.locator('#at-wrap').count() == 0 and page.evaluate("window.planner.mapview.debug().picked") == 0, 'a click only flies there and flashes'
            P = panel(page, device)
            page.dblclick(f'{P} .prow.sub2[data-field="{multi}"][data-layer="0"] [data-act="fl-table"]')
            page.wait_for_selector('#at-wrap')
            if device != 'phone':
                # the open table may cover the rows under the heads that stay at the top: two clicks straight on the button
                page.eval_on_selector(f'{P} .prow.sub2[data-field="{multi}"][data-layer="1"] [data-act="fl-table"]', 'el => { el.click(); el.click(); }')
                page.wait_for_function("document.querySelector('.sheet .sheet-title, .sheet h2')?.textContent.length > 0")
                page.wait_for_timeout(400)
                assert page.locator('#at-wrap').count() == 1, 'one table at a time'
                # the table lies over the map only, not over the side bar; work in the side bar closes it
                dock_r, map_r = page.evaluate("[document.querySelector('.sheet.dock').getBoundingClientRect().right, document.querySelector('#mapwrap').getBoundingClientRect().right]")
                assert dock_r <= map_r + 1, (dock_r, map_r)
                shot(page, f'{device}-table-over-map')
                page.locator('#panel').dispatch_event('pointerdown')
                page.wait_for_timeout(100)
                assert page.locator('#at-wrap').count() == 0, 'the table closes when the side bar is used'
            close_sheets(page)
            P = panel(page, device)
        page.click(f'{P} .prow[data-field="{fid0}"] [data-act="f-menu"]')
        page.click('.choice[data-key="rename"]')
        old_name = page.input_value('#name-input')
        page.fill('#name-input', old_name + ' x')
        page.click('#name-save')
        page.wait_for_function("([id, n]) => window.planner.store.get().ws.fields[id].name === n", arg=[fid0, old_name + ' x'])
        close_sheets(page)
        # order: a layer moves down and up, the season's layers are sorted, a locked season offers no moves
        order = lambda: page.evaluate("id => window.planner.store.get().ws.groups.find(g => g.id === id).fields", gid)
        o0 = order()
        P = panel(page, device)
        page.click(f'{P} .prow[data-field="{o0[0]}"] [data-act="f-menu"]')
        assert page.locator('.choice[data-key="up"]').count() == 0, 'the first layer cannot go up'
        page.click('.choice[data-key="down"]')
        page.wait_for_function("([id, a]) => window.planner.store.get().ws.groups.find(g => g.id === id).fields[1] === a", arg=[gid, o0[0]])
        page.click(f'{P} .prow[data-group="{gid}"] [data-act="g-menu"]')
        page.click('.choice[data-key="sortaz"]')
        page.click('.choice[data-key="za"]')
        page.wait_for_function("id => { const ws = window.planner.store.get().ws, n = ws.groups.find(g => g.id === id).fields.map(f => ws.fields[f].name); return n.join() === n.slice().sort((a, b) => b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' })).join(); }", arg=gid)
        # the same from the small menu of a right click on the season
        page.click(f'{P} .prow[data-group="{gid}"] .pname', button='right')
        page.click('#ctx-menu [data-key="sortaz"]')
        page.click('[data-key="az"]')
        page.wait_for_function("id => { const ws = window.planner.store.get().ws, n = ws.groups.find(g => g.id === id).fields.map(f => ws.fields[f].name); return n.join() === n.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })).join(); }", arg=gid)
        page.click(f'{P} .prow[data-group="{gid}"] [data-act="g-menu"]')
        page.click('.choice[data-key="lock"]')
        page.wait_for_function("id => window.planner.store.get().ws.groups.find(g => g.id === id).locked === true", arg=gid)
        page.click(f'{P} .prow[data-group="{gid}"] [data-act="g-menu"]')
        assert page.locator('.choice[data-key="sortaz"]').count() == 0 and page.locator('.choice[data-key="up"]').count() == 0
        page.click('.choice[data-key="lock"]')
        page.wait_for_function("id => !window.planner.store.get().ws.groups.find(g => g.id === id).locked", arg=gid)
        page.click(f'{P} [data-act="order"][data-id="seasons"]')
        page.click('.choice[data-key="za"]')
        page.wait_for_function("(() => { const n = window.planner.store.get().ws.groups.filter(g => !g.permanent).map(g => g.name); return n.join() === n.slice().sort((a, b) => b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' })).join(); })()")
        # many names at once: a suffix on the ticked layers, shown before it is done; then names through a CSV
        if not page.is_visible(f'{P} .prow[data-group="{gid}"] .ptick'):
            page.click(f'{P} #p-select')
        page.click(f'{P} .prow[data-group="{gid}"] .ptick')
        page.click(f'{P} [data-act="bulk"]')
        page.click('.choice[data-key="rename"]')
        page.fill('#rn-suffix', '_ML')
        page.wait_for_function("n => document.querySelectorAll('#rn-table tr.changes').length === n", arg=n_in)
        page.wait_for_timeout(400)
        shot(page, f'{device}-rename-many')
        page.click('#rn-go')
        page.wait_for_function("id => { const ws = window.planner.store.get().ws; return ws.groups.find(g => g.id === id).fields.every(f => ws.fields[f].name.endsWith('_ML')); }", arg=gid)
        # the season's own menu: numbers from a pattern, one name typed by hand, one layer left out, a clash marked
        before = page.evaluate("id => { const ws = window.planner.store.get().ws; return ws.groups.find(g => g.id === id).fields.map(f => [f, ws.fields[f].name]); }", gid)
        page.click(f'{P} .prow[data-group="{gid}"] [data-act="g-menu"]')
        page.click('.choice[data-key="renamemany"]')
        page.fill('#rn-pattern', 'Plot {n}')
        page.fill('#rn-digits', '2')
        page.wait_for_function("() => document.querySelector('#rn-table tbody tr .rn-new').value === 'Plot 01'")
        second, third = before[1][0], before[2][0]
        page.fill(f'#rn-table .rn-new[data-id="{second}"]', 'Plot 01')
        page.wait_for_function("id => document.querySelector(`#rn-table tr[data-id='${id}']`).classList.contains('clash')", arg=second)
        page.fill(f'#rn-table .rn-new[data-id="{second}"]', 'By hand')
        page.uncheck(f'#rn-table input[type=checkbox][data-id="{third}"]')
        page.wait_for_function("n => document.querySelectorAll('#rn-table tr.changes').length === n", arg=n_in - 1)
        assert page.locator('#rn-table tr.clash').count() == 0
        page.wait_for_timeout(300)
        shot(page, f'{device}-rename-many-numbers')
        page.click('#rn-go')
        got = page.evaluate("id => { const ws = window.planner.store.get().ws; return ws.groups.find(g => g.id === id).fields.map(f => ws.fields[f].name); }", gid)
        assert got[0] == 'Plot 01' and got[1] == 'By hand' and got[2] == before[2][1] and (n_in < 4 or got[3] == 'Plot 03'), got
        page.keyboard.press('Control+z')
        page.wait_for_function("([id, n]) => { const ws = window.planner.store.get().ws; return ws.groups.find(g => g.id === id).fields.map(f => ws.fields[f].name).join('|') === n; }", arg=[gid, '|'.join(x[1] for x in before)])
        page.evaluate("window.planner.store.set({ picked: new Set() })")
        page.click(f'{P} .prow[data-group="{gid}"] [data-act="g-menu"]')
        with page.expect_download() as dl:
            page.click('.choice[data-key="names"]')
        csv = open(dl.value.path(), encoding='utf-8-sig').read()
        rows = csv.strip().splitlines()
        assert rows[0] == 'id,season,name,new_name,category' and len(rows) == n_in + 1, rows[:2]
        first = rows[1].split(',')
        page.evaluate("t => { window.planner.applyNamesCsv(t, 'names.csv'); }", rows[0] + '\r\n' + ','.join([first[0], first[1], first[2], 'From the sheet', first[4]]) + '\r\n')
        page.click('#confirm-yes')
        page.wait_for_function("id => window.planner.store.get().ws.fields[id].name === 'From the sheet'", arg=first[0])
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        close_sheets(page)
        # the table of a layer: type in a cell, add a column, set a value in ticked rows, colour by it, find a shape on the map
        tf = page.evaluate("id => { const ws = window.planner.store.get().ws; return ws.groups.find(g => g.id === id).fields.find(f => ws.fields[f].layers.length > 1 && ws.fields[f].layers[0].kind === 'plots'); }", gid)
        page.evaluate("id => { window.planner.openTable(id, 0); }", tf)
        page.wait_for_selector('#at-wrap tr[data-row]')
        n_rows = page.evaluate("id => window.planner.shapes()[id][0].features.length", tf)
        assert f'{n_rows} rows' in page.inner_text('#at-count')
        page.click('#at-wrap tr[data-row="1"] td[data-col="(label)"]')
        allow(page)       # typing changes the layer: it is opened for changes first, and stays open for the next steps
        page.wait_for_selector('#at-wrap .at-input')
        page.keyboard.type('Check plot')
        page.keyboard.press('Enter')
        page.wait_for_function("id => window.planner.shapes()[id][0].features[1].label === 'Check plot'", arg=tf)
        page.click('#at-add')
        page.fill('#name-input', 'block')
        page.click('#name-save')
        page.wait_for_selector('#at-wrap .at-col[data-col="block"]')
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.click('#at-wrap tr[data-row="2"] td.at-n input')
        page.click('#at-fill')
        page.click('.choice[data-key="block"]')
        page.fill('#name-input', 'A')
        page.click('#name-save')
        page.wait_for_function("id => { const f = window.planner.shapes()[id][0].features; return f[0].attrs.block === 'A' && f[2].attrs.block === 'A' && f[1].attrs.block === undefined; }", arg=tf)
        page.click('#at-wrap .at-col[data-col="block"]')
        page.click('.choice[data-key="colour"]')
        page.wait_for_function("id => window.planner.store.get().ws.fields[id].style?.colorBy === 'attr:block'", arg=tf)
        page.click('#at-wrap .at-col[data-col="(label)"]')
        page.click('.choice[data-key="label"]')
        page.wait_for_function("id => window.planner.store.get().ws.fields[id].style?.label === 'label'", arg=tf)
        page.fill('#at-filter', 'check')
        page.wait_for_function("document.querySelectorAll('#at-wrap tr[data-row]').length === 1")
        page.click('#at-wrap tr[data-row="1"] .at-go')
        page.wait_for_function(f"{DEBUG}.picked === 2")       # the two ticked rows stay marked (they are the selection); row 2 is gone to and flashes
        # the marked shape: where it is and how big, to copy
        page.wait_for_selector('#at-info:not([hidden])')
        assert 'm²' in page.inner_text('#at-info') and 'E,' in page.inner_text('#at-info') and 'Row 2' in page.inner_text('#at-info'), page.inner_text('#at-info')
        page.wait_for_timeout(500)
        shot(page, f'{device}-table')
        # a shape tapped on the map with Shift ticks its row in the table, and the map shows the ticked ones
        page.fill('#at-filter', '')
        page.click('#at-wrap tr[data-row="3"] .at-go')
        page.wait_for_timeout(700)
        xy = page.evaluate("id => { const c = window.planner.shapes()[id][0].features[3].coords, m = [c.reduce((a, p) => a + p[0], 0) / c.length, c.reduce((a, p) => a + p[1], 0) / c.length], px = window.planner.mapview.pixelOf(m), r = document.querySelector('#map').getBoundingClientRect(); return [r.left + px[0], r.top + px[1]]; }", tf)
        page.keyboard.down('Shift')
        page.mouse.click(*xy)
        page.keyboard.up('Shift')
        page.wait_for_function("document.querySelector('#at-wrap tr[data-row=\"3\"] td.at-n input')?.checked")
        assert 'Row 4' in page.inner_text('#at-info')
        page.click('#at-wrap tr[data-row="5"] td.at-n input')
        page.wait_for_function(f"{DEBUG}.picked === 4 && document.querySelector('#at-count').textContent.includes('4 ticked')")      # rows 1 and 3 were ticked before
        page.click('#at-wrap tr[data-row="3"] td.at-n input')
        page.click('#at-wrap tr[data-row="5"] td.at-n input')
        # select by rule: block is A, or the label starts with check; then keep only those with block A; all ticked are marked on the map
        page.fill('#at-filter', '')
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.click('#at-wrap tr[data-row="2"] td.at-n input')
        assert 'ticked' not in page.inner_text('#at-count')
        page.click('#at-rule')
        page.wait_for_selector('#rule-list .rulerow')
        page.select_option('.rulerow[data-k="0"] [data-part="column"]', 'block')
        page.select_option('.rulerow[data-k="0"] [data-part="op"]', 'eq')
        page.fill('.rulerow[data-k="0"] [data-part="value"]', 'a')
        page.wait_for_function("document.querySelector('#rule-count').textContent.startsWith('2 of')")
        page.click('#rule-more')
        page.select_option('.rulerow[data-k="1"] [data-part="column"]', '(label)')
        page.select_option('.rulerow[data-k="1"] [data-part="op"]', 'starts')
        page.fill('.rulerow[data-k="1"] [data-part="value"]', 'CHECK')
        page.wait_for_function("document.querySelector('#rule-count').textContent.startsWith('0 of')")
        page.click('#rule-any')
        page.wait_for_function("document.querySelector('#rule-count').textContent.startsWith('3 of')")
        page.wait_for_timeout(200)
        shot(page, f'{device}-rule')
        page.click('#rule-tick')
        page.wait_for_function("document.querySelector('#at-count').textContent.includes('3 ticked')")
        assert page.evaluate(f"{DEBUG}.picked") == 3 and not page.is_hidden("#at-show")
        assert page.evaluate("[...document.querySelectorAll('#at-wrap tr[data-row] td.at-n input:checked')].map(e => e.closest('tr').dataset.row)") == ['0', '1', '2']
        page.click('#at-rule')
        assert page.input_value('.rulerow[data-k="1"] [data-part="value"]') == 'CHECK', 'the last rule comes back'
        page.click('.rulerow[data-k="1"] [aria-label="Take this condition away"]')
        page.wait_for_function("document.querySelector('#rule-count').textContent.startsWith('2 of')")
        page.click('#rule-within')
        page.wait_for_function("document.querySelector('#at-count').textContent.includes('2 ticked')")
        assert page.evaluate(f"{DEBUG}.picked") == 2
        page.click('#at-rule')
        page.select_option('.rulerow[data-k="0"] [data-part="op"]', 'gt')
        page.wait_for_function("document.querySelector('#rule-count').textContent.includes('not a number')")
        assert page.is_disabled('#rule-tick')
        page.keyboard.press('Escape')
        page.wait_for_timeout(100)
        page.click('.sheet [aria-label="Close"]')
        # the layer is still open for changes (typing opened it): its ticked rows stay selected on the map until Done
        assert page.evaluate(f"{DEBUG}.picked") == 2 and not page.is_hidden('#editbar')
        page.click('#edit-done')
        page.wait_for_function(f"{DEBUG}.picked === 0")
        assert page.is_hidden('#editbar') and page.evaluate("window.planner.edit.editing()") is None
        assert page.evaluate("id => window.planner.store.get().ws.fields[id].layers[0].columns.includes('block')", tf)
        # lines go to a new layer of the same group (their layer is opened for changes first)
        n_ab = page.evaluate("id => window.planner.shapes()[id][1].features.length", tf)
        n_fields = page.evaluate("Object.keys(window.planner.store.get().ws.fields).length")
        page.evaluate("id => { window.planner.openTable(id, 1); }", tf)
        page.wait_for_selector('#at-wrap tr[data-row]')
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.click('#at-wrap tr[data-row="1"] td.at-n input')
        page.click('#at-move')
        allow(page)
        page.click('.choice[data-key="+new"]')
        page.fill('#name-input', 'Edge lines')
        page.click('#name-save')
        page.wait_for_function("n => Object.keys(window.planner.store.get().ws.fields).length === n + 1", arg=n_fields)
        made = page.evaluate("() => { const ws = window.planner.store.get().ws, f = Object.values(ws.fields).find(x => x.name === 'Edge lines'); return [f.layers[0].count, window.planner.shapes()[f.id][0].features.length, ws.groups.find(g => g.fields.includes(f.id)).id]; }")
        assert made == [2, 2, gid], made
        assert page.evaluate("id => window.planner.shapes()[id][1].features.length", tf) == n_ab - 2
        page.click('.sheet [aria-label="Close"]')
        page.evaluate("id => { window.planner.openTable(id, 0); }", tf)
        page.wait_for_selector('#at-wrap tr[data-row]')
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        assert not page.is_hidden('#at-move') and not page.is_hidden('#at-delete'), 'plots can be moved and deleted too'
        page.click('#at-wrap tr[data-row="0"] td.at-n input')
        page.click('.sheet [aria-label="Close"]')
        # a line shape: its value is changed in place, it gets a colour of its own, and all alike go to another layer
        edge = page.evaluate("Object.values(window.planner.store.get().ws.fields).find(x => x.name === 'Edge lines').id")
        page.evaluate("id => { window.planner.updateLayer(id, 0, { features: window.planner.shapes()[id][0].features.map((f, i) => ({ ...f, attrs: { ...f.attrs, kind: i ? 'tram' : 'edge' } })), columns: ['kind'] }); }", edge)
        page.evaluate("id => { window.planner.featureSheet({ fieldId: id, layer: 0, index: 0 }); }", edge)
        page.wait_for_selector('#feature-tools #feature-move')
        assert 'm long' in page.inner_text('#feature-measure')
        page.click('#feature-table td[data-col="kind"]')
        allow(page)
        page.wait_for_selector('#feature-table .at-input')
        page.keyboard.type('border')
        page.keyboard.press('Enter')
        page.wait_for_function("id => window.planner.shapes()[id][0].features[0].attrs.kind === 'border'", arg=edge)
        page.click('#feature-colour')
        page.wait_for_selector('#colour-pop')
        pop, btn = page.locator('#colour-pop').bounding_box(), page.locator('#feature-colour').bounding_box()
        assert pop['y'] + pop['height'] <= btn['y'] + 1 or pop['y'] >= btn['y'] + btn['height'] - 1, 'the colours sit right by the button'
        assert page.locator('#colour-pop .swdot').count() >= 13 and 'Colour of this shape' in page.inner_text('#colour-pop')
        shot(page, f'{device}-colour-pop')
        page.click('#colour-pop [data-colour="#ec4647"]')
        assert page.locator('#colour-pop').count() == 0
        page.wait_for_function("id => window.planner.shapes()[id][0].features[0].color === '#ec4647'", arg=edge)
        page.click('#feature-alike')
        page.click('.choice[data-key="kind"]')
        page.click('.choice[data-key="move"]')
        page.click('.choice[data-key="+new"]')
        page.fill('#name-input', 'Border lines')
        page.click('#name-save')
        page.wait_for_function("Object.values(window.planner.store.get().ws.fields).some(x => x.name === 'Border lines')")
        assert page.evaluate("id => window.planner.shapes()[id][0].features.length", edge) == 1
        close_sheets(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # a right click on a shape on the map opens the menu of that shape (the layer's menu is its last line) and marks the layer in the list
        page.evaluate("id => window.planner.mapview.fit(window.planner.mapview.fieldExtent(id), false)", fid0)
        page.wait_for_timeout(500)
        box = page.locator('#map').bounding_box()
        # "Edge lines" is still open for changes: a shape of another layer does not answer, and a message says why
        page.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2, button='right')
        page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('is open for changes'))")
        assert page.locator('[data-key="layer"]').count() == 0
        page.click('#edit-done')
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2, button='right')
        page.wait_for_selector('[data-key="layer"]')
        assert page.evaluate("window.planner.store.get().selField") and page.evaluate("window.planner.edit.selection().rows.length") == 1
        page.click('[data-key="layer"]')
        page.wait_for_selector('.sheet .choice[data-key="zoom"]')
        close_sheets(page)
        page.evaluate("window.planner.edit.stop(); window.planner.edit.clear()")
        # a group that is not a season
        P = panel(page, device)
        page.click(f'{P} [data-act="new-perm"]')
        page.fill('#name-input', 'Permanent')
        page.click('#name-save')
        page.wait_for_function("window.planner.store.get().ws.groups.some(g => g.permanent)")
        close_sheets(page)
        P = panel(page, device)
        page.click(f'{P} [data-act="perm-toggle"]')
        page.wait_for_function("window.planner.store.get().ws.groups.filter(g => g.permanent).every(g => !g.visible)")
        P = panel(page, device)
        page.click(f'{P} [data-act="perm-toggle"]')
        page.wait_for_function("window.planner.store.get().ws.groups.filter(g => g.permanent).every(g => g.visible)")
        close_sheets(page)

        # a season that is over is protected: its layers refuse changes, looking stays free
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        pg = page.evaluate("(() => { const w = window.planner.store.get().ws; const g = w.groups.find(g => g.fields.some(id => !w.fields[id].trial)); return { id: g.id, f: g.fields.find(id => !w.fields[id].trial), n: g.fields.length }; })()")
        page.evaluate("window.planner.store.set({ expanded: new Set(window.planner.store.get().ws.groups.map(g => g.id)) })")
        P = panel(page, device)
        page.click(f'{P} [data-act="g-menu"][data-id="{pg["id"]}"]')
        page.click('.sheet .choice[data-key="protect"]')
        page.wait_for_function(f"window.planner.store.get().ws.groups.find(g => g.id === '{pg['id']}').protected === true")
        P = panel(page, device)
        assert page.locator(f'{P} .prow[data-group="{pg["id"]}"] .mark.lock').count() == 1, 'a lock beside the name'
        assert 'Locked against changes' in page.get_attribute(f'{P} .prow[data-group="{pg["id"]}"] .mark.lock', 'title')
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        old_name = page.evaluate(f"window.planner.store.get().ws.fields['{pg['f']}'].name")
        page.click(f'{P} [data-act="f-menu"][data-id="{pg["f"]}"]')
        page.click('.sheet .choice[data-key="rename"]')
        page.wait_for_selector('.toast.warn >> text=protected from changes')      # refused before anything is asked
        assert page.locator('#name-input').count() == 0
        assert page.evaluate(f"window.planner.store.get().ws.fields['{pg['f']}'].name") == old_name
        assert page.evaluate(f"window.planner.updateLayer('{pg['f']}', 0, {{ features: [] }})") is False
        close_sheets(page)
        P = panel(page, device)
        page.click(f'{P} [data-act="g-menu"][data-id="{pg["id"]}"]')
        page.click('.sheet .choice[data-key="remove"]')
        if page.locator('#confirm-yes').count():
            page.click('#confirm-yes')
        page.wait_for_timeout(200)
        assert page.evaluate(f"window.planner.store.get().ws.groups.find(g => g.id === '{pg['id']}').fields.length") == pg['n']
        close_sheets(page)
        P = panel(page, device)
        page.click(f'{P} [data-act="f-toggle"][data-id="{pg["f"]}"]')
        page.wait_for_function(f"window.planner.store.get().ws.fields['{pg['f']}'].visible === false")
        page.click(f'{P} [data-act="f-toggle"][data-id="{pg["f"]}"]')
        page.click(f'{P} [data-act="g-menu"][data-id="{pg["id"]}"]')
        page.click('.sheet .choice[data-key="protect"]')
        page.wait_for_function(f"!window.planner.store.get().ws.groups.find(g => g.id === '{pg['id']}').protected")
        close_sheets(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")

        # the layers inside a field: opened in the list, one of them switched off on its own
        P = panel(page, device)
        # each section has icons to open and close all of its groups
        for sec in ('seasons', 'permanent'):
            if page.locator(f'{P} [data-act="sec-close"][data-id="{sec}"]:not([disabled])').count():
                page.click(f'{P} [data-act="sec-close"][data-id="{sec}"]')
                P = panel(page, device)
        page.wait_for_function("window.planner.store.get().expanded.size === 0")
        assert 'Open all seasons' in page.get_attribute(f'{P} [data-act="sec-open"][data-id="seasons"]', 'title')
        for sec in ('seasons', 'permanent'):
            if page.locator(f'{P} [data-act="sec-open"][data-id="{sec}"]').count():
                page.click(f'{P} [data-act="sec-open"][data-id="{sec}"]')
                P = panel(page, device)
        page.wait_for_function("window.planner.store.get().expanded.size === window.planner.store.get().ws.groups.length")
        P = panel(page, device)
        two = page.evaluate("Object.values(window.planner.store.get().ws.fields).find(f => !f.trial && f.layers.length > 1 && f.layers[1].kind === 'ab').id")
        ab_before = vis(page, 'ab')
        page.click(f'{P} [data-act="f-expand"][data-id="{two}"]')
        page.wait_for_selector(f'{P} .prow.sub2[data-field="{two}"]')
        assert page.locator(f'{P} .prow.sub2[data-field="{two}"]').count() == 2
        page.wait_for_timeout(200)
        shot(page, f'{device}-sublayers')
        page.click(f'{P} [data-act="fl-toggle"][data-id="{two}|1"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.kind === 'ab' && v.visible).length === {ab_before - 1}")
        page.click(f'{P} [data-act="fl-toggle"][data-id="{two}|1"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.kind === 'ab' && v.visible).length === {ab_before}")
        # AB lines are off for every season: a layer switched on in the list switches its type on in its season
        F = f'{P} [data-act="fl-toggle"][data-id="{two}|1"]'
        page.click(f'{P} #season-types [data-type="ab"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.kind === 'ab' && v.visible).length === 0")
        assert page.get_attribute(F, 'aria-checked') == 'false' and page.get_attribute(F, 'data-held') is not None
        shot(page, f'{device}-layer-held')
        page.click(F)
        page.wait_for_function(f"{DEBUG}.vectors.some(v => v.key === '{two}:1' && v.visible)")
        assert page.evaluate(f"(() => {{ const w = window.planner.store.get().ws; return w.groups.every(g => g.types.ab === g.fields.includes('{two}') || g.permanent); }})()")
        assert page.get_attribute(F, 'aria-checked') == 'true' and page.get_attribute(F, 'data-held') is None
        # the switch of the type agrees: on, or partly on when another season with AB lines still has them off
        many = page.evaluate(f"(() => {{ const w = window.planner.store.get().ws; return w.groups.filter(g => !g.permanent && g.fields.some(k => w.fields[k].layers.some(l => l.kind === 'ab'))).length; }})()")
        assert page.get_attribute(f'{P} #season-types [data-type="ab"]', 'aria-pressed') == ('mixed' if many > 1 else 'true')
        if many > 1:
            page.click(f'{P} #season-types [data-type="ab"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.kind === 'ab' && v.visible).length === {ab_before}")
        # one tick for every layer of all seasons
        page.click(f'{P} [data-act="pick-section"][data-id="seasons"]')
        want = page.evaluate("(() => { const w = window.planner.store.get().ws; return w.groups.filter(g => !g.permanent).flatMap(g => g.fields).length; })()")
        assert page.evaluate("window.planner.store.get().picked.size") == want and want > 0
        P = panel(page, device)
        page.click(f'{P} [data-act="pick-section"][data-id="seasons"]')
        assert page.evaluate("window.planner.store.get().picked.size") == 0
        close_sheets(page)

        # drawing by hand: an area into a new layer of the permanent group, then a second one straight into the same layer
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        box = page.locator('#map').bounding_box()
        at = lambda fx, fy: (box['x'] + box['width'] * fx, box['y'] + box['height'] * fy)
        n_fields = page.evaluate("Object.keys(window.planner.store.get().ws.fields).length")
        P = panel(page, device)
        page.click(f'{P} #p-draw')
        page.click('.sheet .choice[data-key="plots"]')
        page.wait_for_selector('#drawbar:not([hidden])')
        assert page.locator('.sheet').count() == 0, 'the list is out of the way of the taps'
        assert page.evaluate(f"{DEBUG}.mode") == 'shape:0'
        for fx, fy in [(0.45, 0.45), (0.6, 0.45), (0.6, 0.6)]:
            page.mouse.click(*at(fx, fy))
            page.wait_for_timeout(350)
        assert page.evaluate(f"{DEBUG}.mode") == 'shape:3', page.evaluate(f"{DEBUG}.mode")
        page.click('#draw-undo')
        assert page.evaluate(f"{DEBUG}.mode") == 'shape:2'
        assert page.locator('#draw-finish').count() == 0, 'two corners are no area yet'
        page.mouse.click(*at(0.6, 0.6))
        page.wait_for_timeout(350)
        page.mouse.click(*at(0.45, 0.6))
        page.wait_for_timeout(350)
        shot(page, f'{device}-draw-area')
        page.mouse.click(*at(0.45, 0.45))          # the first corner closes it
        page.wait_for_selector('#dr-save')
        assert 'm²' in page.inner_text('#dr-measure')
        assert page.input_value('#dr-layer') == '+new' and page.locator('#dr-new').is_visible()
        perm = page.evaluate("window.planner.store.get().ws.groups.find(g => g.permanent).id")
        page.select_option('#dr-group', perm)
        page.fill('#dr-name', 'Buildings')
        page.fill('#dr-label', 'Barn')
        page.wait_for_timeout(300)
        shot(page, f'{device}-draw-keep')
        page.click('#dr-save')
        page.wait_for_function(f"Object.keys(window.planner.store.get().ws.fields).length === {n_fields + 1}")
        drawn = page.evaluate("(() => { const s = window.planner.store.get(), f = Object.values(s.ws.fields).find(x => x.name === 'Buildings'); return { id: f.id, source: f.source, kind: f.layers[0].kind, count: f.layers[0].count, group: s.ws.groups.find(g => g.fields.includes(f.id)).id, label: window.planner.shapes()[f.id][0].features[0].label, corners: window.planner.shapes()[f.id][0].features[0].coords.length }; })()")
        assert drawn['source'] == 'drawn here' and drawn['kind'] == 'plots' and drawn['count'] == 1 and drawn['group'] == perm and drawn['label'] == 'Barn' and drawn['corners'] == 4, drawn
        # the layer stays open: the next area asks only for its name
        page.wait_for_function(f"{DEBUG}.mode === 'shape:0'")
        assert 'Adding to "Buildings"' in page.inner_text('#drawbar-text')
        assert page.evaluate("window.planner.draw.editing().fieldId") == drawn['id']
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        for fx, fy in [(0.65, 0.45), (0.75, 0.45), (0.75, 0.6)]:
            page.mouse.click(*at(fx, fy))
            page.wait_for_timeout(350)
        page.click('#draw-finish')
        page.wait_for_selector('#dr-save')
        assert page.locator('#dr-layer').count() == 0 and page.get_attribute('#dr-label', 'placeholder') == 'Area 2'
        page.click('#dr-save')
        page.wait_for_function(f"window.planner.store.get().ws.fields['{drawn['id']}'].layers[0].count === 2")
        assert page.evaluate(f"window.planner.shapes()['{drawn['id']}'][0].features[1].label") == 'Area 2'
        # snapping: the next first point catches the midpoint of an edge of the first area; the choice is kept
        mid = page.evaluate(f"(() => {{ const c = window.planner.shapes()['{drawn['id']}'][0].features[0].coords; return [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2]; }})()")
        px = page.evaluate(f"window.planner.mapview.pixelOf ? window.planner.mapview.pixelOf({json.dumps(mid)}) : null")
        assert px, 'the map tells where a place is on screen'
        page.mouse.click(box['x'] + px[0] + 1, box['y'] + px[1] - 1)
        page.wait_for_function(f"{DEBUG}.mode === 'shape:1'")
        assert re.search(r'Caught: (midpoint|end or corner|crossing)\.', page.inner_text('#drawbar-text')), page.inner_text('#drawbar-text')   # the middle of an edge can be a plot corner as well
        page.wait_for_timeout(200)
        shot(page, f'{device}-snap')
        page.click('#draw-snap')
        page.wait_for_selector('#snap-kinds')
        assert page.locator('#snap-kinds .choice').count() == 7 and page.locator('#snap-kinds .choice[aria-checked="true"]').count() == 7
        shot(page, f'{device}-snap-sheet')
        page.click('#snap-kinds .choice[data-key="mids"]')
        page.wait_for_function("window.planner.mapview.getSnap().mids === false")
        assert json.loads(page.evaluate("localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('snap')))"))['mids'] is False
        page.click('#snap-on')
        page.wait_for_function("window.planner.mapview.getSnap().on === false")
        assert page.locator('#snap-kinds .choice[disabled]').count() == 7
        close_sheets(page)
        assert page.evaluate("window.planner.draw.busy()"), 'the snap sheet does not end drawing'
        page.click('#draw-undo')
        page.wait_for_function(f"{DEBUG}.mode === 'shape:0'")
        page.mouse.click(box['x'] + px[0] + 1, box['y'] + px[1] - 1)
        page.wait_for_function(f"{DEBUG}.mode === 'shape:1'")
        assert 'Caught' not in page.inner_text('#drawbar-text'), 'nothing catches while snapping is off'
        page.click('#draw-undo')
        page.evaluate("window.planner.mapview.setSnap(null); localStorage.removeItem(Object.keys(localStorage).find(k => k.endsWith('snap')))")
        # looking around keeps it open, a guide line ends it
        P = panel(page, device)
        page.click(f'{P} [data-act="g-expand"] >> nth=0')
        assert page.evaluate("window.planner.draw.busy()")
        page.click(f'{P} [data-act="new-guide"]')
        page.wait_for_function("!window.planner.draw.busy()")
        assert page.locator('#drawbar').is_hidden()
        page.keyboard.press('Escape')
        close_sheets(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # shape tools on the first drawn area: offset copy outward, cut it with a line, join it again, a zone around it
        FEATS = f"window.planner.shapes()['{drawn['id']}'][0].features"
        AREA = "(c => Math.abs(c.reduce((s, p, i) => { const q = c[(i + 1) % c.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2))"
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.evaluate("window.planner.mapview.setSnap({ on: false })")
        n0 = page.evaluate(f"{FEATS}.length")
        a0 = page.evaluate(f"{AREA}({FEATS}[0].coords)")
        page.evaluate(f"window.planner.featureSheet({{ fieldId: '{drawn['id']}', layer: 0, index: 0 }})")
        page.click('#feature-offset')
        allow(page)
        page.fill('#off-dist', '2')
        page.wait_for_function("document.querySelector('#off-note').textContent.includes('shown on the map')")
        assert page.evaluate("window.planner.mapview.marks()") == 2
        shot(page, f'{device}-offset')
        page.click('#off-save')
        page.wait_for_function(f"{FEATS}.length === {n0 + 1}")
        assert page.evaluate(f"{AREA}({FEATS}[{n0}].coords)") > a0 and page.evaluate("window.planner.mapview.marks()") == 0
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # cut it along a line through the middle
        c = page.evaluate(f"{FEATS}[0].coords")
        xs, ys = [p[0] for p in c], [p[1] for p in c]
        cx = (min(xs) + max(xs)) / 2
        top = page.evaluate(f"window.planner.mapview.pixelOf([{cx}, {max(ys) + 0.5}])")
        bottom = page.evaluate(f"window.planner.mapview.pixelOf([{cx}, {min(ys) - 0.5}])")
        page.evaluate(f"window.planner.featureSheet({{ fieldId: '{drawn['id']}', layer: 0, index: 0 }})")
        assert page.evaluate("!!window.planner.edit.editing()"), 'the layer is still open from the offset copy: cutting asks nothing more'
        page.click('#feature-split')
        page.wait_for_selector('#toolbar:not([hidden])')
        page.mouse.click(box['x'] + top[0], box['y'] + top[1])
        page.wait_for_function("document.querySelector('#toolbar-text').textContent.includes('second point')")
        page.wait_for_timeout(350)
        page.mouse.click(box['x'] + bottom[0], box['y'] + bottom[1])
        page.wait_for_function(f"{FEATS}.length === {n0 + 2}")
        halves = page.evaluate(f"[{AREA}({FEATS}[0].coords), {AREA}({FEATS}[{n0 + 1}].coords)]")
        assert abs(sum(halves) - a0) < 0.01 and min(halves) > a0 * 0.2, (halves, a0)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # join the two halves again
        page.evaluate(f"window.planner.featureSheet({{ fieldId: '{drawn['id']}', layer: 0, index: 0 }})")
        assert page.evaluate("window.planner.edit.editing()") is None, 'the cutting tool took the map over: the layer was locked again'
        page.click('#feature-merge')
        allow(page)
        page.click('#confirm-yes')
        page.wait_for_function(f"{FEATS}.length === {n0 + 1}")
        assert abs(page.evaluate(f"{AREA}({FEATS}[0].coords)") - a0) < 0.01
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # a zone of 3 m around it; what else comes into it is counted; keep it as an area
        page.evaluate(f"window.planner.featureSheet({{ fieldId: '{drawn['id']}', layer: 0, index: 0 }})")
        page.click('#feature-zone')
        page.click('.choice[data-key="one"]')
        page.fill('#buf-width', '3')
        page.click('#buf-go')
        page.wait_for_selector('#toolbar:not([hidden])')
        t = page.inner_text('#toolbar-text')
        assert '3.00 m around' in t and ('come' in t or 'nothing else' in t), t
        assert page.evaluate("window.planner.mapview.marks()") >= 1
        page.wait_for_timeout(200)
        shot(page, f'{device}-zone')
        nf = page.evaluate("Object.keys(window.planner.store.get().ws.fields).length")
        page.click('#buf-keep')
        if page.locator('.choice[data-key]').count():
            page.click(f".choice[data-key='{perm}']")
        page.fill('#name-input', 'Barn zone')
        page.keyboard.press('Enter')
        page.wait_for_function(f"Object.keys(window.planner.store.get().ws.fields).length === {nf + 1}")
        page.click('#tool-done')
        assert page.evaluate("window.planner.mapview.marks()") == 0
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # plan and check: how many plots fit, overlaps in a season, ground under plots
        has_outline = page.evaluate("!!window.planner.store.get().ws.outline")
        page.evaluate("void window.planner.tools.budget()")
        if has_outline:
            page.click('.choice[data-key="outline"]')
        else:
            page.click('.choice[data-key="draw"]')
            page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
            for fx, fy in [(0.3, 0.5), (0.7, 0.5), (0.7, 0.72)]:
                page.mouse.click(*at(fx, fy))
                page.wait_for_timeout(350)
            page.click('#tool-finish')
        page.wait_for_selector('#bu-result')
        page.wait_for_function("/\\d+ plots?:/.test(document.querySelector('#bu-result').textContent)")
        n_fit = int(re.match(r'(\d+)', page.inner_text('#bu-result')).group(1))
        page.fill('#bu-length', '4')
        page.dispatch_event('#bu-length', 'change')
        page.wait_for_function(f"Number(document.querySelector('#bu-result').textContent.match(/\\d+/)[0]) > {n_fit}")
        shot(page, f'{device}-budget')
        close_sheets(page)
        page.click('#tool-done')
        # a rectangle of three taps: two along one side, one across; the plots line up against either side
        page.evaluate("void window.planner.tools.budget()")
        page.click('.choice[data-key="rect"]')
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        for fx, fy in [(0.3, 0.45), (0.7, 0.45), (0.5, 0.7)]:
            page.mouse.click(*at(fx, fy))
            page.wait_for_timeout(350)
        page.wait_for_selector('#bu-result')
        page.wait_for_function("/\\d+ plots?:/.test(document.querySelector('#bu-result').textContent)")
        assert 'first side you tapped' in page.inner_text('.sheet')
        for k in ['first', 'second']:
            page.click(f'#bu-align [data-key="{k}"]')
            page.wait_for_selector(f'#bu-align [data-key="{k}"][aria-checked="true"]')
            page.wait_for_function("/\\d+ plots?:/.test(document.querySelector('#bu-result').textContent)")
        shot(page, f'{device}-budget-rect')
        # a table docked along the bottom takes the place of the one open there; they never stack up
        fid0 = page.evaluate("Object.keys(window.planner.store.get().ws.fields).find(id => window.planner.store.get().ws.fields[id].layers.length === 1)")
        page.evaluate(f"window.planner.openTable('{fid0}')")
        page.wait_for_selector('#at-wrap')
        assert page.locator('.sheet.dock').count() == 1 and page.locator('#bu-result').count() == 0
        close_sheets(page)
        page.click('#tool-done')
        gid_all = page.evaluate("window.planner.store.get().ws.groups.filter(g => !g.permanent).map(g => g.id)")
        page.evaluate(f"window.planner.tools.overlaps('{gid_all[-1]}')")
        page.wait_for_selector('#toolbar:not([hidden])')
        assert 'checked' in page.inner_text('#toolbar-text'), page.inner_text('#toolbar-text')
        page.click('#tool-done')
        page.evaluate("window.planner.tools.sown()")
        page.wait_for_selector('#sown-table')
        assert page.locator('#sown-table tr').count() >= 2
        close_sheets(page)
        page.evaluate("window.planner.mapview.setSnap(null)")
        page.evaluate(f"window.planner.updateLayer('{drawn['id']}', 0, {{ features: {FEATS}.slice(0, {n0}) }})")      # as it was for the checks below

        # the timeline: undo and redo with the keys, a branch after going back, a step chosen in the list; copy and paste a shape
        close_sheets(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        fidT = page.evaluate("Object.values(window.planner.store.get().ws.fields).find(f => !f.trial && f.layers[0].kind === 'plots' && !window.planner.M.groupOfField(window.planner.store.get().ws, f.id).protected).id")
        nameT = page.evaluate("id => window.planner.store.get().ws.fields[id].name", fidT)
        page.evaluate("([id, n]) => window.planner.setWs({ ...window.planner.store.get().ws, fields: { ...window.planner.store.get().ws.fields, [id]: { ...window.planner.store.get().ws.fields[id], name: n } } })", [fidT, nameT + ' A'])
        page.keyboard.press('Control+z')
        page.wait_for_function("([id, n]) => window.planner.store.get().ws.fields[id].name === n", arg=[fidT, nameT])
        page.keyboard.press('Control+y')
        page.wait_for_function("([id, n]) => window.planner.store.get().ws.fields[id].name === n", arg=[fidT, nameT + ' A'])
        page.click('#btn-undo')
        page.wait_for_function("([id, n]) => window.planner.store.get().ws.fields[id].name === n", arg=[fidT, nameT])
        page.evaluate("([id, n]) => window.planner.setWs({ ...window.planner.store.get().ws, fields: { ...window.planner.store.get().ws.fields, [id]: { ...window.planner.store.get().ws.fields[id], name: n } } })", [fidT, nameT + ' B'])
        assert page.is_disabled('#btn-redo'), 'a change after going back starts a branch; nothing ahead on it'
        page.click('#btn-timeline')
        page.wait_for_selector('#timeline-list tr')
        assert page.locator('#timeline-list tr.off').count() >= 1, 'the other branch is listed'
        page.wait_for_timeout(500)
        shot(page, f'{device}-timeline')
        page.click('#timeline-list tr.off >> nth=0')
        page.wait_for_function("([id, n]) => window.planner.store.get().ws.fields[id].name === n", arg=[fidT, nameT + ' A'])
        close_sheets(page)
        page.click('#btn-undo')
        page.wait_for_function("([id, n]) => window.planner.store.get().ws.fields[id].name === n", arg=[fidT, nameT])
        assert any('Undid' in e['what'] for e in page.evaluate("window.planner.store.get().ws.log")), 'the history says what was undone'
        # copy and paste a shape with the keys, and take it back
        page.evaluate("id => window.planner.mapview.fit(window.planner.mapview.fieldExtent(id), false)", fidT)
        page.wait_for_timeout(500)
        box = page.locator('#map').bounding_box()
        pxT = page.evaluate("""id => { const p = window.planner, c = p.shapes()[id][0].features[0].coords; const tf = (x) => x;
            const mid = [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2]; return p.mapview.map.getPixelFromCoordinate(mid); }""", fidT)
        n0 = page.evaluate("id => window.planner.shapes()[id][0].features.length", fidT)
        page.evaluate("id => window.planner.selectFeature({ fieldId: id, layer: 0, index: 0 })", fidT)       # as a tap on it does
        page.wait_for_function("window.planner.mapview.debug().picked === 1")
        if True:
            page.keyboard.press('Control+c')
            page.keyboard.press('Control+v')
            allow(page)       # pasting changes the layer it goes into
            page.wait_for_function("([id, n]) => window.planner.shapes()[id][0].features.length === n + 1", arg=[fidT, n0])
            page.keyboard.press('Control+z')
            page.wait_for_function("([id, n]) => window.planner.shapes()[id][0].features.length === n", arg=[fidT, n0])
            pass
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")

        # tools: measure a distance and an area, read coordinates, go to typed coordinates
        page.click('#btn-plan')       # planning and checking has its own button; the ruler only measures
        keys = page.eval_on_selector_all('.choice', 'els => els.map(e => e.dataset.key)')
        assert {'budget', 'overlaps', 'sown', 'goto', 'note-add', 'print'} <= set(keys), keys
        page.wait_for_timeout(500)
        shot(page, f'{device}-plan')
        close_sheets(page)
        # three measure buttons of their own; a tap turns one on, a second tap turns it off
        measure_btn(page, '#btn-coords')
        page.wait_for_selector('#btn-coords[aria-pressed="true"]', state='attached')
        page.wait_for_selector('#btn-measure.on')
        page.click('#btn-measure')             # the Measure button shows the tool is on; a tap turns it off
        page.wait_for_selector('#btn-coords[aria-pressed="false"]', state='attached')
        assert page.is_hidden('#toolbar')
        measure_btn(page, '#btn-distance')
        page.wait_for_selector('#toolbar:not([hidden])')
        assert page.get_attribute('#btn-distance', 'aria-pressed') == 'true' and page.locator('.sheet').count() == 0
        page.wait_for_timeout(300)
        shot(page, f'{device}-tools')
        page.evaluate("window.planner.mapview.setSnap({ on: false })")
        page.mouse.click(*at(0.4, 0.75))
        page.wait_for_function("document.querySelector('#toolbar-text').textContent.includes('1 point')")
        page.wait_for_timeout(350)
        page.mouse.click(*at(0.6, 0.75))
        page.wait_for_function("document.querySelector('#toolbar-text').textContent.includes('direction')")
        want = page.evaluate("(() => { const p = window.planner.mapview.shapePoints(); return Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]); })()")
        t = page.inner_text('#toolbar-text')
        assert (f'{want:.2f} m' if want < 10 else f'{want:.1f} m') in t.replace('\u202f', ' ') or want >= 1000, (t, want)
        assert '90°' in t or '89°' in t or '91°' in t, t
        page.click('#tool-finish')
        page.wait_for_function("document.querySelector('#toolbar-text').textContent.startsWith('Measured')")
        assert page.evaluate("window.planner.mapview.kept()") == 1
        assert (page.evaluate(f"{DEBUG}.mode") or '').startswith('shape'), 'the tool stays on for the next measurement'
        # the next one, ended by a right click at the last point
        page.mouse.click(*at(0.4, 0.82))
        page.wait_for_timeout(350)
        page.mouse.click(*at(0.55, 0.82))
        page.wait_for_timeout(350)
        page.mouse.click(*at(0.55, 0.82), button='right')
        page.wait_for_function("window.planner.mapview.kept() === 2")
        page.wait_for_timeout(200)
        shot(page, f'{device}-measure')
        page.click('#tool-done')
        assert page.is_hidden('#toolbar') and page.evaluate("window.planner.mapview.marks()") == 0 and page.evaluate(f"{DEBUG}.mode") is None
        assert page.evaluate("window.planner.mapview.kept()") == 2 and page.is_visible('#measure-chip'), 'the measurements stay until cleared'
        assert page.get_attribute('#btn-distance', 'aria-pressed') == 'false'
        # a tap on a measurement left on the map shows what it says, to copy or take away
        page.wait_for_timeout(400)
        if page.is_visible('#inspector .in-close'):
            page.click('#inspector .in-close')            # the selection bar sits over the bottom of the map on a phone
            page.wait_for_selector('#inspector', state='hidden')
        page.mouse.click(*at(0.5, 0.75))
        page.wait_for_selector('#mark-facts')
        assert 'Length' in page.inner_text('#mark-facts')
        page.click('#mark-remove')
        page.wait_for_function("window.planner.mapview.kept() === 1")
        close_sheets(page)
        measure_btn(page, '#btn-area')
        page.wait_for_selector('#btn-area[aria-pressed="true"]', state='attached')
        for fx, fy in [(0.4, 0.7), (0.6, 0.7), (0.6, 0.8)]:
            page.mouse.click(*at(fx, fy))
            page.wait_for_timeout(350)
        assert 'm²' in page.inner_text('#toolbar-text') and 'around' in page.inner_text('#toolbar-text')
        page.click('#tool-finish')
        page.wait_for_function("document.querySelector('#toolbar-text').textContent.startsWith('Measured')")
        assert 'm²' in page.inner_text('#toolbar-text')
        page.keyboard.press('Escape')
        page.wait_for_function("document.querySelector('#toolbar').hidden")
        page.click('#measure-clear')
        assert page.evaluate("window.planner.mapview.kept()") == 0 and page.is_hidden('#measure-chip')
        measure_btn(page, '#btn-coords')
        page.mouse.click(*at(0.5, 0.75))
        page.wait_for_selector('#tool-details')
        t = page.inner_text('#toolbar-text')
        assert re.search(r'59\.\d{7}, 10\.\d{7}\. \d+\.\d\d E, \d+\.\d\d N', t), t
        page.click('#tool-details')
        page.wait_for_selector('#co-degrees')
        ll = page.inner_text('#co-degrees')
        close_sheets(page)
        # the tool stays on: more points, each marked; Done keeps them, and a tap on one shows its coordinates
        page.wait_for_timeout(400)
        page.mouse.click(*at(0.35, 0.65))
        page.wait_for_function("window.planner.mapview.kept() === 2")
        assert (page.evaluate(f"{DEBUG}.mode") or '').startswith('shape')
        shot(page, f'{device}-coordinates-kept')
        page.click('#tool-done')
        assert page.evaluate("window.planner.mapview.kept()") == 2 and page.is_visible('#measure-chip')
        page.wait_for_timeout(400)
        page.mouse.click(*at(0.35, 0.65))
        page.wait_for_selector('#co-degrees')
        assert page.locator('#mark-remove').count() == 1
        close_sheets(page)
        page.click('#measure-clear')
        assert page.evaluate("window.planner.mapview.kept()") == 0
        page.click('#btn-plan')
        page.click('.choice[data-key="goto"]')
        page.fill('#goto-input', 'somewhere')
        page.click('#goto-go')
        assert 'not two coordinates' in page.inner_text('#goto-note')
        page.fill('#goto-input', ll)
        page.keyboard.press('Enter')
        page.wait_for_selector('#toolbar:not([hidden])')
        page.wait_for_function("!document.querySelector('.sheet')")
        assert page.evaluate("window.planner.mapview.marks()") == 1
        assert ll in page.inner_text('#toolbar-text'), (ll, page.inner_text('#toolbar-text'))
        c = page.evaluate("window.planner.mapview.viewCenter()")
        m = re.search(r'(\d+\.\d\d) E, (\d+\.\d\d) N', page.inner_text('#toolbar-text'))
        assert abs(c[0] - float(m.group(1))) < 0.05 and abs(c[1] - float(m.group(2))) < 0.05, (c, m.groups())
        page.wait_for_timeout(300)
        shot(page, f'{device}-goto')
        page.click('#tool-done')
        page.evaluate("window.planner.mapview.setSnap(null)")
        page.evaluate("window.planner.mapview.fit(window.planner.mapview.allExtent())")
        page.wait_for_timeout(400)
        # notes: add one at a place, read it from its pin, mark it done, list, hide, delete
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.click('#btn-plan')
        page.click('.choice[data-key="note-add"]')
        page.wait_for_selector('#toolbar:not([hidden])')
        page.mouse.click(*at(0.5, 0.62))
        page.wait_for_selector('#note-text')
        page.fill('#note-text', 'Stone under the surface\nBy the corner of the barn')
        page.click('#note-save')
        page.wait_for_function("(window.planner.store.get().ws.notes || []).length === 1")
        note = page.evaluate("window.planner.store.get().ws.notes[0]")
        assert note['text'].startswith('Stone') and re.match(r'\d{4}-\d\d-\d\d$', note['date']) and page.evaluate("window.planner.mapview.notes()") == 1, note
        page.wait_for_timeout(300)
        shot(page, f'{device}-note')
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        pin = page.evaluate(f"window.planner.mapview.pixelOf({json.dumps(note['at'])})")
        page.mouse.click(box['x'] + pin[0], box['y'] + pin[1])
        page.wait_for_selector('#note-body')
        assert 'By the corner' in page.inner_text('#note-body')
        page.click('#note-done')
        page.wait_for_function("window.planner.store.get().ws.notes[0].done === true")
        page.evaluate("window.planner.notes.list()")
        page.wait_for_selector('#notes-list .choice')
        assert '✓ Stone' in page.inner_text('#notes-list')
        page.click('#notes-toggle')
        page.wait_for_function("window.planner.store.get().ws.notesOff === true && window.planner.mapview.notes() === 0")
        page.evaluate("window.planner.notes.list()")
        page.click('#notes-toggle')
        page.wait_for_function("window.planner.mapview.notes() === 1")
        page.evaluate(f"window.planner.notes.noteSheet('{note['id']}')")
        page.click('#note-delete')
        page.click('#confirm-yes')
        page.wait_for_function("!window.planner.store.get().ws.notes && window.planner.mapview.notes() === 0")
        # print at a fixed scale: A4 landscape 1:500; the page holds a map picture of the paper's size
        page.evaluate(f"window.planner.mapview.fit(window.planner.mapview.fieldExtent('{drawn['id']}'))")
        page.wait_for_timeout(500)
        page.evaluate("window.print = () => { window.__printed = (window.__printed || 0) + 1; }")
        page.click('#btn-plan')
        page.click('.choice[data-key="print"]')
        page.wait_for_selector('#print-form')
        assert page.evaluate("window.planner.mapview.marks()") == 1, 'the frame of the page is on the map'
        page.click('#print-scale [data-key="500"]')
        page.click('#print-paper [data-key="A4"]')
        page.click('#print-turn [data-key="true"]')
        assert '139 × 76 m' in page.inner_text('#print-form'), page.inner_text('#print-form')
        page.fill('#print-title', 'Barn and trials')
        page.click('#print-make')
        page.wait_for_selector('#print-go', timeout=40000)
        assert page.get_attribute('#printsheet', 'data-scale') == '500'
        dpr = page.evaluate("window.devicePixelRatio")
        cw = page.evaluate("document.querySelector('#print-canvas').width")
        assert abs(cw - round(1047 * min(dpr, 4000 / 1047))) <= 1, (cw, dpr)
        assert '1:500' in page.inner_text('#print-status') and '277 × 152 mm' in page.inner_text('#print-status')
        assert page.evaluate("window.planner.mapview.marks()") == 1, 'drawing the page leaves one frame'
        page.wait_for_timeout(300)
        shot(page, f'{device}-print')
        page.evaluate("window.__printed = 0")
        page.click('#print-go')
        assert page.evaluate("window.__printed") == 1, (device, page.evaluate("[window.__printed, document.querySelectorAll('#print-go').length]"))
        if device == 'desktop':
            page.emulate_media(media='print')
            page.wait_for_timeout(300)
            assert page.is_visible('#printsheet') and not page.is_visible('#map')
            assert 'Barn and trials' in page.inner_text('#printsheet') and '1:500' in page.inner_text('#printsheet')
            shot(page, 'print-page')
            page.emulate_media(media='screen')
        close_sheets(page)
        assert page.evaluate("window.planner.mapview.marks()") == 0

        # a point into a new layer, from the Add sheet; an area drawn here can be deleted again
        page.evaluate("window.planner.draw.start('points')")
        page.wait_for_function(f"{DEBUG}.mode === 'shape:0'")
        page.mouse.click(*at(0.5, 0.7))
        page.wait_for_selector('#dr-save')
        page.fill('#dr-name', 'Sensors')
        page.click('#dr-save')
        page.wait_for_function("Object.values(window.planner.store.get().ws.fields).some(f => f.name === 'Sensors' && f.layers[0].kind === 'points')")
        page.click('#draw-done')
        assert page.locator('#drawbar').is_hidden() and page.evaluate(f"{DEBUG}.mode") is None
        page.evaluate(f"window.planner.featureSheet({{ fieldId: '{drawn['id']}', layer: 0, index: 1 }})")
        page.wait_for_selector('#feature-remove')
        page.click('#feature-remove')
        page.wait_for_selector('#confirm-yes')
        assert page.inner_text('#confirm-yes') in ('Allow and delete', 'Delete')
        page.click('#confirm-yes')
        page.wait_for_function(f"window.planner.store.get().ws.fields['{drawn['id']}'].layers[0].count === 1")
        close_sheets(page)

        # satellite imagery: a source with a key becomes a background; the key stays out of the workspace
        open_settings(page)
        page.wait_for_selector('#sat-settings')
        page.click('#sat-preset [data-key="maptiler"]')
        page.wait_for_selector('#sat-key')
        assert page.is_disabled('#sat-save') and 'key is needed' in page.inner_text('#sat-problem')
        page.click('#sat-preset [data-key="custom_xyz"]')
        page.fill('#sat-url', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png?k={key}')
        page.fill('#sat-key', 'K1secret')
        page.fill('#sat-name', 'Farm satellite')
        assert page.is_enabled('#sat-save')
        n_tiles = len(tiles)
        page.click('#sat-save')
        page.wait_for_function("window.planner.store.get().ws.background === 'satellite'")
        close_sheets(page)
        page.wait_for_function(f"{DEBUG}.background === true")
        page.wait_for_timeout(700)
        assert any('k=K1secret' in u for u in tiles[n_tiles:]), 'tiles are asked for with the key'
        assert 'K1secret' not in page.evaluate("JSON.stringify(window.planner.store.get().ws)")
        P = panel(page, device)
        tab(page, P, 'map')
        assert page.locator(f'{P} [data-act="bg"][data-id="satellite"]').inner_text() == 'Farm satellite'
        close_sheets(page)
        page.reload()
        page.wait_for_function("window.planner && window.planner.store.get().ready && window.planner.store.get().backgrounds.some(b => b.id === 'satellite')")
        open_settings(page)
        page.click('#sat-preset [data-key="none"]')
        page.click('#sat-save')
        page.wait_for_function("!window.planner.store.get().backgrounds.some(b => b.id === 'satellite') && window.planner.store.get().ws.background !== 'satellite'")
        close_sheets(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")

        # controls are large enough to hit, and nothing in the top bar is cut off
        small = page.evaluate("""() => [...document.querySelectorAll('button')].filter(b => b.offsetParent && (b.offsetHeight < 28 || b.offsetWidth < 28)).map(b => b.id || b.className || b.textContent.trim().slice(0, 20))""")
        assert not small, small
        assert page.evaluate("document.querySelector('#btn-add').getBoundingClientRect().right <= innerWidth")
        ctx.close()

        # a project open in MGIS2X Manager is handed over with "On map" and arrives as a season
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx, [])
        page.goto(url + 'mgis2x/')
        assert page.is_hidden('#btn-map'), 'no project, no button'
        page.click('#btn-sample')
        page.wait_for_selector('#project:not([hidden])')
        assert page.evaluate("(() => { const r = document.querySelector('#btn-settings').getBoundingClientRect(); return r.right <= innerWidth; })()"), 'top bar fits'
        shot(page, f'{device}-handoff-from')
        page.click('#btn-map')
        page.wait_for_url('**/planner/')
        page.wait_for_function("window.planner && window.planner.store.get().ws.groups.length === 1")
        g = page.evaluate("window.planner.store.get().ws.groups[0]")
        assert g['name'] == 'Demo trials 2026' and len(g['fields']) > 3, g
        page.wait_for_function(f"{DEBUG}.vectors.length > 3")
        page.wait_for_timeout(600)
        shot(page, f'{device}-handoff-to')
        # nothing is left waiting: loading the address again by hand adds nothing and says so
        page.goto(url + 'planner/?handoff=1')
        page.wait_for_selector('.toast')
        assert 'did not arrive' in page.inner_text('.toast')
        assert page.evaluate("window.planner.store.get().ws.groups.length") == 1

        # a zipped shapefile and a GPX file come in as layers
        before = page.evaluate("Object.keys(window.planner.store.get().ws.fields).length")
        page.evaluate("""async () => {
          const { writeShapefile } = await import('./trial/export.js');
          const { makeZip } = await import('../mgis2x/zip.js');
          const sq = (x, y) => [[x, y], [x + 2, y], [x + 2, y + 8], [x, y + 8]];
          const s = writeShapefile('polygon', [sq(600000, 6620000), sq(600003, 6620000), sq(600006, 6620000)], [{ name: 'name', type: 'C', width: 8 }], [['A1'], ['A2'], ['A3']]);
          const prj = new TextEncoder().encode('PROJCS["ETRS_1989_UTM_Zone_32N",GEOGCS["GCS_ETRS_1989"],PROJECTION["Transverse_Mercator"]]');
          const zip = makeZip([{ name: 'Old plots.shp', bytes: s.shp }, { name: 'Old plots.shx', bytes: s.shx }, { name: 'Old plots.dbf', bytes: s.dbf }, { name: 'Old plots.prj', bytes: prj }]);
          const gpx = '<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="59.66" lon="10.77"><name>Logger 1</name></wpt><trk><name>Walk</name><trkseg><trkpt lat="59.66" lon="10.77"/><trkpt lat="59.661" lon="10.771"/></trkseg></trk></gpx>';
          window.__imp = planner.importLayerFiles([new File([zip], 'Old plots.zip'), new File([gpx], 'Survey.gpx')]);
        }""")
        for _ in range(2):
            page.wait_for_selector('.sheet .choice >> text=Demo trials 2026')
            page.click('.sheet .choice >> text=Demo trials 2026')
            page.wait_for_timeout(300)
        page.evaluate("window.__imp")
        fields = page.evaluate("Object.values(window.planner.store.get().ws.fields).map(f => [f.name, f.layers.map(l => [l.kind, l.count])])")
        assert len(fields) == before + 2, fields
        assert ['Old plots', [['plots', 3]]] in fields and ['Survey', [['lines', 1], ['points', 1]]] in fields, fields[-2:]

        # the same shapes with another name, order and values: not the same layer, so it is added without asking
        nf = len(fields)
        other = "window.__imp = (async () => { const { writeShapefile } = await import('./trial/export.js'); const sq = (x, y) => [[x, y], [x + 2, y], [x + 2, y + 8], [x, y + 8]]; const s = writeShapefile('polygon', [sq(600003, 6620000), sq(600000, 6620000), sq(600006, 6620000)], [{ name: 'name', type: 'C', width: 8 }], [['B1'], ['B2'], ['B3']]); const prj = new TextEncoder().encode('PROJCS[\"ETRS_1989_UTM_Zone_32N\",GEOGCS[\"GCS_ETRS_1989\"],PROJECTION[\"Transverse_Mercator\"]]'); return planner.importLayerFiles([new File([s.shp], 'Other name.shp'), new File([s.shx], 'Other name.shx'), new File([s.dbf], 'Other name.dbf'), new File([prj], 'Other name.prj')]); })(); 0"
        page.evaluate(other)
        page.wait_for_selector('.sheet .choice >> text=Demo trials 2026')
        assert page.locator('.sheet .choice[data-key="skip"]').count() == 0, 'only an exact copy is asked about'
        page.click('.sheet .choice >> text=Demo trials 2026')
        page.evaluate("window.__imp")
        assert page.evaluate("Object.keys(window.planner.store.get().ws.fields).length") == nf + 1
        # exactly the same layer again: it is here already, and is not added twice unless asked for
        again = "window.__imp = (async () => { const { writeShapefile } = await import('./trial/export.js'); const sq = (x, y) => [[x, y], [x + 2, y], [x + 2, y + 8], [x, y + 8]]; const s = writeShapefile('polygon', [sq(600000, 6620000), sq(600003, 6620000), sq(600006, 6620000)], [{ name: 'name', type: 'C', width: 8 }], [['A1'], ['A2'], ['A3']]); const prj = new TextEncoder().encode('PROJCS[\"ETRS_1989_UTM_Zone_32N\",GEOGCS[\"GCS_ETRS_1989\"],PROJECTION[\"Transverse_Mercator\"]]'); return planner.importLayerFiles([new File([s.shp], 'Old plots.shp'), new File([s.shx], 'Old plots.shx'), new File([s.dbf], 'Old plots.dbf'), new File([prj], 'Old plots.prj')]); })(); 0"
        page.evaluate(again)
        page.wait_for_selector('.sheet .choice[data-key="skip"]')
        assert 'is here already' in page.inner_text('.sheet >> nth=-1') and 'Old plots' in page.inner_text('.sheet >> nth=-1')
        page.click('.sheet .choice[data-key="skip"]')
        page.evaluate("window.__imp")
        assert page.evaluate("Object.keys(window.planner.store.get().ws.fields).length") == nf + 1
        close_sheets(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # the list of doubles finds the pair, whatever the names, and removes the extra one
        open_settings(page)
        page.click('#set-doubles')
        page.wait_for_selector('#dup-list .dupset')
        pair = page.locator('.dupset[data-kind="same"]:has-text("Other name")')
        assert pair.count() == 1 and 'Old plots' in pair.inner_text() and 'different names' in pair.inner_text(), page.inner_text('#dup-list')
        # at a glance: the same shapes in green, the other names and labels called out in orange, without comparing
        assert pair.get_attribute('data-clean') == 'false' and 'odd' in pair.get_attribute('class')
        assert pair.locator('.dupfacet.same[data-facet="shapes"]').count() == 1
        assert pair.locator('.dupfacet.unexpected[data-facet="name"]').count() == 1
        assert pair.locator('.dupfacet.unexpected[data-facet="labels"]').count() == 1
        assert pair.locator('.dupfacet.expected[data-facet="source"]').count() == 1
        assert 'Compare before you remove one' in pair.locator('.dupverdict').inner_text()
        ok, warn = page.evaluate("[getComputedStyle(document.querySelector('.dupfacet.same')).color, getComputedStyle(document.querySelector('.dupfacet.unexpected')).color]")
        assert ok != warn, (ok, warn)
        page.wait_for_timeout(300)
        shot(page, f'{device}-doubles')
        # the doubles take the room they need: the whole width on a phone, wide on a computer
        w, vw = page.evaluate("[document.querySelector('.sheet.roomy').getBoundingClientRect().width, innerWidth]")
        assert w >= min(vw - 2, 900) or (vw >= 700 and w >= vw - 120), (w, vw)
        # the rules are explained; a season can be left out
        page.click('#dup-rules summary')
        assert 'centimetre' in page.inner_text('#dup-rules') and 'labels' in page.inner_text('#dup-rules')
        if page.evaluate('window.planner.store.get().ws.groups.length') > 1:
            first = page.get_attribute('#dup-seasons [data-season]:not([data-season="*"])', 'data-season')
            page.click(f'#dup-seasons [data-season="{first}"]')
            page.wait_for_selector(f'#dup-seasons [data-season="{first}"][aria-pressed="true"]')
            page.click('#dup-seasons [data-season="*"]')
            page.wait_for_selector('#dup-seasons [data-season="*"][aria-pressed="true"]')
        else:
            assert page.locator('#dup-seasons').count() == 0
        pair = page.locator('.dupset[data-kind="same"]:has-text("Other name")')
        # compare: only the pair on the map, then side by side; the workspace is not changed
        before = page.evaluate("window.planner.store.get().ws")
        pair.locator('[data-dup="compare"]').click()
        page.wait_for_selector('#compare-bar')
        only = page.evaluate("window.planner.mapview.getOnly()")
        assert only and len(only) == 2, only
        assert page.evaluate("window.planner.mapview.debug().vectors.filter(v => v.visible).every(v => " + json.dumps(only) + ".includes(v.key.split(':')[0]))")
        page.click(f'#compare-bar [data-cmp="{only[1]}"]')
        assert page.evaluate("window.planner.mapview.getOnly().length") == 1
        page.click('#compare-table')
        page.wait_for_selector('#compare-summary tr[data-row="name"].differ')
        assert page.locator('#compare-summary tr[data-row="shapes"].differ').count() == 0
        assert 'HTML' not in page.inner_text('#compare-shapes') and page.locator('#compare-shapes tbody tr').count() >= 1
        page.wait_for_timeout(300)
        shot(page, f'{device}-compare-doubles')
        close_sheets(page)
        page.click('#compare-back')
        page.wait_for_selector('#dup-list .dupset')
        assert page.evaluate("window.planner.mapview.getOnly()") is None and page.locator('#compare-bar').count() == 0
        assert page.evaluate("window.planner.store.get().ws") == before
        pair = page.locator('.dupset[data-kind="same"]:has-text("Other name")')
        # sets are grouped by how they differ; a group is ticked at once and handled from the bar at the top
        grp = page.locator('.dupgroup:has(.dupset:has-text("Other name"))')
        assert grp.count() == 1 and 'Also differ' in grp.locator('.dupgrouphead').inner_text(), page.inner_text('#dup-list')
        assert page.is_disabled('#dup-keep-ticked')
        grp.locator('[data-dup="tick-group"]').check()
        page.wait_for_selector('#dup-count:has-text("ticked")')
        assert page.locator('.dupset:has-text("Other name") [data-dup="tick"]').is_checked()
        # the list is drawn again in place: the same sheet, where it was scrolled
        page.evaluate("document.querySelector('#dup-list').closest('.sheet-body').dataset.mark = 'same'")
        page.click('#dup-keep-ticked')
        page.click('#confirm-yes')
        page.wait_for_function(f"Object.keys(window.planner.store.get().ws.fields).length === {nf}")
        page.wait_for_function("!document.querySelector('.dupset') || ![...document.querySelectorAll('.dupset')].some(e => e.textContent.includes('Other name'))")
        assert page.evaluate("document.querySelector('#dup-list')?.closest('.sheet-body')?.dataset.mark") == 'same', 'the sheet is not opened again'
        close_sheets(page)

        # a backup to a folder and back: seasons, layers, styles and guide lines return as they were
        page.evaluate("window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('bk-test', { create: true })")
        was = page.evaluate("(() => { const w = window.planner.store.get().ws; return { groups: w.groups.map(g => [g.name, g.fields.length, !!g.permanent]), fields: Object.keys(w.fields).length, guides: (w.guides || []).length }; })()")
        page.click('#btn-add')
        page.click('#add-backup')
        page.wait_for_selector('#bk-folder')
        page.wait_for_timeout(300)
        shot(page, f'{device}-backup')
        page.click('#bk-folder')
        page.wait_for_function("document.querySelector('#bk-status')?.textContent.startsWith('Done')")
        kept = page.evaluate("(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('bk-test'); const out = []; for await (const [n, hd] of d.entries()) { const inner = []; for await (const [m] of hd.entries()) inner.push(m); out.push([n, inner]); } return out; })()")
        assert len(kept) == 1 and kept[0][0].startswith('planner-backup_') and 'planner-backup.json' in kept[0][1], kept
        close_sheets(page)
        page.evaluate("(() => { const s = window.planner.store, w = s.get().ws; s.set({ ws: { ...w, groups: w.groups.slice(0, 1), guides: [] } }); })()")
        page.click('#btn-add')
        page.click('#add-backup')
        page.click('#bk-open-folder')
        page.click('#confirm-yes')
        page.wait_for_selector('.toast >> text=Restored')
        now = page.evaluate("(() => { const w = window.planner.store.get().ws; return { groups: w.groups.map(g => [g.name, g.fields.length, !!g.permanent]), fields: Object.keys(w.fields).length, guides: (w.guides || []).length }; })()")
        assert now == was, (was, now)
        assert page.evaluate(f"{DEBUG}.vectors.length") > 0
        close_sheets(page)

        # seasons as MiniGIS files: one season as a file that reads back, every season as a zip
        page.click('#btn-add')
        page.click('#add-backup')
        page.wait_for_selector('#bk-mgis-season')
        with page.expect_download() as dl:
            page.click('#bk-mgis-season')
        mg = dl.value
        assert mg.suggested_filename.endswith('.mgis2x'), mg.suggested_filename
        with open(mg.path(), 'rb') as fh:
            raw = list(fh.read())
        back = page.evaluate("async (raw) => { const { readProject } = await import('../mgis2x/reader.js'); const p = readProject(new Uint8Array(raw)); return { epsg: p.epsg, layers: p.layers.length, shapes: p.layers.reduce((n, l) => n + l.count, 0) }; }", raw)
        assert back['layers'] > 0 and back['shapes'] > 0 and back['epsg'] == page.evaluate("window.planner.store.get().ws.zone"), back
        assert f"{back['layers']} layer" in page.evaluate("document.querySelector('#bk-status').textContent")
        with page.expect_download() as dl:
            page.click('#bk-mgis-all')
        assert dl.value.suggested_filename == 'All seasons.mgis2x', dl.value.suggested_filename
        if page.evaluate("window.planner.store.get().ws.groups.filter(g => !g.permanent).length") > 1:
            with page.expect_download() as dl:
                page.click('#bk-mgis-seasons')
            assert dl.value.suggested_filename.endswith('.zip'), dl.value.suggested_filename
        page.locator('#bk-mgis').scroll_into_view_if_needed()
        shot(page, f'{device}-mgis-files')
        close_sheets(page)

        # one folder shared with colleagues: shared into it, opened from it, and what is new is taken later
        page.evaluate("window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test', { create: true })")
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.click('#btn-add')
        page.click('#add-backup')
        page.wait_for_selector('#bk-share')
        page.click('#bk-share')
        page.wait_for_function("document.querySelector('#bk-status')?.textContent.startsWith('Shared')")
        page.wait_for_selector('#bk-share-again')
        LYING = "(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test'); const out = []; for await (const [n] of d.entries()) out.push(n); return out; })()"
        # a save that follows at once may still be writing: the browser's .crswap is its unfinished file, gone when it is done
        page.wait_for_function(f"{LYING}.then(ns => !ns.some(n => n.endsWith('.crswap')))", timeout=30000)
        # editing.json only says who edits the master now; it is written when editing starts, which may be before or after this
        # (its own unfinished .crswap can show up at any moment for the same reason)
        lying = [n for n in page.evaluate(LYING) if not n.startswith('editing.json')]
        assert sorted(lying) == ['history', 'planner-backup.json'], lying       # the backup, and its dated copies
        shot(page, f'{device}-shared')
        close_sheets(page)
        page.evaluate("(() => { const s = window.planner.store, w = s.get().ws; s.set({ ws: { ...w, groups: w.groups.slice(0, 1), guides: [] } }); })()")
        page.click('#btn-add')
        page.click('#add-backup')
        page.click('#bk-open-shared')
        page.click('#confirm-yes')
        page.wait_for_selector('.toast >> text=Restored')
        now = page.evaluate("(() => { const w = window.planner.store.get().ws; return { groups: w.groups.map(g => [g.name, g.fields.length, !!g.permanent]), fields: Object.keys(w.fields).length, guides: (w.guides || []).length }; })()")
        assert now == was, (was, now)
        page.wait_for_function("window.planner.backup.shared().then(s => s?.role === 'open')")
        assert page.evaluate("window.planner.backup.checkShared()") is False, 'nothing new in the folder yet'
        # the colleague who shares writes a newer version: it is noticed at the start and taken with one button
        page.evaluate("(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('shared-test'); const fh = await d.getFileHandle('planner-backup.json'); const j = JSON.parse(await (await fh.getFile()).text()); j.saved = new Date(Date.now() + 60000).toISOString(); j.workspace.workspace.groups[0].name = 'Renamed by a colleague'; const w = await fh.createWritable(); await w.write(JSON.stringify(j)); await w.close(); })()")
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        assert page.evaluate("window.planner.backup.checkShared()") is True
        page.wait_for_selector('.toast >> text=newer version')
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        page.click('#btn-add')
        page.click('#add-backup')
        page.click('#bk-update')
        page.click('#confirm-yes')
        page.wait_for_selector('.toast >> text=Restored')
        assert page.evaluate("window.planner.store.get().ws.groups[0].name") == 'Renamed by a colleague'
        page.evaluate(f"(() => {{ const s = window.planner.store, w = s.get().ws; s.set({{ ws: {{ ...w, groups: w.groups.map((g, i) => i ? g : {{ ...g, name: '{was['groups'][0][0]}' }}) }} }}); }})()")
        close_sheets(page)

        # misplaced shapes: one at 0, 0 and one in degrees do not drag the zoom out to Africa, and can be put right
        page.wait_for_timeout(600)      # the zoom to everything that follows a restore is over
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        op = page.evaluate("Object.values(window.planner.store.get().ws.fields).find(f => f.name === 'Old plots').id")
        page.evaluate(f"(() => {{ const f = window.planner.shapes()['{op}'][0].features; window.planner.updateLayer('{op}', 0, {{ features: [...f, {{ coords: [[0, 0], [0, 0], [0, 0]], label: 'Z', attrs: {{}} }}, {{ coords: [[10.7800, 59.7000], [10.7801, 59.7000], [10.7801, 59.7001]], label: 'D', attrs: {{}} }}] }}); }})()")
        page.wait_for_function(f"window.planner.store.get().ws.fields['{op}'].layers[0].count === 5")
        page.evaluate("window.planner.store.set({ expanded: new Set(window.planner.store.get().ws.groups.map(g => g.id)) })")
        P = panel(page, device)
        # a click on a layer in the list: the list keeps its scroll, nothing stays selected on the map, the layer flashes
        flashes = page.evaluate("window.planner.mapview.flashes()")
        page.eval_on_selector(f'{P} [data-act="f-zoom"][data-id="{op}"]', 'el => el.scrollIntoView({ block: "end" })')
        page.wait_for_timeout(100)
        top0 = page.evaluate("p => p === '#panel' ? document.querySelector(p).scrollTop : -1", P)
        page.click(f'{P} [data-act="f-zoom"][data-id="{op}"]')
        page.wait_for_function("n => window.planner.mapview.flashes() > n", arg=flashes)
        assert page.evaluate("window.planner.mapview.debug().picked") == 0, 'nothing stays selected on the map'
        if top0 >= 0:
            page.wait_for_timeout(200)
            assert abs(page.evaluate("document.querySelector('#panel').scrollTop") - top0) <= 1, ('the list keeps its scroll', top0, page.evaluate("document.querySelector('#panel').scrollTop"))
            # the heads stay: the section's at the top, the season that is scrolling past right under it, until its rows have gone by
            stuck = page.evaluate("""(() => {
              const p = document.querySelector('#panel'), sec = p.querySelector('.psection'), head = p.querySelector(':scope > .ptop');
              const grp = [...sec.querySelectorAll(':scope > .pgrp')].find(g => g.scrollHeight > 300) || sec.querySelector(':scope > .pgrp');
              p.scrollTop += grp.getBoundingClientRect().top - p.getBoundingClientRect().top - head.offsetHeight + Math.min(150, grp.offsetHeight - 120);
              const top = p.getBoundingClientRect().top;
              return [head.getBoundingClientRect().top - top, grp.querySelector('.pghead').getBoundingClientRect().top - top, head.offsetHeight, !!document.querySelector('#perm-types, #season-types'), getComputedStyle(sec).getPropertyValue('--sh'), head.className, grp.offsetHeight, grp.getBoundingClientRect().top - top, p.scrollTop, p.scrollHeight - p.clientHeight];
            })()""")
            assert abs(stuck[0]) <= 1 and abs(stuck[1] - float(stuck[4].replace('px', ''))) <= 1 and stuck[1] >= stuck[2] - 1 and stuck[3], stuck
            # the top of the list never scrolls away: the next section's head stacks under it
            stack = page.evaluate("""(() => {
              const p = document.querySelector('#panel'), top = p.querySelector(':scope > .ptop'), sec = p.querySelectorAll(':scope > .psection')[1];
              if (!sec) return null;
              p.scrollTop += sec.getBoundingClientRect().top - p.getBoundingClientRect().top + 40;
              if (sec.querySelector('.pshead').classList.contains('loose')) return null;
              const t = p.getBoundingClientRect().top;
              return [top.getBoundingClientRect().top - t, sec.querySelector('.pshead').getBoundingClientRect().top - t, top.offsetHeight];
            })()""")
            assert stack is None or (abs(stack[0]) <= 1 and abs(stack[1] - stack[2]) <= 1), stack
        page.wait_for_selector('#strays-open')
        page.wait_for_timeout(600)
        page.wait_for_function("window.planner.mapview.map.getView().getResolution() < 1")     # the view stays on the plots
        assert 'left out of the zoom' in page.inner_text('.toast.warn')
        close_sheets(page)
        page.click('#strays-open')
        page.wait_for_selector('#strays-list .st-text')
        text = page.inner_text('#strays-list .st-text')
        assert '2 of 5 shapes' in text and '1 at 0, 0' in text and '1 with coordinates in degrees' in text, text
        page.wait_for_timeout(300)
        shot(page, f'{device}-misplaced')
        page.click('#strays-list [data-st="degrees"]')
        page.wait_for_function(f"window.planner.shapes()['{op}'][0].features[4].coords[0][0] > 100000")
        fixed = page.evaluate(f"window.planner.shapes()['{op}'][0].features[4].coords[0]")
        assert abs(fixed[0] - 600000) < 20000 and abs(fixed[1] - 6620000) < 20000, fixed
        page.wait_for_selector('#strays-list [data-st="delete"]')
        assert page.locator('#strays-list [data-st="degrees"]').count() == 0
        page.click('#strays-list [data-st="delete"]')
        page.click('#confirm-yes')
        page.wait_for_function(f"window.planner.store.get().ws.fields['{op}'].layers[0].count === 4")
        assert page.evaluate(f"window.planner.straysOf('{op}').length") == 0
        close_sheets(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        # a whole layer in degrees that says metres: asked about as soon as it comes in, and read as degrees
        page.evaluate("window.__imp = (async () => { const { writeShapefile } = await import('./trial/export.js'); const s = writeShapefile('line', [[[10.78, 59.70], [10.781, 59.701]], [[10.782, 59.70], [10.783, 59.701]]], [{ name: 'name', type: 'C', width: 8 }], [['L1'], ['L2']]); const prj = new TextEncoder().encode('PROJCS[\"ETRS_1989_UTM_Zone_32N\",GEOGCS[\"GCS_ETRS_1989\"],PROJECTION[\"Transverse_Mercator\"]]'); return planner.importLayerFiles([new File([s.shp], 'Lost lines.shp'), new File([s.shx], 'Lost lines.shx'), new File([s.dbf], 'Lost lines.dbf'), new File([prj], 'Lost lines.prj')]); })(); 0")
        page.wait_for_selector('.sheet .choice >> text=Demo trials 2026')
        page.click('.sheet .choice >> text=Demo trials 2026')
        page.evaluate("window.__imp")
        page.wait_for_selector('#strays-list [data-st="degrees"]')
        assert 'West Africa' in page.inner_text('#strays-list') and page.locator('#strays-list [data-st="delete"]').count() == 0
        page.click('#strays-list [data-st="degrees"]')
        page.wait_for_function("(() => { const f = Object.values(window.planner.store.get().ws.fields).find(x => x.name === 'Lost lines'); const c = window.planner.shapes()[f.id][0].features[0].coords[0]; return Math.abs(c[0] - 600000) < 20000 && Math.abs(c[1] - 6620000) < 20000; })()")
        close_sheets(page)
        ctx.close()

finish('map', errors)
