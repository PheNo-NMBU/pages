"""Two languages: a new browser starts in Norwegian, one that was in use stays in English, the choice is kept and
travels with the backup, and no English is left on the pages and sheets a user meets."""
import json
import os
import re

from common import DEVICES, browser, finish, named, open_page, sample_file, server, shot, stand_in_tiles, open_settings

errors, english = [], []
READY = "window.planner && planner.store.get().ready"

# common English words that are not Norwegian ones; names the user gave, file names and names of services are taken out first
ENGLISH = re.compile(r"\b(the|and|with|from|your|this|that|these|when|which|plots?|lines?|layers?|labels?|rows?|columns?|fields?|seasons?|trials?|images?|pictures?|"
                     r"add|save|open|close|cancel|done|show|hide|move|copy|delete|remove|undo|redo|choose|pick|press|tap|draw|new|name|settings|search|select|nothing|each|by)\b", re.I)
KEEP = re.compile(r"«[^»]*»|\S+\.(?:json|csv|tif|mgis2x|html|geojson|\{\w+\})\S*|26 Demo [\w ]+|Demo trials 2026|Demo farm 2026|Sign posts|Empty layer|images/prepared|Sentinel Hub by Planet|Oats 2027|Prj_Label|MGIS2X Manager|Add a trial…?|"
                  r"Språk / Language|Escape|Ctrl\+click|Shift\+\w+|Google My Maps|My Maps|plot-seed|\bBy layer\b|Cloud Optimized GeoTIFF|cloud optimi[sz]ed|Row|Column|^Delete$|^NAME$|kolonnene ROW, COL, NAME", re.I)
WORDS = """() => { const seen = (e) => e.checkVisibility ? e.checkVisibility() : true, out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!/^(SCRIPT|STYLE|NOSCRIPT|CODE)$/.test(n.parentNode.nodeName) && n.data.trim() && seen(n.parentNode)) out.push(n.data.trim());
  for (const a of ['title', 'aria-label', 'placeholder']) for (const e of document.querySelectorAll(`[${a}]`)) if (seen(e)) out.push(e.getAttribute(a));
  return [...new Set(out)]; }"""


def no_english(page, where):
    page.wait_for_timeout(250)
    left = [t for t in page.evaluate(WORDS) if ENGLISH.search(KEEP.sub(' ', t))]
    if left:
        english.append(f'{where}: {left}')


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(80)


with server() as base, browser() as b:
    for device in (os.environ.get('ONLY') or ' '.join(DEVICES)).split():
        # a new browser: Norwegian from the first moment, with the button for English at hand
        ctx, page = open_page(b, device, 'about:blank', errors, name=None, lang=None)
        stand_in_tiles(ctx)
        page.set_default_timeout(8000)
        page.goto(base + 'planner/')
        page.wait_for_function(READY)
        assert page.evaluate("document.documentElement.lang") == 'nb'
        assert 'Planlegg et feltforsøk' in page.inner_text('#empty') and page.title() == 'Forsøksplanlegger'
        assert not page.evaluate("document.documentElement.classList.contains('untranslated')")
        shot(page, f'norwegian-start-{device}')
        no_english(page, f'{device} start')

        # one tap changes to English, and it stays so; the other tools on this site follow
        page.click('#btn-lang2')
        page.wait_for_function("document.documentElement.lang === 'en' && " + READY)
        assert 'Plan a field trial' in page.inner_text('#empty')
        page.reload()
        page.wait_for_function(READY)
        assert page.evaluate("document.documentElement.lang") == 'en'
        page.goto(base + 'mgis2x/')
        page.wait_for_selector('#btn-pick')
        assert page.inner_text('#btn-pick') == 'Choose file…'
        page.goto(base)
        page.wait_for_function("document.querySelector('#guide').textContent.startsWith('A short guide')")
        page.click('#language')
        page.wait_for_function("document.querySelector('#guide').textContent.startsWith('En kort veiledning')")
        page.click('#guide')
        page.wait_for_selector('h1:has-text("en kort veiledning")')
        page.evaluate("location.hash = '#build'")
        page.click('#other-language')
        page.wait_for_url('**/guide.html#build')
        page.goto(base + 'mgis2x/')
        page.wait_for_function("document.querySelector('#btn-pick').textContent === 'Velg fil…'")
        page.click('#btn-sample')
        page.wait_for_selector('.rname')
        no_english(page, f'{device} Manager')

        # back in the planner: the sheets a user meets, each without English
        page.goto(base + 'planner/')
        page.wait_for_function(READY)
        assert page.evaluate("document.documentElement.lang") == 'nb'
        page.evaluate("localStorage.setItem('mgis2x.me', '\"Kari\"')")
        page.reload()
        page.wait_for_function(READY)
        page.set_input_files('#file-layers', sample_file())
        page.wait_for_function("Object.keys(planner.store.get().ws.fields).length > 3")
        page.wait_for_selector('.sheet', state='detached')
        no_english(page, f'{device} sample')
        open_settings(page)
        page.wait_for_selector('#set-history')
        shot(page, f'norwegian-settings-{device}')
        no_english(page, f'{device} settings')
        page.click('#set-history')
        page.wait_for_selector('#history-list .histrow')
        assert 'Laget sesongen «Demo trials 2026»' in page.inner_text('#history-list')
        assert page.evaluate("planner.store.get().ws.log[0].what").startswith('Made the season "Demo trials 2026"'), 'the history is stored in English'
        no_english(page, f'{device} history')
        close_sheets(page)

        page.evaluate("() => { planner.trials.openBuilder(); }")
        page.wait_for_selector('#tb-preview svg')
        shot(page, f'norwegian-builder-{device}')
        no_english(page, f'{device} builder')
        page.fill('#tb-name', 'Oats 2027')
        page.click('#tb-place')
        page.wait_for_function("Object.values(planner.store.get().ws.fields).some(f => f.trial)")
        fid = page.evaluate("Object.values(planner.store.get().ws.fields).find(f => f.trial).id")
        for tab in ('move', 'exact', 'align'):
            page.click(f'#pos-tab-{tab}')
            no_english(page, f'{device} position {tab}')
        close_sheets(page)
        for sheet in ('labelsSheet', 'exportSheet', 'machineSheet', 'flightSheet', 'fitSheet', 'historySheet', 'tractorsSheet', 'trialMenu'):
            page.evaluate("([s, id]) => { planner.trials[s](id); }", [sheet, fid])       # with no drone picture, flightSheet says so in a message
            no_english(page, f'{device} {sheet}')
            shot(page, f'norwegian-{sheet}-{device}')
            close_sheets(page)
        for what, call in (('backup', 'planner.backup.open()'), ('farms', 'planner.farmsSheet()'), ('timeline', 'planner.timelineSheet()'), ('snapping', 'planner.snapSheet()'),
                           ('doubles', 'planner.duplicatesSheet()'), ('set-up', 'planner.setupSheet()'), ('plan', "document.querySelector('#btn-plan').click()"), ('table', f"planner.openTable({json.dumps(fid)}, 0)")):
            page.evaluate(f'() => {{ {call}; }}')
            page.wait_for_timeout(200)
            no_english(page, f'{device} {what}')
            shot(page, f'norwegian-{what}-{device}')
            close_sheets(page)
        if DEVICES[device]['viewport']['width'] >= 1000:
            gid = page.evaluate("planner.store.get().ws.groups[0].id")
            for act, target in (('g-style', gid), ('g-menu', gid), ('f-menu', fid)):
                page.locator(f'[data-act="{act}"][data-id="{target}"]').first.click()
                no_english(page, f'{device} {act}')
                shot(page, f'norwegian-{act}-{device}')
                close_sheets(page)
            for tab in page.locator('#panel [role="tab"]').all():
                tab.click()
                no_english(page, f'{device} {tab.inner_text()}')
        ctx.close()

    # a browser that used the planner before there was a choice keeps its English
    ctx, page = open_page(b, 'desktop', 'about:blank', errors, name=None, lang=None)
    named(ctx)
    stand_in_tiles(ctx)
    page.goto(base + 'planner/')
    page.wait_for_function(READY)
    assert page.evaluate("document.documentElement.lang") == 'en', 'used before: stays in English'
    # changing it from the top bar keeps the work, and the choice goes into the backup
    page.set_input_files('#file-layers', sample_file())
    page.wait_for_function("Object.keys(planner.store.get().ws.fields).length > 3")
    page.wait_for_selector('.sheet', state='detached')
    page.click('#btn-lang')
    page.click('#confirm-yes')
    page.wait_for_function("document.documentElement.lang === 'nb' && " + READY)
    assert page.evaluate("Object.keys(planner.store.get().ws.fields).length") > 3, 'the work is kept'
    assert page.evaluate("JSON.parse(localStorage.getItem('mgis2x.lang'))") == 'nb'
    kept = page.evaluate("planner.backup.text()")
    ctx.close()

    # the choice travels: restored on another computer by the same person it is offered there; a colleague's backup changes nothing
    for who in ('Tester', 'Kari'):
        ctx, page = open_page(b, 'desktop', 'about:blank', errors, name=who, lang=None)
        stand_in_tiles(ctx)
        page.goto(base + 'planner/')
        page.wait_for_function(READY)
        page.evaluate("async (text) => { await planner.backup.restore([{ name: 'planner-backup.json', size: text.length, getFile: async () => new File([text], 'planner-backup.json') }]); }", kept)
        page.wait_for_function("Object.keys(planner.store.get().ws.fields).length > 3")
        if who == 'Tester':
            page.click('#language-now')
            page.click('#confirm-yes')
            page.wait_for_function("document.documentElement.lang === 'nb' && " + READY)
        else:
            page.wait_for_timeout(300)
            assert page.locator('#language-now').count() == 0 and page.evaluate("JSON.parse(localStorage.getItem('mgis2x.lang'))") == 'en'
        ctx.close()

assert not english, '\n'.join(english)
finish('norwegian', errors)
