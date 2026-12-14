"""Open a project, browse, filter, select and export, at phone, tablet and desktop size."""
import io
import json
import os
import tempfile
import zipfile

from common import browser, finish, open_page, sample_file, server, shot

errors = []
sample = sample_file()
bad = os.path.join(tempfile.mkdtemp(), 'notes.mgis2x')
open(bad, 'w').write('this is not a project')

with server() as url, browser() as b:
    for device in ('phone', 'tablet', 'desktop'):
        ctx, page = open_page(b, device, url, errors)
        shot(page, f'{device}-home')

        # a wrong file gives a plain message and the app stays usable
        page.set_input_files('#file', bad)
        page.wait_for_selector('#home-error:not([hidden])')
        assert 'not a MiniGIS project' in page.inner_text('#home-error'), page.inner_text('#home-error')

        page.set_input_files('#file', sample)
        page.wait_for_selector('#project:not([hidden])')
        assert page.inner_text('#title') == 'Demo trials 2026'
        assert 'ETRS89 / UTM zone 32N' in page.inner_text('#subtitle')
        assert page.inner_text('#count') == '11 layers'
        assert page.locator('#list .lrow').count() == 11
        shot(page, f'{device}-layers')

        # Export is on screen as soon as a project is open, before anything is ticked
        assert page.is_visible('#sel-export') and page.inner_text('#sel-export') == 'Export all 11'
        assert page.evaluate("(() => { const r = document.querySelector('#sel-export').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0 && r.right <= innerWidth; })()"), 'export button off screen'
        assert page.is_hidden('#sel-clear')
        # the bar fits at every size step and with wider letters than this PC's font, ticked or not
        BAR_FITS = """(() => { const b = document.querySelector('#selbar'), r = b.getBoundingClientRect();
            return r.left >= 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth + 1
              && [...b.children].every(e => e.hidden || (e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= r.right)); })()"""
        for size, spacing in (('', '0'), ('large', '0'), ('', '0.06em')):
            page.evaluate(f"document.documentElement.dataset.size = '{size}'; document.body.style.letterSpacing = '{spacing}'")
            assert page.evaluate(BAR_FITS), f'bar does not fit ({size or "auto"}, spacing {spacing})'
            page.click('#list .lrow[data-layer="1"] .check')
            assert page.evaluate(BAR_FITS), f'bar does not fit when ticked ({size or "auto"}, spacing {spacing})'
            page.click('#sel-clear')
        page.evaluate("delete document.documentElement.dataset.size; document.body.style.letterSpacing = ''")
        page.click('#chips [data-type="polygon"]')
        page.wait_for_function("document.querySelector('#sel-export').textContent === 'Export all 4'")
        page.click('#sel-export')
        page.wait_for_selector('#plan')
        assert page.inner_text('.sheet h2') == 'Export 4 shown layers'
        page.click('.sheet [data-key="outlines"]')
        with page.expect_download() as dl:
            page.click('#export-go')
        assert open(dl.value.path(), encoding='utf-8').read().count('<Placemark>') == 4
        page.click('#export-done')
        page.click('#chips [data-clear]')
        page.evaluate("localStorage.removeItem('mgis2x.export')")

        # the top bar keeps the project name readable and its buttons at control size
        assert page.evaluate("document.querySelector('#title').offsetWidth") >= 120, 'title squeezed'
        assert page.evaluate("document.querySelector('#btn-settings').offsetWidth") <= 70, 'settings button too large'

        # nothing wider than the screen
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'page scrolls sideways'

        # search, filters, and the hint for matches outside the filters
        page.fill('#search', 'north')
        page.wait_for_function("document.querySelector('#count').textContent === '4 of 11'")
        page.click('#chips [data-type="polyline"]')
        page.wait_for_function("document.querySelector('#count').textContent === '2 of 11'")
        assert page.inner_text('#hint-text') == '2 more outside the filters'
        page.click('#hint-show')
        page.wait_for_function("document.querySelector('#count').textContent === '4 of 11'")
        page.click('#search-clear')
        page.wait_for_function("document.querySelector('#count').textContent === '11 layers'")
        assert page.evaluate("document.activeElement.id") == 'search'

        # sort through the chooser sheet
        page.click('#btn-sort')
        page.click('.choice[data-key="count:1"]')
        page.wait_for_function("document.querySelector('#list .rname').textContent === '26 Demo North wheat'")
        assert 'Objects' in page.inner_text('#btn-sort')
        page.click('#btn-sort')
        page.click('.choice[data-key="index:0"]')

        # layer details; the sheet closes by X, Escape and a click outside
        page.click('#list .lrow[data-layer="0"] .rowmain')
        page.wait_for_selector('.sheet svg.preview')
        assert page.locator('.sheet svg.preview path').count() == 48
        assert 'Line 18' in page.inner_text('.sheet')
        assert page.evaluate("Math.min(...[...document.querySelectorAll('.sheet .tablewrap')].map(e => e.offsetHeight))") > 60, 'a table in the sheet is squeezed'
        assert page.evaluate("[...document.querySelectorAll('.sheet .btn')].every(b => b.scrollWidth <= b.clientWidth + 1)"), 'button text is cut off'
        page.wait_for_timeout(400)
        shot(page, f'{device}-detail')
        page.click('.sheet [aria-label="Close"]')
        page.wait_for_selector('.sheet', state='detached')
        page.click('#list .lrow[data-layer="0"] .rowmain')
        page.keyboard.press('Escape')
        page.wait_for_selector('.sheet', state='detached')
        page.click('#list .lrow[data-layer="0"] .rowmain')
        page.wait_for_selector('.sheet')
        page.mouse.click(5, 5)
        page.wait_for_selector('.sheet', state='detached')

        # fields: plots and AB lines together; selecting a field selects its layers
        page.click('[data-tab="fields"]')
        page.wait_for_function("document.querySelector('#count').textContent === '7 fields'")
        assert '1 Plots, 1 AB lines' in page.inner_text('#list .lrow >> nth=0')
        shot(page, f'{device}-fields')
        page.click('#list .lrow[data-group="26_demo_north_barley"] .check')
        assert page.inner_text('#sel-count') == '2 selected (1 with plots)'
        page.click('#list .lrow[data-group="26_demo_north_wheat"] .rowmain')
        page.wait_for_selector('#banner:not([hidden])')
        assert page.inner_text('#banner-title') == '26 Demo North wheat'
        assert page.locator('#list .lrow').count() == 2
        page.click('#btn-group-select')
        page.wait_for_function("document.querySelector('#sel-count').textContent.startsWith('4 selected')")
        page.click('#btn-back')
        page.wait_for_selector('#banner', state='hidden')
        assert page.get_attribute('#list .lrow[data-group="26_demo_north_wheat"] .check', 'aria-checked') == 'true'

        # export: plots -> a zip with one KML per field and no AB lines
        page.click('#sel-export')
        page.wait_for_selector('#plan')
        page.click('.sheet [data-key="plots"]')
        assert 'AB lines never go to KML' in page.inner_text('#plan')
        shot(page, f'{device}-export')
        page.click('#pick-name')
        page.click('.choice[data-key="attr:ENTRY"]')
        page.wait_for_function("document.querySelector('#pick-name').textContent === 'Column ENTRY'")
        with page.expect_download() as dl:
            page.click('#export-go')
        data = open(dl.value.path(), 'rb').read()
        assert dl.value.suggested_filename.startswith('Demo trials 2026_plots_20') and dl.value.suggested_filename.endswith('.zip')
        z = zipfile.ZipFile(io.BytesIO(data))
        assert z.testzip() is None
        names = z.namelist()
        assert len(names) == 2 and all(n.endswith('.kml') and '_AB' not in n for n in names), names
        kml = z.read(names[0]).decode()
        assert kml.count('<Placemark>') == 48 and '<name>Line 18</name>' in kml and 'LineString' not in kml
        page.wait_for_selector('#export-result')
        assert '2 files with 108 shapes' in page.inner_text('#export-result')
        shot(page, f'{device}-export-done')

        # outlines -> one KML with one polygon per field
        page.click('text=Change options')
        page.click('.sheet [data-key="outlines"]')
        page.click('#opt-stamp')
        with page.expect_download() as dl:
            page.click('#export-go')
        assert dl.value.suggested_filename == 'Demo trials 2026_field_outlines.kml'
        kml = open(dl.value.path(), encoding='utf-8').read()
        assert kml.count('<Placemark>') == 2 and '<name>26 Demo North barley</name>' in kml
        page.click('text=Change options')
        page.click('#opt-stamp')

        # GeoJSON -> every drawable layer, in longitude / latitude
        page.click('.sheet [data-key="geojson"]')
        with page.expect_download() as dl:
            page.click('#export-go')
        z = zipfile.ZipFile(dl.value.path())
        assert len(z.namelist()) == 4
        gj = json.loads(z.read(next(n for n in z.namelist() if 'barley_AB' in n)))
        lon, lat = gj['features'][0]['geometry']['coordinates'][0]
        assert 10.7 < lon < 10.9 and 59.6 < lat < 59.7, (lon, lat)
        page.click('#export-done')
        page.wait_for_selector('.sheet', state='detached')

        # a wrong coordinate system is flagged before exporting
        page.click('#sel-export')
        page.click('#pick-epsg')
        page.click('.choice[data-key="4326"]')
        page.wait_for_selector('#epsg-note')
        assert 'do not look like WGS 84' in page.inner_text('#epsg-note')
        page.click('#pick-epsg')
        page.fill('#epsg-other', '3857')
        page.click('text=Use')
        assert 'Supported' in page.inner_text('.sheet >> nth=-1')
        page.fill('#epsg-other', '25832')
        page.click('text=Use')
        page.wait_for_selector('#epsg-note', state='detached')
        page.keyboard.press('Escape')

        # selection bar: all shown, selected filter, clear
        page.click('[data-tab="layers"]')
        page.click('#sel-all')
        page.wait_for_function("document.querySelector('#sel-count').textContent.startsWith('11 selected')")
        page.click('#sel-clear')
        page.wait_for_function("document.querySelector('#sel-count').textContent === 'None ticked'")

        # settings: theme and size change the page, and are remembered
        page.click('#btn-settings')
        page.click('.sheet [data-key="day"]')
        assert page.evaluate("getComputedStyle(document.body).backgroundColor") == 'rgb(244, 246, 249)'
        page.click('.sheet [data-key="large"]')
        assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ctl').trim()") == '64px'
        shot(page, f'{device}-settings-day-large')
        page.click('.sheet [data-key="auto"]')
        page.keyboard.press('Escape')
        page.reload()
        assert page.evaluate("document.documentElement.dataset.theme") == 'day'
        assert page.evaluate("getComputedStyle(document.body).backgroundColor") == 'rgb(244, 246, 249)'
        page.click('#btn-sample')
        page.wait_for_selector('#project:not([hidden])')
        assert page.inner_text('#count') == '11 layers'
        shot(page, f'{device}-day')

        # touch targets: nothing clickable is smaller than the size step allows
        small = page.evaluate("""() => [...document.querySelectorAll('button')].filter(b => b.offsetParent && (b.offsetHeight < 28 || b.offsetWidth < 28)).map(b => b.id || b.textContent.trim().slice(0, 20))""")
        assert not small, small
        ctx.close()

finish('flow', errors)
