"""Seasons, switches, styling, layer files and the workspace file, at phone, tablet and desktop size."""
import json
import os
import subprocess
import tempfile

from common import ROOT, browser, finish, open_page, sample_file, server, shot, stand_in_tiles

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


def panel(page, device):
    """The layer list: beside the map on wide screens, in a sheet on narrow ones."""
    if device == 'desktop' or device == 'tablet':
        return '#panel'
    if page.locator('.sheet .panelbody').count() == 0:
        page.click('#btn-layers')
        page.wait_for_selector('.sheet .panelbody')
    return '.sheet .panelbody'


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
        assert page.inner_text(f'{P} #psum') == '1 of 1 season'
        assert page.locator(f'{P} .prow[data-field]').count() == 6
        assert '48 plots, 12 AB lines' in page.inner_text(f'{P} .prow[data-field] >> nth=0')
        page.wait_for_timeout(500)
        shot(page, f'{device}-season')

        # switches: one layer type, one field, the whole season
        assert vis(page, 'ab') == 4 and vis(page, 'plots') == 4
        page.click(f'{P} [data-act="t-toggle"][data-type="ab"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.kind === 'ab' && v.visible).length === 0")
        assert vis(page, 'plots') == 4
        page.click(f'{P} .prow[data-field] >> nth=0 >> [data-act="f-toggle"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.kind === 'plots' && v.visible).length === 3")
        page.click(f'{P} [data-act="g-toggle"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.visible).length === 0")
        assert page.inner_text(f'{P} #psum') == '0 of 1 season'
        page.click(f'{P} [data-act="g-toggle"]')
        page.click(f'{P} .prow[data-field] >> nth=0 >> [data-act="f-toggle"]')
        page.click(f'{P} [data-act="t-toggle"][data-type="ab"]')
        page.wait_for_function(f"{DEBUG}.vectors.filter(v => v.visible).length === 10")

        # a second season; a layer file asks which season; a KML and a broken file
        page.click(f'{P} [data-act="new-group"]')
        page.fill('#name-input', 'Season 2025')
        page.click('#name-save')
        page.wait_for_function("window.planner.store.get().ws.groups.length === 2")
        close_sheets(page)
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
        page.mouse.click(box['x'] + px[0], box['y'] + px[1])
        page.wait_for_selector('#feature-table')
        assert 'ENTRY' in page.inner_text('#feature-table') and 'cannot be moved or changed' in page.inner_text('.sheet')
        shot(page, f'{device}-plot')
        close_sheets(page)

        # background: none stops every tile request; the choice is remembered
        P = panel(page, device)
        assert len(tiles) > 0, 'background tiles were requested'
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
        ctx.close()

finish('map', errors)
