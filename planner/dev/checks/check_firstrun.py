"""What a new user meets: help in the top bar, the sample with a placed trial, and what is new after an update."""
from common import DEVICES, browser, finish, open_page, server, shot, stand_in_tiles

errors = []
with server() as url, browser() as b:
    for device in DEVICES:
        ctx, page = open_page(b, device, 'about:blank', errors, name=None)
        stand_in_tiles(ctx)
        page.set_default_timeout(8000)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")

        # a start-up check: a new user is asked for a name (for the history of changes), the shared folder and the picture quality
        page.wait_for_selector('#setup')
        assert page.is_visible('#setup-sync-state') and page.is_visible('#bk-quality'), 'folder and quality are part of the set-up'
        shot(page, f'firstrun-setup-{device}')
        page.click('#setup-done')
        assert 'Give a name' in page.inner_text('#setup-err'), 'Done needs a name'
        page.click('#bk-q-light')
        assert page.evaluate("localStorage.getItem('planner-quality')") == 'light'
        page.click('#bk-q-full')
        page.fill('#setup-name', 'Kari')
        page.click('#setup-done')
        page.wait_for_selector('#setup', state='detached')
        assert page.evaluate("JSON.parse(localStorage.getItem('mgis2x.me'))") == 'Kari'
        page.wait_for_timeout(300)

        # holding the middle mouse button pans the map
        if device == 'desktop':
            view0 = page.evaluate("(() => { const v = planner.mapview.map.getView(); return [v.getCenter(), v.getResolution()]; })()")
            page.evaluate("planner.mapview.map.getView().setZoom(12)")
            before = page.evaluate("planner.mapview.map.getView().getCenter()")
            box = page.locator('#map').bounding_box()
            x, y = box['x'] + box['width'] - 200, box['y'] + 80        # beside the words on the empty map
            page.mouse.move(x, y)
            page.mouse.down(button='middle'); page.mouse.move(x + 120, y + 60, steps=6); page.mouse.up(button='middle')
            after = page.evaluate("planner.mapview.map.getView().getCenter()")
            assert after[0] < before[0] and after[1] > before[1], (before, after)
            page.evaluate("([c, r]) => { const v = planner.mapview.map.getView(); v.setCenter(c); v.setResolution(r); }", view0)

        # the history of changes: what, then who and when on a line of its own; one action on many layers is one row that opens
        page.evaluate("""(() => { const ws = planner.store.get().ws, at = '2026-12-18T13:33:00.000Z';
          const log = [...['1_BOUNDARY', '14_BOUNDARY', '23_BOUNDARY', '38_BOUNDARY', 'SKPUMB_poly 2027'].map((n) => ({ at, by: 'Wenche Sørensen', what: `Gave "${n}" another category` })),
            { at: '2026-12-18T13:40:00.000Z', by: 'Kari', what: 'Renamed "A field with a rather long name, to see it wrap" to "B"' }];
          planner.store.set({ ws: { ...ws, log } }); })()""")
        page.click('#btn-settings')
        page.click('#set-history')
        page.wait_for_selector('#history-list .histrow')
        assert page.locator('#history-list .histrow').count() == 2
        assert 'Wenche Sørensen' in page.inner_text('#history-list'), 'the whole name'
        summary = page.inner_text('#history-list .histmany summary')
        assert '"SKPUMB_poly 2027", "38_BOUNDARY" and 3 more' in summary and '5' in summary, summary
        page.click('#history-list .histmany summary')
        assert page.locator('#history-list .histmany li').count() == 5
        overlap = page.evaluate("""[...document.querySelectorAll('#history-list .histmeta')].some((m) => { const [a, b] = m.children; const r1 = a.getBoundingClientRect(), r2 = b.getBoundingClientRect(); return r1.right > r2.left + 1 && r1.bottom > r2.top + 1 && r2.bottom > r1.top + 1; })""")
        assert not overlap, 'name and time do not overlap'
        shot(page, f'firstrun-history-{device}')
        page.keyboard.press('Escape')
        page.evaluate("planner.store.set({ ws: { ...planner.store.get().ws, log: [] } })")

        # messages: one with the same key changes in place, and no more than four show at once
        page.evaluate("for (let i = 0; i < 5; i++) planner.toast(`Copying: ${i} of 5`, '', true, 'progress')")
        assert page.locator('.toast').count() == 1 and page.inner_text('.toast') .startswith('Copying: 4 of 5')
        page.evaluate("for (let i = 0; i < 7; i++) planner.toast(`Message ${i}`)")
        assert page.locator('.toast').count() == 4, page.locator('.toast').count()
        page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")

        # a first visit is not an update: nothing pops up, and the version is noted
        assert page.locator('#news').count() == 0, 'no news on a first visit'
        version = page.evaluate("planner.version")
        assert page.evaluate("JSON.parse(localStorage.getItem('mgis2x.plannerSeenVersion'))") == version

        # help is in the top bar and fits beside the other buttons
        assert page.get_attribute('#btn-help', 'href') == 'guide.html'
        page.click('#btn-help')
        page.wait_for_selector('#help-topics .choice')
        assert page.locator('#help-topics .choice').count() >= 9, 'every section of the guide is a topic'
        page.fill('#help-search', 'trimble seeder')
        found = page.evaluate("[...document.querySelectorAll('#help-topics .choice')].map((e) => e.dataset.key)")
        assert 'export' in found and 'copy' not in found, found
        page.click('#help-topics .choice[data-key="export"]')
        page.wait_for_selector('.help-text img')
        assert page.evaluate("(() => { const s = document.querySelector('.sheet:last-child .sheet-body'); return s.scrollWidth <= s.clientWidth + 1; })()"), 'a topic fits the sheet'
        shot(page, f'firstrun-help-{device}')
        page.click('#help-back')
        assert page.input_value('#help-search') == 'trimble seeder', 'the search is kept'
        page.keyboard.press('Escape')
        assert page.evaluate("[...document.querySelectorAll('.top .btn')].every((e) => { const r = e.getBoundingClientRect(); return r.width === 0 || (r.left >= 0 && r.right <= innerWidth); })"), 'the top bar fits'
        shot(page, f'firstrun-empty-{device}')

        # the tour starts on the empty map, adds the sample, and points at something on every step
        page.click('#btn-tour')
        page.wait_for_selector('#tour[data-step="welcome"]')
        seen = []
        for _ in range(12):
            seen.append(page.get_attribute('#tour', 'data-step'))
            box = page.evaluate("(() => { const r = document.querySelector('#tour').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()")
            assert box, f'the words of step {seen[-1]} are on the screen'
            if seen[-1] != 'welcome':
                assert page.is_visible('.tour-ring'), f'step {seen[-1]} points at something'
            if seen[-1] == 'trial':
                shot(page, f'firstrun-tour-{device}')
            page.click('#tour-next')
            if seen[-1] == 'welcome':
                page.wait_for_function("Object.values(planner.store.get().ws.fields).some((f) => f.trial)")
            page.wait_for_timeout(150)
            if page.locator('#tour').count() == 0:
                break
        assert seen == ['welcome', 'add', 'list', 'trial', 'map', 'export', 'help'], seen
        assert page.locator('.tour-ring').count() == 0

        # the sample (the tour added it): the project's season, and in it a field boundary as the outline, a guide line and a trial with varieties
        page.wait_for_function("Object.values(planner.store.get().ws.fields).some((f) => f.trial)")
        ws = page.evaluate("planner.store.get().ws")
        assert len(ws['groups']) == 1 and len(ws['groups'][0]['fields']) == 8, ws['groups']
        trial = next(f for f in ws['fields'].values() if f.get('trial'))
        assert trial['trial']['data']['columns'] == ['VARIETY', 'REP']
        assert ws['outline'] and ws['fields'][ws['outline']['fieldId']]['category'] == 'boundary'
        assert len(ws['guides']) == 1
        page.wait_for_timeout(700)
        shot(page, f'firstrun-sample-{device}')

        # the trial's menu is in five parts, and every entry is still there
        page.evaluate("document.querySelectorAll('.toast .iconbtn').forEach((e) => e.click())")
        if page.is_visible('#btn-layers'):
            page.click('#btn-layers')
        page.evaluate("id => { planner.trials.trialMenu(id); }", trial["id"])
        page.wait_for_selector('.sheet .choicehead')
        heads = page.evaluate("[...document.querySelectorAll('.sheet:last-child .choicehead')].map((e) => e.textContent)")
        assert heads == ['Place', 'Design and plots', 'Export', 'In the field', 'Keep and tidy'], heads
        keys = page.evaluate("[...document.querySelectorAll('.sheet:last-child .choice')].map((e) => e.dataset.key)")
        assert set(keys) == {'position', 'anchor', 'fill', 'zoom', 'design', 'labels', 'fit', 'export', 'machine', 'mgis2x', 'stake', 'flight', 'history', 'final', 'rename', 'copy', 'category', 'remove'}, keys
        shot(page, f'firstrun-trial-menu-{device}')

        # the export page prints no stray word, and counts one file as one
        page.click('.sheet:last-child .choice[data-key="export"]')
        page.wait_for_selector('#ex-summary')
        page.wait_for_function("/\\d+ files?\\./.test(document.querySelector('#ex-summary').textContent)")
        text = page.inner_text('.sheet:last-child')
        assert 'null' not in text and 'undefined' not in text, 'no stray word on the export page'
        assert '1 files' not in text
        page.keyboard.press('Escape')

        # after an update: what is new since the version this browser last opened, each with its way into the guide
        page.evaluate("localStorage.setItem('mgis2x.plannerSeenVersion', JSON.stringify('0.31.0'))")
        page.reload()
        page.wait_for_selector('#news')
        shown = page.evaluate("[...document.querySelectorAll('#news h3')].map((e) => e.textContent)")
        assert shown and all('0.31.0' not in s for s in shown) and version in shown[0], shown
        links = page.evaluate("[...document.querySelectorAll('#news a')].map((a) => a.getAttribute('href'))")
        assert links and all(l.startswith('guide.html#') for l in links), links
        shot(page, f'firstrun-news-{device}')
        page.click('#news-ok')
        page.reload()
        page.wait_for_function("window.planner && planner.store.get().ready")
        page.wait_for_timeout(300)
        assert page.locator('#news').count() == 0, 'told once'

        # About: the version and when it was released, and the whole list on request
        page.click('#btn-settings')
        page.wait_for_selector('#about')
        about = page.inner_text('#about')
        assert version in about and 'released' in about and '2026' in about, about
        page.click('#set-news')
        page.wait_for_selector('#news')
        assert page.locator('#news section').count() >= 3
        page.click('#news-ok')

        # Soft grey: a calm middle theme between day and night that is kept after a reload
        page.click('#btn-settings')
        page.click('[role=radiogroup][aria-label=Theme] [data-key=soft]')
        page.wait_for_timeout(200)
        assert page.evaluate("document.documentElement.dataset.theme") == 'soft'
        assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()") == '#2a3038'
        shot(page, f'firstrun-soft-settings-{device}')
        page.keyboard.press('Escape')
        page.reload()
        page.wait_for_function("window.planner && planner.store.get().ready")
        assert page.evaluate("document.documentElement.dataset.theme") == 'soft', 'kept'
        shot(page, f'firstrun-soft-{device}')
        ctx.close()

        # an empty map opens far out on the equator over Africa, and "Try the sample" asks where the sample should lie
        ctx, page = open_page(b, device, 'about:blank', errors, name=None)
        stand_in_tiles(ctx)
        page.set_default_timeout(8000)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")

        # a start-up check: a new user is asked for a name (for the history of changes), the shared folder and the picture quality
        page.wait_for_selector('#setup')
        assert page.is_visible('#setup-sync-state') and page.is_visible('#bk-quality'), 'folder and quality are part of the set-up'
        shot(page, f'firstrun-setup-{device}')
        page.click('#setup-done')
        assert 'Give a name' in page.inner_text('#setup-err'), 'Done needs a name'
        page.click('#bk-q-light')
        assert page.evaluate("localStorage.getItem('planner-quality')") == 'light'
        page.click('#bk-q-full')
        page.fill('#setup-name', 'Kari')
        page.click('#setup-done')
        page.wait_for_selector('#setup', state='detached')
        assert page.evaluate("JSON.parse(localStorage.getItem('mgis2x.me'))") == 'Kari'
        page.wait_for_timeout(300)

        # holding the middle mouse button pans the map
        if device == 'desktop':
            view0 = page.evaluate("(() => { const v = planner.mapview.map.getView(); return [v.getCenter(), v.getResolution()]; })()")
            page.evaluate("planner.mapview.map.getView().setZoom(12)")
            before = page.evaluate("planner.mapview.map.getView().getCenter()")
            box = page.locator('#map').bounding_box()
            x, y = box['x'] + box['width'] - 200, box['y'] + 80        # beside the words on the empty map
            page.mouse.move(x, y)
            page.mouse.down(button='middle'); page.mouse.move(x + 120, y + 60, steps=6); page.mouse.up(button='middle')
            after = page.evaluate("planner.mapview.map.getView().getCenter()")
            assert after[0] < before[0] and after[1] > before[1], (before, after)
            page.evaluate("([c, r]) => { const v = planner.mapview.map.getView(); v.setCenter(c); v.setResolution(r); }", view0)

        # messages: one with the same key changes in place, and no more than four show at once
        page.evaluate("for (let i = 0; i < 5; i++) planner.toast(`Copying: ${i} of 5`, '', true, 'progress')")
        assert page.locator('.toast').count() == 1 and page.inner_text('.toast') .startswith('Copying: 4 of 5')
        page.evaluate("for (let i = 0; i < 7; i++) planner.toast(`Message ${i}`)")
        assert page.locator('.toast').count() == 4, page.locator('.toast').count()
        page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")
        lon, lat, res = page.evaluate("(() => { const v = planner.mapview.map.getView(); return [...ol.proj.transform(v.getCenter(), v.getProjection(), 'EPSG:4326'), v.getResolution()]; })()")
        assert abs(lon - 15) < 0.01 and abs(lat) < 0.01 and res == 4000, (lon, lat, res)
        page.click('#btn-sample')
        page.wait_for_selector('#modebar:not([hidden])')
        assert 'tap the map' in page.inner_text('#modebar-text') and page.is_hidden('#empty')
        page.keyboard.press('Escape')                     # given up: nothing is added and the welcome card is back
        assert page.is_hidden('#modebar') and page.is_visible('#empty')
        assert page.evaluate("planner.store.get().ws.groups.length") == 0
        page.click('#btn-sample')
        page.wait_for_selector('#modebar:not([hidden])')
        # the user zooms in somewhere (here: the southern half of the world, in another zone than the map began in) and taps
        page.evaluate("(() => { const v = planner.mapview.map.getView(); v.setCenter(ol.proj.transform([21.5, -3.25], 'EPSG:4326', v.getProjection())); v.setResolution(2); })()")
        page.wait_for_timeout(200)
        box = page.locator('#map').bounding_box()
        page.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        page.wait_for_function("Object.values(planner.store.get().ws.fields).some((f) => f.trial)")
        ws = page.evaluate("planner.store.get().ws")
        assert ws['zone'] == 32734, ws['zone']
        assert len(ws['groups']) == 1 and len(ws['groups'][0]['fields']) == 8 and len(ws['guides']) == 1, ws['groups']
        trial = next(f for f in ws['fields'].values() if f.get('trial'))
        at = page.evaluate("id => { const r = planner.store.get().ws.fields[id].trial.record; return ol.proj.transform([r.origin_e_mm / 1000, r.origin_n_mm / 1000], 'EPSG:' + r.zone, 'EPSG:4326'); }", trial['id'])
        assert abs(at[0] - 21.5) < 0.01 and abs(at[1] + 3.25) < 0.01, at
        page.wait_for_timeout(700)
        shot(page, f'firstrun-sample-placed-{device}')
        ctx.close()

finish('firstrun', errors)
