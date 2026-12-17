"""Satellite sources in Settings: Sentinel-2 by date from Copernicus, Planet mosaics, refused Google addresses.
Every outside service is answered by stand-ins here; no real key is used."""
import io
import json
import re

from PIL import Image

from common import DEVICES, browser, finish, open_page, server, shot, stand_in_tiles

errors = []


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
            if '/ogc/wfs/' in u:
                route.fulfill(status=200, content_type='application/json', body=json.dumps(FEATURES), headers=CORS)
            elif 'api.planet.com/basemaps/v1/mosaics' in u:
                route.fulfill(status=200, content_type='application/json', body=json.dumps(MOSAICS), headers=CORS)
            else:
                route.fulfill(status=200, content_type='image/png', body=PNG, headers=CORS)
        ctx.route(re.compile(r'^https://(sh\.dataspace\.copernicus\.eu|api\.planet\.com|tiles\.planet\.com|tiles\.maps\.eox\.at)/'), outside)
        page.set_default_timeout(8000)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")

        # Copernicus Sentinel-2: list the pictures over the map, then show one date
        page.evaluate("planner.mapview.centerOn(planner.mapview.viewCenter())")      # the whole country is too much to search: zoom in
        page.click('#btn-settings')
        page.wait_for_selector('#sat-settings')
        page.click('#sat-preset [data-key="copernicus"]')
        page.wait_for_selector('#sat-key')
        assert 'Instance id is needed' in page.inner_text('#sat-problem')
        page.fill('#sat-key', 'inst-test-1')
        page.fill('#sat-cloud', '20')
        page.click('#sat-find')
        page.wait_for_selector('#sat-passes [data-date="2026-06-14"]')
        wfs = [u for u in asked if '/ogc/wfs/inst-test-1' in u]
        assert wfs and 'MAXCC=20' in wfs[-1] and 'TYPENAMES=DSS2' in wfs[-1], wfs
        assert page.locator('#sat-passes [data-month]').count() == 2, 'June and May'
        assert '3 dates' in page.inner_text('#sat-found-note')
        page.locator('#sat-settings').scroll_into_view_if_needed()
        shot(page, f'satellite-passes-{device}')
        page.click('#sat-passes [data-date="2026-06-14"]')
        page.wait_for_function("planner.store.get().ws.background === 'satellite'")
        assert page.locator('#sat-passes [data-date="2026-06-14"][aria-pressed="true"]').count() == 1
        close_sheets(page)
        page.wait_for_timeout(700)
        wms = [u for u in asked if '/ogc/wms/inst-test-1' in u]
        assert wms and all('TIME=2026-06-14T00%3A00%3A00Z%2F2026-06-14T23%3A59%3A59Z' in u for u in wms[-3:]), wms[-1:]
        name = page.evaluate("planner.store.get().backgrounds.find((b) => b.id === 'satellite').name")
        assert name == 'Sentinel-2, 2026-06-14', name
        assert 'inst-test-1' not in page.evaluate("JSON.stringify(planner.store.get().ws)")

        # the clearest picture of a month
        page.click('#btn-settings')
        page.click('#sat-find')
        page.wait_for_selector('#sat-passes [data-month="2026-05"]')
        page.click('#sat-passes [data-month="2026-05"]')
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite').name === 'Sentinel-2, 2026-05'")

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

        # Google addresses are refused with a reason
        page.click('#btn-settings')
        page.click('#sat-preset [data-key="custom_xyz"]')
        page.fill('#sat-url', 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}')
        assert page.is_disabled('#sat-save') and 'Google' in page.inner_text('#sat-problem')
        page.fill('#sat-url', ' https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg ')
        assert page.is_enabled('#sat-save'), 'spaces around a pasted address are fine'
        close_sheets(page)
        ctx.close()

finish('satellite', errors)
