"""Draws the pictures of the guide from the planner itself, once in each language:
guide/*.png for guide.html and guide/nb/*.png for guide.nb.html. Everything in them is invented.

    python planner/dev/guide-pictures.py            both languages
    python planner/dev/guide-pictures.py nb         one of them
"""
import math
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'checks'))
from PIL import Image, ImageDraw
from common import browser, finish, open_page, sample_file, server, stand_in_tiles

FOLDERS = {'en': os.path.join(HERE, '..', 'guide'), 'nb': os.path.join(HERE, '..', 'guide', 'nb')}
NAME = {'en': 'Oats 2027', 'nb': 'Havre 2027'}
NO_TOASTS = "document.querySelectorAll('.toast').forEach((t) => t.remove())"
FIELD = "Object.values(planner.store.get().ws.fields).find((f) => f.trial)"


def start(b, base, device, lang, errors):
    ctx, page = open_page(b, device, 'about:blank', errors, lang=lang)
    stand_in_tiles(ctx)
    page.goto(base + 'planner/')
    page.wait_for_function("window.planner && planner.store.get().ready")
    page.set_default_timeout(10000)
    return ctx, page


def picture(page, lang, name, toasts=False):
    page.mouse.move(2, 2)
    page.wait_for_timeout(500)
    if not toasts:
        page.evaluate(NO_TOASTS)
    os.makedirs(FOLDERS[lang], exist_ok=True)
    path = os.path.join(FOLDERS[lang], name + '.png')
    page.screenshot(path=path)
    Image.open(path).convert('RGB').quantize(192).save(path)      # a fourth of the size, and it looks the same


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(120)


def design(page, lang):
    """The builder with 72 small plots in blocks of two rows."""
    page.evaluate("() => { planner.trials.openBuilder(); }")
    page.wait_for_selector('#tb-preview svg')
    if page.is_visible('#tb-designs'):
        page.locator('#tb-designs [data-design="Small plots 1.5 x 8 m"]').click()
    for key, value in (('rows', '6'), ('cols', '12'), ('width', '1.5'), ('length', '8'), ('way', '2'), ('rowsPerBlock', '2'), ('blockGap', '3')):
        page.fill(f'#tb-{key}', value)
    page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 72")
    page.fill('#tb-name', NAME[lang])


def place(page):
    page.click('#tb-place')
    page.wait_for_function(f"!!{FIELD}")
    fid = page.evaluate(f"{FIELD}.id")
    page.wait_for_function("id => planner.mapview.debug().vectors.some(v => v.key === id + ':0')", arg=fid)
    page.wait_for_selector('#pos-tab-move')
    return fid


def fit(page, fid, cover):
    page.evaluate("([id, c]) => planner.mapview.fit(planner.mapview.fieldExtent(id), false, c)", [fid, cover])
    page.wait_for_timeout(400)


def pixel(page, coord):
    return page.evaluate("c => { const m = planner.mapview.map, r = m.getTargetElement().getBoundingClientRect(), p = m.getPixelFromCoordinate(c); return [p[0] + r.left, p[1] + r.top]; }", coord)


def on_a_pc(b, base, lang, errors):
    ctx, page = start(b, base, 'desktop', lang, errors)

    # a plan read from a file
    page.evaluate("() => { planner.trials.openBuilder(); }")
    page.wait_for_selector('#tb-preview svg')
    page.click('#tb-data-open')
    page.select_option('#data-layout', 'piaf')
    rows = ['a;b;c;Variety;row;col;w;l;way'] + [f'x;y;z;V{r}{c};{r};{c};{3 if c == 2 else 1.5};{8 if r == 1 else 6};2' for r in (1, 2, 3) for c in (1, 2, 3, 4)]
    page.set_input_files('#data-file', {'name': 'plan.csv', 'mimeType': 'text/csv', 'buffer': '\n'.join(rows).encode('cp1252')})
    page.wait_for_function("document.querySelector('#data-text').value.length > 50")
    page.click('#data-use')
    page.wait_for_function("document.querySelectorAll('#tb-preview polygon').length === 12")
    page.locator('#tb-data-status').scroll_into_view_if_needed()
    picture(page, lang, 'plot-data')
    close_sheets(page)

    design(page, lang)
    page.locator('#tb-rows').scroll_into_view_if_needed()
    picture(page, lang, 'builder')

    fid = place(page)
    page.click('#mt-cw')
    page.wait_for_timeout(200)
    fit(page, fid, [70, 40, 60, 480])
    picture(page, lang, 'move')
    close_sheets(page)

    # a guide line beside the trial, and the trial laid 2.5 m from it
    line = page.evaluate("""id => { const c = planner.mapview.fieldExtent(id), w = c[2] - c[0], h = c[3] - c[1]; return [[c[0] - w * 0.5, c[1]], [c[0] - w * 0.2, c[1] + h]]; }""", fid)
    fit(page, fid, [120, 60, 120, 480])
    page.evaluate("() => { planner.guides.draw(); }")
    for c in line:
        p = pixel(page, c)
        page.mouse.click(*p)
        page.wait_for_timeout(700)
    page.wait_for_function("planner.store.get().ws.guides.length === 1")
    page.evaluate("id => { planner.trials.positionSheet(id); }", fid)
    page.click('#pos-tab-align')
    page.click('#pos-align1')
    a, z = (pixel(page, c) for c in page.evaluate("(({ a, b }) => [a, b])(planner.store.get().ws.guides[0])"))
    page.mouse.click(a[0] + (z[0] - a[0]) * 0.6, a[1] + (z[1] - a[1]) * 0.6)
    page.wait_for_selector('#al-edge')
    page.click('#al-edge [data-key="left"]')
    page.fill('#al-offset', '2.5')
    page.wait_for_timeout(300)
    fit(page, fid, [90, 60, 90, 560])
    picture(page, lang, 'along-line')
    page.click('#al-done')
    close_sheets(page)

    page.evaluate("id => { planner.trials.labelsSheet(id); }", fid)
    page.wait_for_selector('#lab-help')
    page.click('#lab-outer')
    page.wait_for_timeout(300)
    fit(page, fid, [70, 40, 60, 480])
    picture(page, lang, 'labels')
    close_sheets(page)

    page.evaluate("id => { planner.trials.exportSheet(id); }", fid)
    page.wait_for_function("document.querySelector('#xp-map canvas') && document.querySelector('#xp-map canvas').width > 100")
    for key in ('left', 'right'):
        page.fill(f'#ex-{key}', '0.25')
    page.click('#xp-bounds [data-key="season"]')
    picture(page, lang, 'export')
    close_sheets(page)

    page.evaluate("id => { planner.trials.machineSheet(id); }", fid)
    page.wait_for_selector('#mc-note')
    page.click('#mc-kind [data-key="trimble"]')
    page.fill('#mc-client', 'Northlab')
    page.fill('#mc-farm', 'Lindmark')
    page.click('#mc-outlines')
    page.locator('#mc-client').scroll_into_view_if_needed()
    picture(page, lang, 'machine-files')
    ctx.close()


def sown_picture(info, folder):
    """A drone picture of the trial: sown 0.3 m further along than the plan, with one plot left bare."""
    xs = [c[0] for q in info['plots'] for c in q['coords']]; ys = [c[1] for q in info['plots'] for c in q['coords']]
    res, e0, n1 = 0.05, math.floor(min(xs)) - 3, math.ceil(max(ys)) + 3
    img = Image.new('RGB', (int((max(xs) + 3 - e0) / res), int((n1 - (min(ys) - 3)) / res)), (120, 95, 80)); dr = ImageDraw.Draw(img)
    c0 = info['plots'][0]['coords']; ln = math.hypot(c0[0][0] - c0[3][0], c0[0][1] - c0[3][1])
    de, dn = 0.3 * (c0[0][0] - c0[3][0]) / ln, 0.3 * (c0[0][1] - c0[3][1]) / ln
    for i, q in enumerate(info['plots']):
        if i != len(info['plots']) // 2:
            dr.polygon([((c[0] + de - e0) / res, (n1 - c[1] - dn) / res) for c in q['coords']], fill=(60, 140, 50))
    path = os.path.join(folder, 'sown.tif')
    img.save(path, compression='tiff_lzw', tiffinfo={33550: (res, res, 0.0), 33922: (0.0, 0.0, 0.0, float(e0), float(n1), 0.0),
                                                       34735: (1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, info['zone'])})
    return path


def on_a_phone(b, base, lang, errors, folder):
    ctx, page = start(b, base, 'phone', lang, errors)
    page.set_input_files('#file-layers', sample_file())
    page.wait_for_function("Object.keys(planner.store.get().ws.fields).length > 3")
    page.wait_for_selector('.sheet', state='detached')
    page.wait_for_timeout(1200)
    picture(page, lang, 'on-map', toasts=True)
    ctx.close()

    ctx, page = start(b, base, 'phone', lang, errors)
    design(page, lang)
    page.fill('#tb-base', '0.5')      # paths between the plots, so that the check after sowing sees a shift both ways
    fid = place(page)
    close_sheets(page)
    info = page.evaluate("""id => { const f = planner.store.get().ws.fields[id];
      return { zone: f.trial.record.zone, plots: planner.shapes()[id][0].features.map((p) => ({ coords: p.coords })) }; }""", fid)
    page.set_input_files('#file-images', sown_picture(info, folder))
    page.wait_for_function("planner.store.get().images.length === 1", timeout=60000)
    page.wait_for_selector('.sheet', state='detached')
    page.evaluate("id => { planner.trials.flightSheet(id); }", fid)
    page.click('#fl-go')
    page.wait_for_selector('#fl-list li')
    page.wait_for_timeout(1500)       # the picture's small levels are made meanwhile, and say so in a message
    picture(page, lang, 'after-sowing')
    close_sheets(page)

    spot = page.evaluate("""async (id) => { const { transformer } = await import('./crs.js'), f = planner.store.get().ws.fields[id];
      const all = planner.shapes()[id][0].features.flatMap((q) => q.coords), x = Math.min(...all.map((c) => c[0])), y = Math.min(...all.map((c) => c[1]));
      return transformer(f.trial.record.zone, 4326)([x - 12, y - 9]); }""", fid)
    ctx.grant_permissions(['geolocation'])
    ctx.set_geolocation({'longitude': spot[0], 'latitude': spot[1], 'accuracy': 4.6})
    page.evaluate("id => { planner.trials.stakeOut(id); }", fid)
    page.wait_for_function("/\\d/.test(document.querySelector('#stake-dist')?.textContent || '')")
    page.click('#stake-target')
    page.locator('.sheet .choice').first.click()
    page.wait_for_timeout(500)
    picture(page, lang, 'set-out')
    ctx.close()


if __name__ == '__main__':
    problems = []
    with server() as base, browser() as b, tempfile.TemporaryDirectory() as scratch:
        for language in sys.argv[1:] or FOLDERS:
            on_a_pc(b, base, language, problems)
            on_a_phone(b, base, language, problems, scratch)
    finish('guide pictures', problems)
