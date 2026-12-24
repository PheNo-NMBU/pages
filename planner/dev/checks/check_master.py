"""From one's own copy to the master of a shared folder, where a layer holds fewer shapes than the copy: the map shows the
master's shapes and stays drawn after a click on that layer (it went grey: shapes of the copy were styled with the
master's list). And one layer or picture that cannot be drawn leaves the rest of the map as it is, and is named."""
import os

from common import ROOT, browser, finish, open_page, sample_file, server, shot, stand_in_tiles

errors = []
WS = 'window.planner.store.get().ws'
PICKER = "window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('sh', { create: true })"
# how many of the map's sampled pixels are drawn: 0 is the grey map
INK = """(() => { const m = window.planner.mapview.map; m.renderSync(); let n = 0;
  for (const c of m.getViewport().querySelectorAll('canvas')) { if (!c.width) continue; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 40) if (d[i]) n++; }
  return n; })()"""
# an editor takes ten plots out of a layer of the master while this browser has its own copy open
FEWER = """async (id) => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('sh'), h = await d.getFileHandle('planner-backup.json');
  const all = JSON.parse(await (await h.getFile()).text());
  const find = (o) => { for (const [k, v] of Object.entries(o)) { if (k === id && Array.isArray(v)) return v; const r = v && typeof v === 'object' ? find(v) : null; if (r) return r; } return null; };
  const layer = find(all)[0]; layer.features = layer.features.slice(0, -10);
  const w = await h.createWritable(); await w.write(JSON.stringify(all)); await w.close(); return layer.features.length; }"""


def drawn(page, fid, n=0):
    return page.evaluate(f"window.planner.mapview.debug().vectors.find(v => v.key === '{fid}:{n}').n")


with server() as url, browser() as b:
    ctx, page = open_page(b, 'desktop', 'about:blank', errors)
    stand_in_tiles(ctx)
    ctx.add_init_script(PICKER)
    page.goto(url + 'planner/')
    page.wait_for_function("window.planner && window.planner.store.get().ready")
    page.set_input_files('#file-layers', sample_file())
    page.wait_for_function(f"Object.keys({WS}.fields).length >= 2", timeout=60000)
    page.evaluate("window.planner.backup.open()")
    page.click('#bk-share')
    page.wait_for_function("document.querySelector('#bk-status')?.textContent.startsWith('Shared')", timeout=60000)
    page.evaluate("document.querySelectorAll('.sheet [aria-label=\"Close\"]').forEach(x => x.click())")
    page.evaluate("window.planner.backup.setMode('view')")
    page.evaluate("window.planner.backup.startCopy()")
    page.wait_for_selector('.toast >> text=Your own copy is')
    fid = page.evaluate(f"Object.keys({WS}.fields)[0]")
    before = drawn(page, fid)
    fewer = page.evaluate(FEWER, fid)
    assert fewer == before - 10, (before, fewer)

    page.evaluate("window.planner.backup.viewMaster()")
    page.wait_for_selector('.toast >> text=Restored', timeout=60000)
    page.wait_for_function(f"window.planner.mapview.debug().vectors.find(v => v.key === '{fid}:0').n === {fewer}")
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
    page.evaluate(f"window.planner.store.set({{ panelTab: 'layers', expanded: new Set({WS}.groups.map(g => g.id)) }})")
    page.locator(f'.prow[data-field="{fid}"]').first.click(position={'x': 90, 'y': 12})
    page.wait_for_timeout(1200)      # the zoom, and the first frames after it
    assert page.evaluate(INK) > 1000, 'the map is grey after a click on a layer of the master'
    assert page.evaluate("window.planner.mapview.debug().failed") == []
    shot(page, 'master-after-click')
    # and back to the copy, which holds the ten plots
    page.evaluate("window.planner.backup.openMyCopy()")
    page.wait_for_function(f"window.planner.mapview.debug().vectors.find(v => v.key === '{fid}:0').n === {before}", timeout=60000)
    assert page.evaluate(INK) > 1000

    # a layer that cannot be drawn: the background and the other layers are, and the user is told which one it is
    page.evaluate(f"""(() => {{ const P = window.planner, m = P.mapview.map;
      const bad = m.getLayers().getArray().find(l => l.get('ref')?.fieldId === '{fid}');
      bad.getRenderer().prepareFrame = () => {{ throw new Error('made to fail'); }}; m.renderSync(); }})()""")
    page.wait_for_selector('.toast >> text=could not be drawn fully')
    assert page.evaluate("window.planner.mapview.debug().failed") == [f'{fid}:0']
    assert page.evaluate(INK) > 1000, 'one bad layer blanks the map'
    # a picture that cannot be drawn is no different
    page.set_input_files('#file-images', os.path.join(ROOT, 'planner', 'tests', 'fixtures', 'geo-lzw.tif'))
    page.wait_for_function("window.planner.mapview.debug().images.length === 1", timeout=60000)
    page.evaluate("""(() => { const m = window.planner.mapview.map, bad = m.getLayers().getArray().find(l => l.get('image'));
      const fail = (l) => l.getLayers ? l.getLayers().forEach(fail) : (l.getRenderer().prepareFrame = () => { throw new Error('made to fail'); });
      fail(bad); m.renderSync(); })()""")
    page.wait_for_function("window.planner.mapview.debug().failed.length === 2")
    assert page.evaluate(INK) > 1000, 'one bad picture blanks the map'

finish('master', errors)
