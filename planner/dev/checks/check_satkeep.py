"""Kept Sentinel-2 pictures: keep an area, fetch one picture per date once, show them in Through time without a network.
Copernicus is answered by stand-ins here; no real key is used."""
import io
import json
import re

from PIL import Image

from common import DEVICES, browser, finish, open_page, server, shot, stand_in_tiles, open_settings

errors = []
CORS = {'Access-Control-Allow-Origin': '*'}


def jpeg():
    buf = io.BytesIO()
    Image.new('RGB', (111, 202), (90, 140, 60)).save(buf, 'JPEG')
    return buf.getvalue()


JPEG = jpeg()
FEATURES = {'type': 'FeatureCollection', 'features': [
    {'type': 'Feature', 'properties': {'date': '2026-06-14', 'time': '10:50:31', 'cloudCoverPercentage': 4.2}},
    {'type': 'Feature', 'properties': {'date': '2026-06-02', 'time': '10:40:31', 'cloudCoverPercentage': 18}},
    {'type': 'Feature', 'properties': {'date': '2026-05-30', 'time': '10:40:31', 'cloudCoverPercentage': 0.5}},
]}
CAPS = '<WMS_Capabilities><Capability><Layer><Layer><Name>NDVI</Name></Layer><Layer><Name>TRUE_COLOR</Name></Layer></Layer></Capability></WMS_Capabilities>'
AREA = [1195000, 8320000, 1197200, 8324000]

with server() as url, browser() as b:
    for device in DEVICES:
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
        asked, state = [], {'online': True}

        def outside(route):
            u = route.request.url
            if not state['online']:
                route.abort()
                return
            asked.append(u)
            if '/ogc/wfs/' in u:
                route.fulfill(status=200, content_type='application/json', body=json.dumps(FEATURES), headers=CORS)
            elif 'GetCapabilities' in u:
                route.fulfill(status=200, content_type='application/xml', body=CAPS, headers=CORS)
            else:
                route.fulfill(status=200, content_type='image/jpeg', body=JPEG, headers=CORS)
        ctx.route(re.compile(r'^https://sh\.dataspace\.copernicus\.eu/'), outside)
        page.set_default_timeout(8000)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")

        # set up Copernicus and keep the area the map shows, with NDVI as well
        page.evaluate(f"planner.mapview.fit3857({json.dumps(AREA)})")
        page.wait_for_timeout(300)
        open_settings(page)
        page.click('#sat-preset [data-key="copernicus"]')
        page.fill('#sat-key', '1d2e3f4a-0000-4000-8000-0000000cafe1')
        page.click('#sat-save')
        page.wait_for_selector('#sat-keep')
        if page.get_attribute('#sat-keep', 'open') is None:
            page.click('#sat-keep summary')
        page.fill('#keep-name', 'Test farm')
        page.check('#keep-ndvi')
        page.click('#keep-start')
        page.wait_for_function("planner.kept.areas().length === 1 && Object.keys(planner.kept.areas()[0].dates).length === 3", timeout=20000)
        a = page.evaluate("planner.kept.areas()[0]")
        assert a['name'] == 'Test farm' and a['layers'] == ['TRUE_COLOR', 'NDVI'], a
        maps = [u for u in asked if 'REQUEST=GetMap' in u and '1d2e3f4a-0000-4000-8000-0000000cafe1' in u and 'WIDTH=' in u and 'TILED' not in u.upper() and 'MAXCC=100' in u]
        assert len(maps) == 6, f'three dates, two layers each, once: {len(maps)}'
        assert all('CRS=EPSG%3A3857' in u and 'FORMAT=image%2Fpng' in u and 'TRANSPARENT=TRUE' in u and 'SHOWLOGO=false' in u for u in maps), maps[0]
        page.wait_for_function("document.querySelector('[data-area] .keep-status')?.textContent.includes('3 pictures')")
        shot(page, f'satkeep-settings-{device}')
        page.keyboard.press('Escape')

        # a reload does not fetch again: the area was checked today
        before = len(asked)
        page.reload()
        page.wait_for_function("window.planner && planner.store.get().ready")
        page.wait_for_timeout(2500)
        assert not [u for u in asked[before:] if 'REQUEST=GetMap' in u and 'MAXCC=100' in u], 'nothing new to fetch'

        # without a network, Through time shows the kept pictures
        state['online'] = False
        page.evaluate(f"planner.mapview.fit3857({json.dumps(AREA)})")
        assert page.is_hidden('#empty'), 'kept pictures are something to look at: the first-visit card steps aside'
        page.click('#btn-time')
        page.wait_for_function("planner.timebar.stops().filter((s) => s.pass && s.pass.kept).length === 3")
        page.wait_for_function("planner.store.get().timeView?.kept?.length === 1")
        tv = page.evaluate("planner.store.get().timeView")
        assert tv['at'] == '2026-06-14' and tv['kept'][0]['date'] == '2026-06-14', tv      # the kept picture lies over whatever the source can still give
        assert len(page.evaluate("planner.mapview.keptShown()")) == 1
        page.click('#time-layer')
        page.wait_for_function("planner.store.get().timeView?.kept?.[0]?.key.endsWith('|NDVI')")
        shot(page, f'satkeep-timebar-{device}')
        page.click('#time-prev')
        page.wait_for_function("planner.store.get().timeView?.kept?.[0]?.date === '2026-06-02'")
        page.click('#time-close')
        assert page.evaluate("planner.mapview.keptShown().length") == 0

        # remove the area: its pictures leave the browser
        state['online'] = True
        errors[:] = [e for e in errors if 'net::ERR_FAILED' not in e]      # the background asked Copernicus while the network was off
        open_settings(page)
        page.wait_for_selector('#sat-keep [data-act="keep-remove"]')
        page.click('#sat-keep [data-act="keep-remove"]')
        page.click('#confirm-yes')
        page.wait_for_function("planner.kept.areas().length === 0")
        page.wait_for_timeout(500)
        left = page.evaluate("navigator.storage.getDirectory().then((r) => r.getDirectoryHandle('planner-satellite')).then(async (d) => { const n = []; for await (const k of d.keys()) n.push(k); return n; }).catch(() => [])")
        assert left == [], left
        ctx.close()

errors[:] = [e for e in errors if 'net::ERR_FAILED' not in e]      # tiles asked while the stand-in network was off
finish('satkeep', errors)
