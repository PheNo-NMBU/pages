"""Each satellite source keeps its own key, and a key can be shared with the team, sealed in the workspace.
Every outside service is answered by stand-ins here; no real key is used."""
import json
import re

from common import DEVICES, browser, finish, open_page, server, shot, stand_in_tiles, open_settings

errors = []
TOKEN = 'pk.eyJ1IjoidGVhbSJ9.check'
INSTANCE = '1d2e3f4a-0000-4000-8000-0000000c0ffe'
PASS = 'four words in a row'
CORS = {'Access-Control-Allow-Origin': '*'}


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(60)


def fake_outside(ctx, asked):
    def answer(route):
        asked.append(route.request.url)
        route.fulfill(status=200, content_type='image/png', body=b'', headers=CORS)
    ctx.route(re.compile(r'^https://(api\.mapbox\.com|sh\.dataspace\.copernicus\.eu)/'), answer)


def satellite_settings(page):
    open_settings(page)
    page.wait_for_selector('#sat-settings')


with server() as url, browser() as b:
    for device in DEVICES:
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
        asked = []
        fake_outside(ctx, asked)
        page.set_default_timeout(8000)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")

        # each source keeps its own key: the Mapbox token never shows up under Copernicus, and back again
        satellite_settings(page)
        page.click('#sat-preset [data-key="mapbox"]')
        page.fill('#sat-key', TOKEN)
        page.click('#sat-preset [data-key="copernicus"]')
        page.wait_for_selector('#sat-key[data-source="copernicus"]')
        assert page.input_value('#sat-key') == '', 'the Mapbox token is not carried to Copernicus'
        page.fill('#sat-key', TOKEN)
        assert 'Mapbox token' in page.inner_text('#sat-problem') and page.is_disabled('#sat-save')
        page.fill('#sat-key', INSTANCE)
        page.click('#sat-preset [data-key="norgeibilder"]')
        page.wait_for_selector('#sat-preset [data-key="norgeibilder"][aria-checked="true"]')
        assert page.locator('#sat-key').count() == 0
        page.click('#sat-preset [data-key="mapbox"]')
        page.wait_for_selector('#sat-key[data-source="mapbox"]')
        assert page.input_value('#sat-key') == TOKEN
        page.click('#sat-save')
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite')?.name === 'Mapbox Satellite'")
        saved = page.evaluate("localStorage.getItem('mgis2x.satellite')")
        assert TOKEN in saved and INSTANCE in saved, 'both keys stay in this browser, each under its source'
        assert json.loads(saved)['sources']['copernicus']['key'] == INSTANCE

        # share the Mapbox token with the team: it goes into the workspace sealed, and leaves the field
        if page.get_attribute('#sat-team', 'open') is None:
            page.click('#sat-team summary')
        page.fill('#team-new', 'short')
        page.fill('#team-again', 'short')
        page.click('#team-share')
        page.wait_for_selector('#team-msg:not([hidden])')
        assert 'at least' in page.inner_text('#team-msg')
        page.fill('#team-new', PASS)
        page.fill('#team-again', PASS)
        page.click('#team-share')
        page.wait_for_function("!!planner.store.get().ws.sharedKeys")
        page.wait_for_selector('#sat-key[data-source="mapbox"]')
        ws = page.evaluate("JSON.stringify(planner.store.get().ws)")
        assert TOKEN not in ws, 'the workspace holds the token only sealed'
        assert TOKEN not in page.evaluate("localStorage.getItem('mgis2x.satellite')"), 'the own copy is gone once it is the team\'s'
        assert page.input_value('#sat-key') == '' and 'Shared by the team' in page.get_attribute('#sat-key', 'placeholder')
        assert TOKEN not in page.content(), 'the page never shows the shared token'
        assert 'Mapbox Satellite' in page.inner_text('#sat-team summary')
        shot(page, f'teamkeys-shared-{device}')
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite')?.url.includes('access_token=' + %s)" % json.dumps(TOKEN))
        sealed = page.evaluate("planner.store.get().ws.sharedKeys")
        close_sheets(page)
        page.wait_for_timeout(600)
        assert any(TOKEN in u for u in asked), 'the map uses the shared token'
        # it is kept across a reload without the passphrase being typed again
        page.reload()
        page.wait_for_function("window.planner && planner.store.get().ready")
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite')?.url.includes('access_token=')")
        ctx.close()

        # another computer opens the same workspace: the key is of no use until the passphrase is typed
        ctx, page = open_page(b, device, 'about:blank', errors, name='Colleague')
        stand_in_tiles(ctx)
        asked2 = []
        fake_outside(ctx, asked2)
        page.set_default_timeout(8000)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")
        page.evaluate("(s) => planner.setWs({ ...planner.store.get().ws, sharedKeys: s }, { force: true })", sealed)
        page.evaluate("localStorage.setItem('mgis2x.satellite', JSON.stringify({ preset: 'mapbox', key: '' }))")
        satellite_settings(page)
        page.wait_for_selector('#sat-key[data-source="mapbox"]')
        assert page.get_attribute('#sat-team', 'open') is not None, 'the box asks for the passphrase'
        page.fill('#team-pass', 'not the passphrase')
        page.click('#team-open')
        page.wait_for_selector('#team-msg:not([hidden])')
        assert 'not the team passphrase' in page.inner_text('#team-msg')
        page.fill('#team-pass', PASS)
        page.click('#team-open')
        page.wait_for_function("planner.store.get().backgrounds.find((b) => b.id === 'satellite')?.url.includes('access_token=' + %s)" % json.dumps(TOKEN))
        assert TOKEN not in page.content()
        assert TOKEN not in (page.evaluate("localStorage.getItem('mgis2x.satellite')") or '')
        shot(page, f'teamkeys-opened-{device}')
        ctx.close()

finish('teamkeys', errors)
