"""A layer, or the ticked layers, saved as a MiniGIS project (.mgis2x) from their menus, read back as a project."""
import json
import subprocess

from common import ROOT, browser, finish, open_page, sample_file, server, shot, stand_in_tiles

errors = []
sample = sample_file()
READ = """
import { readProject } from './mgis2x/reader.js';
import { readFileSync } from 'node:fs';
const p = readProject(new Uint8Array(readFileSync(process.argv[1])));
console.log(JSON.stringify({ name: p.name, epsg: p.epsg, layers: p.layers.map((l) => [l.sourceName, l.type, l.count, l.folder]) }));
"""


def read(path):
    out = subprocess.run(['node', '--input-type=module', '-e', READ, path], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


with server() as url, browser() as b:
    ctx, page = open_page(b, 'desktop', 'about:blank', errors)
    stand_in_tiles(ctx)
    page.set_default_timeout(8000)
    page.goto(url + 'planner/')
    page.wait_for_selector('#empty:not([hidden])')
    page.set_input_files('#file-layers', sample)
    page.wait_for_function("window.planner.mapview.debug().vectors.length === 10")
    P = '#panel'
    first = page.inner_text(f'{P} .prow[data-field] >> nth=0 >> .pname')

    # one layer from its menu
    page.click(f'{P} .prow[data-field] >> nth=0 >> [data-act="f-menu"]')
    shot(page, 'mgis-layer-menu')
    with page.expect_download() as dl:
        page.click('.choice[data-key="mgis2x"]')
    d = dl.value
    assert d.suggested_filename == f'{first}.mgis2x', d.suggested_filename
    p = read(d.path())
    assert p['name'] == first and p['epsg'] == 25832, p
    assert [l[0] for l in p['layers']] == [f'{first}.shp', f'{first}_AB.shp'], p
    assert all(l[3] == '' for l in p['layers']), 'one layer sits at the top of the project'
    page.wait_for_selector('.toast:has-text("Saved")')

    # the ticked layers from the menu of the ticks
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
    for n in (1, 2):
        page.click(f'{P} .prow[data-field] >> nth={n} >> [data-act="f-pick"]') if page.locator(f'{P} .prow[data-field] >> nth={n} >> [data-act="f-pick"]').count() else page.evaluate(
            "n => { const s = window.planner.store, ids = [...document.querySelectorAll('#panel .prow[data-field]')].map(r => r.dataset.field); s.set({ picked: new Set([...s.get().picked, ids[n]]) }); }", n)
    page.wait_for_function("window.planner.store.get().picked.size === 2")
    page.click(f'{P} [data-act="bulk"]')
    with page.expect_download() as dl:
        page.click('.choice[data-key="mgis2x"]')
    p = read(dl.value.path())
    assert dl.value.suggested_filename == 'Demo trials 2026.mgis2x', dl.value.suggested_filename
    assert len(p['layers']) == 4 and all(l[3] == '' for l in p['layers']), p
    assert page.evaluate("window.planner.store.get().picked.size") == 0, 'the saved layers are no longer ticked'

    # a trial from its own menu: its plots and its lines
    ctx, page = open_page(b, 'desktop', 'about:blank', errors)
    stand_in_tiles(ctx)
    page.goto(url + 'planner/')
    page.wait_for_selector('#empty:not([hidden])')
    page.click('#btn-sample')
    page.wait_for_selector('#modebar:not([hidden])')
    page.evaluate("(() => { const v = planner.mapview.map.getView(); v.setCenter(ol.proj.transform([10.77, 59.66], 'EPSG:4326', v.getProjection())); v.setResolution(2); })()")
    page.wait_for_timeout(200)
    box = page.locator('#map').bounding_box()
    page.mouse.click(box['x'] + box['width'] / 3, box['y'] + box['height'] / 2)
    page.wait_for_function("Object.values(window.planner.store.get().ws.fields).some(f => f.trial)")
    tid, tname = page.evaluate("(() => { const f = Object.values(window.planner.store.get().ws.fields).find(f => f.trial); return [f.id, f.name]; })()")
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
    page.click(f'{P} .prow[data-field="{tid}"] [data-act="f-menu"]')
    with page.expect_download() as dl:
        page.click('.choice[data-key="mgis2x"]')
    p = read(dl.value.path())
    assert p['name'] == tname and [l[1] for l in p['layers']][0] == 'polygon' and p['layers'][0][2] > 0, p

finish('mgis_layers', errors)
