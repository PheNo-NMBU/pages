"""What a new user meets: help in the top bar, the sample with a placed trial, and what is new after an update."""
from common import DEVICES, browser, finish, open_page, server, shot, stand_in_tiles

errors = []
with server() as url, browser() as b:
    for device in DEVICES:
        ctx, page = open_page(b, device, 'about:blank', errors)
        stand_in_tiles(ctx)
        page.set_default_timeout(8000)
        page.goto(url + 'planner/')
        page.wait_for_function("window.planner && planner.store.get().ready")
        page.wait_for_timeout(300)

        # a first visit is not an update: nothing pops up, and the version is noted
        assert page.locator('#news').count() == 0, 'no news on a first visit'
        version = page.evaluate("planner.version")
        assert page.evaluate("JSON.parse(localStorage.getItem('mgis2x.plannerSeenVersion'))") == version

        # help is in the top bar and fits beside the other buttons
        assert page.get_attribute('#btn-help', 'href') == 'guide.html'
        assert page.evaluate("[...document.querySelectorAll('.top .btn')].every((e) => { const r = e.getBoundingClientRect(); return r.width === 0 || (r.left >= 0 && r.right <= innerWidth); })"), 'the top bar fits'
        shot(page, f'firstrun-empty-{device}')

        # the sample: the project's season, and in it a field boundary as the outline, a guide line and a trial with varieties
        page.click('#btn-sample')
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
        assert set(keys) == {'position', 'anchor', 'fill', 'zoom', 'design', 'labels', 'fit', 'export', 'machine', 'stake', 'flight', 'history', 'final', 'rename', 'copy', 'category', 'remove'}, keys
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
        ctx.close()

finish('firstrun', errors)
