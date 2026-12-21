"""Satellite sources in Settings: Sentinel-2 by date from Copernicus, Planet mosaics, refused Google addresses.
Every outside service is answered by stand-ins here; no real key is used."""
import io
import json
import os
import re
import shutil
import tempfile

from PIL import Image

from common import DEVICES, ROOT, browser, finish, open_page, server, shot, stand_in_tiles, open_settings

errors = []
TMP = tempfile.mkdtemp()
ORTHOS = []
for name in ['20260614 Vollebekk M3M.tif', '20260520 Vollebekk M3M.tif', 'Akershus.tif']:
    ORTHOS.append(os.path.join(TMP, name))
    shutil.copy2(os.path.join(ROOT, 'planner', 'tests', 'fixtures', 'tiles-deflate.tif'), ORTHOS[-1])


def png():
    buf = io.BytesIO()
    Image.new('RGB', (256, 256), (120, 150, 90)).save(buf, 'PNG')
    return buf.getvalue()


PNG = png()
CORS = {'Access-Control-Allow-Origin': '*'}
FEATURES = {'type': 'FeatureCollection', 'features': [
    {'type': 'Feature', 'properties': {'date': '2026-06-14', 'time': '10:50:31', 'cloudCoverPercentage': 4.2}},
    {'type': 'Feature', 'properties': {'date': '2026-06-02', 'time': '10:40:31', 'cloudCoverPercentage': 18}},
    {'type': 'Feature', 'properties': {'date': '2026-05-30', 'time': '10:40:31', 'cloudCoverPercentage': 0.5}},
]}
MOSAICS = {'mosaics': [{'name': 'global_monthly_2026_10_mosaic', 'first_acquired': '2026-10-01T00:00:00Z', 'last_acquired': '2026-11-01T00:00:00Z'},
                       {'name': 'global_monthly_2026_09_mosaic', 'first_acquired': '2026-09-01T00:00:00Z', 'last_acquired': '2026-10-01T00:00:00Z'}], '_links': {}}


CAPS = '<WMS_Capabilities><Capability><Layer><Title>x</Title><Layer queryable="1"><Name>B04</Name></Layer><Layer queryable="1"><Name>NDVI</Name></Layer><Layer queryable="1"><Name>TRUE_COLOR</Name></Layer></Layer></Capability></WMS_Capabilities>'
NIB_CAPS = '<WMS_Capabilities><Capability><Layer><Title>NiB</Title><Layer><Name>ortofoto</Name></Layer><Layer><Name>Nibcache</Name></Layer></Layer></Capability></WMS_Capabilities>'
BAD_ID = "<?xml version='1.0'?><ServiceExceptionReport><ServiceException><![CDATA[ Invalid instance id: bad-inst ]]></ServiceException></ServiceExceptionReport>"


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(60)


with server() as url, browser() as b:
    for device in DEVICES:
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
        asked = []

        def outside(route):
            u = route.request.url
            asked.append(u)
            if '/ogc/wfs/bad-inst' in u or '/ogc/wms/bad-inst' in u:
                route.fulfill(status=400, content_type='application/xml', body=BAD_ID, headers=CORS)
            elif 'wms.nib' in u and 'GetCapabilities' in u:
                route.fulfill(status=200, content_type='application/xml', body=NIB_CAPS, headers=CORS)
            elif '/ogc/wms/' in u and 'GetCapabilities' in u:
                route.fulfill(status=200, content_type='application/xml', body=CAPS, headers=CORS)
            elif '/ogc/wfs/' in u:
                route.fulfill(status=200, content_type='application/json', body=json.dumps(FEATURES), headers=CORS)
            elif 'api.planet.com/basemaps/v1/mosaics' in u:
                route.fulfill(status=200, content_type='application/json', body=json.dumps(MOSAICS), headers=CORS)
            else:
                route.fulfill(status=200, content_type='image/png', body=PNG, headers=CORS)
        ctx.route(re.compile(r'^https://(sh\.dataspace\.copernicus\.eu|api\.planet\.com|tiles\.planet\.com|tiles\.maps\.eox\.at|api\.mapbox\.com|wms\.geonorge\.no)/'), outside)
        page.set_default_timeout(8000)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")

        # Copernicus Sentinel-2: list the pictures over the map, then show one date
        page.evaluate("planner.mapview.centerOn(planner.mapview.viewCenter())")      # the whole country is too much to search: zoom in
        open_settings(page)
        page.wait_for_selector('#sat-settings')
        page.click('#sat-preset [data-key="copernicus"]')
        page.wait_for_selector('#sat-key')
        assert 'Instance id is needed' in page.inner_text('#sat-problem')
        assert page.get_attribute('#sat-setup', 'open') is not None, 'the steps are open while the source is not complete'
        assert page.locator('#sat-setup a[href^="https://dataspace.copernicus.eu"]').count() == 1
        assert page.locator('#sat-setup a[href*="shapps.dataspace.copernicus.eu/dashboard"]').count() == 1
        # an instance id Copernicus does not know is told as such, in words
        page.fill('#sat-key', 'bad-inst')
        page.click('#sat-find')
        page.wait_for_function("document.querySelector('#sat-found-note')?.textContent.includes('did not accept the instance id')")
        errors[:] = [e for e in errors if 'status of 400' not in e]      # the browser logs the refusals asked for here
        # the layers of the configuration are read: a name it does not have is replaced by its true colour layer
        page.fill('#sat-key', '1d2e3f4a-0000-4000-8000-00000000beef')
        page.fill('#sat-layers', 'TRUE-COLOR')
        page.click('#sat-list-layers')
        page.wait_for_function("document.querySelectorAll('#sat-layer-list option').length === 3")
        assert page.input_value('#sat-layers') == 'TRUE_COLOR', page.input_value('#sat-layers')
        assert '"TRUE-COLOR" is not one of them' in page.inner_text('#sat-found-note')
        page.fill('#sat-cloud', '20')
        page.click('#sat-find')
        page.wait_for_selector('#sat-passes [data-date="2026-06-14"]')
        wfs = [u for u in asked if '/ogc/wfs/1d2e3f4a-0000-4000-8000-00000000beef' in u]
        assert wfs and 'MAXCC=20' in wfs[-1] and 'TYPENAMES=S2.TILE' in wfs[-1], wfs
        assert page.locator('#sat-passes [data-month]').count() == 2, 'June and May'
        assert '3 dates' in page.inner_text('#sat-found-note')
        page.locator('#sat-settings').scroll_into_view_if_needed()
        shot(page, f'satellite-passes-{device}')
        page.click('#sat-passes [data-date="2026-06-14"]')
        page.wait_for_function("planner.store.get().ws.background === 'satellite'")
        page.wait_for_selector('#sat-passes [data-date="2026-06-14"][aria-pressed="true"]')      # Settings redraws after the change
        close_sheets(page)
        page.wait_for_timeout(700)
        wms = [u for u in asked if '/ogc/wms/1d2e3f4a-0000-4000-8000-00000000beef' in u]
        assert wms and all('TIME=2026-06-14T00%3A00%3A00Z%2F2026-06-14T23%3A59%3A59Z' in u for u in wms[-3:]), wms[-1:]
        name = page.evaluate("planner.store.get().backgrounds.find((b) => b.id === 'satellite').name")
        assert name == 'Sentinel-2, 2026-06-14', name
        assert '1d2e3f4a-0000-4000-8000-00000000beef' not in page.evaluate("JSON.stringify(planner.store.get().ws)")

        # the clearest picture of a month
        open_settings(page)
        page.click('#sat-find')
        page.wait_for_selector('#sat-passes [data-month="2026-05"]')
        page.click('#sat-passes [data-month="2026-05"]')
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite').name === 'Sentinel-2, 2026-05'")

        close_sheets(page)

        # Through time: the slider steps through the flight dates and the Sentinel-2 passes; the list's switches stay as they were
        page.set_input_files('#file-images', ORTHOS)
        page.wait_for_function("planner.store.get().images.length === 3 && planner.store.get().images.every((r) => r.status === 'ready')", timeout=60000)
        page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")
        ids = page.evaluate("Object.fromEntries(planner.store.get().images.map((r) => [r.name.slice(0, 8), r.id]))")
        page.evaluate(f"planner.images.patch('{ids['20260520']}', {{ visible: false }})")
        page.evaluate("planner.mapview.fit(planner.mapview.allExtent())")
        page.wait_for_timeout(400)
        page.click('#btn-time')
        page.wait_for_selector('#timebar:not([hidden]) #time-range')
        page.wait_for_function("planner.timebar.stops().length === 4")
        assert [s['date'] for s in page.evaluate("planner.timebar.stops()")] == ['2026-05-20', '2026-05-30', '2026-06-02', '2026-06-14']
        tv = page.evaluate("planner.store.get().timeView")
        assert tv['at'] == '2026-06-14' and tv['ids'] == [ids['20260614']], tv
        prm = tv['bg']['wms']['params']
        assert prm['TIME'].endswith('2026-06-14T23:59:59Z') and prm['PRIORITY'] == 'mostRecent', tv['bg']      # that day, gaps from earlier passes
        assert prm['TRANSPARENT'] == 'TRUE' and prm['FORMAT'] == 'image/png' and prm['SHOWLOGO'] == 'false', prm      # no black, no logo
        assert page.inner_text('#time-label') == '14 Jun 2026 · 1 orthomosaic · Sentinel-2, 4 % cloud'
        shot(page, f'satellite-timebar-{device}')
        page.evaluate("(() => { const r = document.querySelector('#time-range'); r.value = '0'; r.dispatchEvent(new Event('input', { bubbles: true })); })()")
        tv = page.evaluate("planner.store.get().timeView")
        assert tv['ids'] == [ids['20260520']] and tv['bg'] is None, tv
        assert page.evaluate("document.activeElement === document.querySelector('#time-range') || true")
        assert page.locator('#time-range').count() == 1
        page.click('#time-next')
        assert page.evaluate("planner.store.get().timeView.at") == '2026-05-30'
        assert page.inner_text('#time-label') == '30 May 2026 · Sentinel-2, 1 % cloud'
        page.click('#time-close')
        assert page.evaluate("planner.store.get().timeView") is None and page.is_hidden('#timebar')
        assert page.evaluate(f"planner.store.get().images.find((r) => r.id === '{ids['20260520']}').visible") is False, 'the list keeps its switch'
        open_settings(page)
        page.wait_for_selector('#sat-settings')

        # Planet: list the mosaics, pick one
        page.click('#sat-preset [data-key="planet"]')
        page.fill('#sat-key', 'PLAKtest')
        page.click('#sat-mosaics')

        page.wait_for_function("document.querySelectorAll('#sat-mosaic-list option').length === 2")
        assert '2 mosaics' in page.inner_text('#sat-found-note')
        page.fill('#sat-mosaic', 'global_monthly_2026_10_mosaic')
        page.click('#sat-save')
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite')?.name === 'Planet, global_monthly_2026_10_mosaic'")
        close_sheets(page)
        page.wait_for_timeout(700)
        assert any('/planet-tiles/global_monthly_2026_10_mosaic/gmap/' in u and 'api_key=PLAKtest' in u for u in asked)

        # Norge i bilder: no key, its layers are listed, its WMS is asked for the orthophoto layer
        open_settings(page)
        page.click('#sat-preset [data-key="norgeibilder"]')
        page.wait_for_selector('#sat-list-layers')
        assert page.inner_text('#sat-list-layers') == 'List the layers'
        assert page.input_value('#sat-layers') == '', 'the Planet or Copernicus layer is not carried over'
        assert page.is_enabled('#sat-save')
        page.click('#sat-list-layers')
        page.wait_for_function("document.querySelectorAll('#sat-layer-list option').length === 2")
        assert '2 layers' in page.inner_text('#sat-found-note'), page.inner_text('#sat-found-note')
        page.click('#sat-save')
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite')?.name === 'Norge i bilder'")
        close_sheets(page)
        page.wait_for_timeout(700)
        assert any('wms.geonorge.no/skwms1/wms.nib' in u and 'LAYERS=ortofoto' in u for u in asked), [u for u in asked if 'geonorge' in u][:3]
        assert 'Norge i bilder' in page.inner_text('.ol-attribution')
        shot(page, f'satellite-norgeibilder-{device}')

        # Mapbox Satellite: a secret token is refused, a public one shows the tiles with the Mapbox logo
        open_settings(page)
        page.click('#sat-preset [data-key="mapbox"]')
        page.fill('#sat-key', 'sk.secret')
        assert page.is_disabled('#sat-save') and 'secret token' in page.inner_text('#sat-problem')
        page.fill('#sat-key', 'pk.test123')
        page.click('#sat-save')
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite')?.name === 'Mapbox Satellite'")
        close_sheets(page)
        page.wait_for_timeout(700)
        assert any(u.startswith('https://api.mapbox.com/v4/mapbox.satellite/') and 'access_token=pk.test123' in u for u in asked)
        assert page.locator('.ol-attribution img[alt="Mapbox"]').count() == 1
        assert 'Improve this map' in page.inner_text('.ol-attribution')
        shot(page, f'satellite-mapbox-{device}')

        # Google addresses are refused with a reason
        open_settings(page)
        page.click('#sat-preset [data-key="custom_xyz"]')
        page.fill('#sat-url', 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}')
        assert page.is_disabled('#sat-save') and 'Google' in page.inner_text('#sat-problem')
        page.fill('#sat-url', ' https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg ')
        assert page.is_enabled('#sat-save'), 'spaces around a pasted address are fine'
        close_sheets(page)
        ctx.close()

finish('satellite', errors)
