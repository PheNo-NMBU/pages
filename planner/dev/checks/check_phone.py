"""A phone or tablet plans without the shared folder: it opens the master as a file, sends its changes back as a file,
and an editor on a computer takes them in. A layer changed in the master too since the phone opened it is marked, and
nothing is put into the master that the editor did not tick."""
import json
import os
import tempfile

from common import browser, finish, open_page, sample_file, server, shot, stand_in_tiles

READ = "(async (name) => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('phone-test'); return await (await (await d.getFileHandle(name)).getFile()).text(); })"
WRITE_COPY = "(async ([name, text]) => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('phone-test')).getDirectoryHandle('users', { create: true }); const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); })"
WS = 'window.planner.store.get().ws'


def close_sheets(page):
    while page.locator('.sheet').count():
        page.keyboard.press('Escape')
        page.wait_for_timeout(60)


def clear_toasts(page):
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")


def confirm_restore(page):
    page.wait_for_selector('#confirm-yes, .toast:has-text("Restored")', timeout=60000)
    if page.locator('#confirm-yes').count():
        page.click('#confirm-yes')


def main():
    errors = []
    with server() as url, browser() as b:
        # the computer shares the master into a folder (a stand-in folder in the browser's own storage)
        ctx, pc = open_page(b, 'desktop', 'about:blank', errors, name='Editor')
        stand_in_tiles(ctx)
        pc.goto(url + 'planner/')
        pc.wait_for_function("window.planner && window.planner.store.get().ready")
        pc.set_input_files('#file-layers', sample_file())
        pc.wait_for_function(f"Object.keys({WS}.fields).length >= 2", timeout=60000)
        pc.evaluate("window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('phone-test', { create: true })")
        pc.evaluate("window.planner.backup.open()")
        clear_toasts(pc)
        pc.click('#bk-share')
        pc.wait_for_function("document.querySelector('#bk-status')?.textContent.startsWith('Shared')", timeout=60000)
        close_sheets(pc)
        master = pc.evaluate(READ + "('planner-backup.json')")
        fields = json.loads(master)['workspace']['workspace']['fields']
        ids = sorted(fields)[:2]
        names = [fields[i]['name'] for i in ids]

        # the phone opens it as a file: the shared folder itself is not offered there
        path = os.path.join(tempfile.mkdtemp(), 'planner-backup.json')
        with open(path, 'w', encoding='utf8') as f:
            f.write(master)
        ctx2, phone = open_page(b, 'phone', 'about:blank', errors, name='Phone')
        stand_in_tiles(ctx2)
        phone.add_init_script("window.showDirectoryPicker = undefined; navigator.canShare = undefined")
        phone.goto(url + 'planner/')
        phone.wait_for_function("window.planner && window.planner.store.get().ready")
        phone.evaluate("window.planner.backup.open()")
        phone.wait_for_timeout(400)
        assert phone.locator('#bk-share').count() == 0 and phone.is_visible('#bk-phone-open') and phone.locator('#bk-phone-send').count() == 0
        shot(phone, 'phone-shared-start')
        phone.set_input_files('#bk-phone-file', path)
        confirm_restore(phone)
        phone.wait_for_function("document.querySelector('#where-pill')?.textContent === 'Copy on this device'", timeout=60000)
        assert phone.evaluate(f"Object.keys({WS}.fields).length") == len(fields)

        # the phone changes the first layer and adds a season; the computer changes the second layer and the first too
        phone.evaluate(f"""(([a]) => {{ const P = window.planner, ws = P.store.get().ws;
            P.setWs(P.M.addGroup({{ ...ws, fields: {{ ...ws.fields, [a]: {{ ...ws.fields[a], category: 'other' }} }} }}, 'From the phone', 'g-phone')); }})""", [ids[0]])
        phone.wait_for_function(f"{WS}.log.some(e => e.what.includes('From the phone'))")
        pc.evaluate("document.querySelector('#shared-status').textContent = ''")
        pc.evaluate(f"""(([a, c]) => {{ const P = window.planner, ws = P.store.get().ws;
            P.setWs({{ ...ws, fields: {{ ...ws.fields, [a]: {{ ...ws.fields[a], category: 'permanent' }}, [c]: {{ ...ws.fields[c], category: 'other' }} }} }}); }})""", ids)
        pc.wait_for_function("document.querySelector('#shared-status')?.textContent.startsWith('Saved to the shared folder')", timeout=60000)

        # sending: without a share sheet the file is downloaded, named after the person, and says which master it came from
        phone.evaluate("window.planner.backup.open()")
        assert phone.is_visible('#bk-phone-send')
        clear_toasts(phone)
        with phone.expect_download() as dl:
            phone.click('#bk-phone-send')
        d = dl.value
        assert d.suggested_filename == 'Phone.json', d.suggested_filename
        sent = open(d.path(), encoding='utf8').read()
        assert json.loads(sent)['basedOn'] == json.loads(master)['saved']
        phone.wait_for_function("document.querySelector('#bk-status')?.textContent.includes('Copies of colleagues')")
        phone.wait_for_timeout(400)
        shot(phone, 'phone-shared-sent')

        # the editor finds it among the copies; the layer changed on both sides is marked, and nothing is ticked yet
        pc.evaluate(WRITE_COPY, ['Phone.json', sent])
        pc.evaluate("window.planner.backup.copiesSheet()")
        pc.wait_for_selector('[data-copy="Phone"]')
        assert 'from a phone or tablet' in pc.inner_text('[data-copy="Phone"]')
        clear_toasts(pc)
        pc.click('[data-copy="Phone"]')
        pc.wait_for_selector('#take-list')
        state = pc.evaluate("Object.fromEntries([...document.querySelectorAll('#take-list input')].map(i => [i.dataset.field, i.dataset.state]))")
        assert state.get(ids[0]) == 'both', state
        assert ids[1] not in state, ('a layer only the master changed is not offered', state)
        assert 'Changed in both' in pc.inner_text('#take-list')
        assert pc.locator('#take-list input:checked').count() == 0
        pc.wait_for_timeout(400)
        shot(pc, 'desktop-take-from-phone')
        before = pc.evaluate(f"{WS}.fields['{ids[1]}'].category")
        pc.check(f'#take-list input[data-field="{ids[0]}"]')
        clear_toasts(pc)
        pc.click('#take-go')
        pc.wait_for_selector('.toast >> text=put into the master')
        after = pc.evaluate(f"[{WS}.fields['{ids[0]}']?.category ?? Object.values({WS}.fields).find(f => f.name === '{names[0]}')?.category, {WS}.fields['{ids[1]}'].category]")
        assert after == ['other', before], after
        ctx.close()
        ctx2.close()
    finish('phone', errors)


if __name__ == '__main__':
    main()
