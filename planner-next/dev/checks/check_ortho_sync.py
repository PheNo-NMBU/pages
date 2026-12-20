"""Orthomosaics in a shared (sync) folder seen from two computers: removing one there takes it off the other
computer's list too; viewing the master, removing one here keeps it away; the same file from another place is
listed once, also for an entry from before content fingerprints; a double already listed shows in Manage."""
import base64
import os
import shutil
import tempfile

from common import ROOT, browser, finish, open_page, server, stand_in_tiles

FIX = os.path.join(ROOT, 'planner', 'tests', 'fixtures')
tmp = tempfile.mkdtemp()
alpha = os.path.join(tmp, 'Alpha 2026-06-01.tif')
beta = os.path.join(tmp, 'Beta 2026-06-02.tif')
shutil.copy2(os.path.join(FIX, 'tiles-deflate.tif'), alpha)
shutil.copy2(os.path.join(FIX, 'geo-lzw.tif'), beta)
os.makedirs(os.path.join(tmp, 'pc'))
elsewhere = os.path.join(tmp, 'pc', 'Beta 2026-06-02.tif')     # the same file in another place
shutil.copy2(beta, elsewhere)
errors = []
JSON_IMAGES = "(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('sh'); return JSON.parse(await (await (await d.getFileHandle('planner-backup.json')).getFile()).text()).images.map(r => r.name); })()"
NAMES = "window.planner.store.get().images.map(r => r.name).sort()"
PICKER = "window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('sh', { create: true })"
# the whole shared folder as {path: base64}, to carry it to the other computer (each browser context has its own storage)
DUMP = """(async () => { const out = {}; const walk = async (d, p) => { for await (const [n, e] of d.entries()) {
  if (e.kind === 'directory') await walk(e, p + n + '/'); else { const b = new Uint8Array(await (await e.getFile()).arrayBuffer());
  let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); out[p + n] = btoa(s); } } };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('sh'), ''); return out; })()"""
LOAD = """async (files) => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('sh', { create: true });
  for await (const n of root.keys()) await root.removeEntry(n, { recursive: true });
  for (const [p, b64] of Object.entries(files)) { const parts = p.split('/'); let d = root;
    for (const x of parts.slice(0, -1)) d = await d.getDirectoryHandle(x, { create: true });
    const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
    await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); await w.close(); } }"""


def ready(page):
    page.wait_for_function("window.planner && window.planner.store.get().ready")


def open_shared(page):
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
    page.evaluate("window.planner.backup.openShared(() => {}, null, { confirmed: true })")
    page.wait_for_selector('.toast >> text=Restored', timeout=60000)


def remove(page, name, button):
    rid = page.evaluate(f"window.planner.store.get().images.find(r => r.name === {name!r}).id")
    page.evaluate(f"window.planner.images.action('i-menu', '{rid}')")
    page.click('.choice[data-key="remove"]')
    page.wait_for_selector('#confirm-yes')
    assert button in page.inner_text('#confirm-yes'), page.inner_text('#confirm-yes')
    page.click('#confirm-yes')
    page.wait_for_function(f"!window.planner.store.get().images.some(r => r.name === {name!r})")


with server() as url, browser() as b:
    # computer A shares both pictures into the folder and edits the master
    ctxA, a = open_page(b, 'desktop', 'about:blank', errors)
    stand_in_tiles(ctxA)
    ctxA.add_init_script(PICKER)
    a.goto(url + 'planner-next/')
    ready(a)
    for i, f in enumerate((alpha, beta)):
        a.set_input_files('#file-images', f)
        a.wait_for_function(f"window.planner.store.get().images.length === {i + 1}", timeout=60000)
    a.evaluate("window.planner.backup.open()")
    a.click('#bk-share')
    a.wait_for_function("document.querySelector('#bk-status')?.textContent.startsWith('Shared')", timeout=60000)
    a.evaluate("document.querySelectorAll('.sheet [aria-label=\"Close\"]').forEach(x => x.click())")

    # computer B opens the folder: both pictures, viewing the master
    ctxB, bp = open_page(b, 'desktop', 'about:blank', errors)
    stand_in_tiles(ctxB)
    ctxB.add_init_script(PICKER)
    bp.goto(url + 'planner-next/')
    ready(bp)
    bp.evaluate(LOAD, a.evaluate(DUMP))
    open_shared(bp)
    assert bp.evaluate(NAMES) == ['Alpha 2026-06-01.tif', 'Beta 2026-06-02.tif'], bp.evaluate(NAMES)
    assert bp.evaluate("window.planner.backup.mode()") == 'view'

    # A removes Alpha from the master; when B takes the folder again, Alpha leaves B's list too
    remove(a, 'Alpha 2026-06-01.tif', 'Remove')
    for _ in range(60):        # saved into the shared folder by itself a few seconds later
        if a.evaluate(JSON_IMAGES) == ['Beta 2026-06-02.tif']:
            break
        a.wait_for_timeout(1000)
    assert a.evaluate(JSON_IMAGES) == ['Beta 2026-06-02.tif'], a.evaluate(JSON_IMAGES)
    bp.evaluate(LOAD, a.evaluate(DUMP))
    open_shared(bp)
    assert bp.evaluate(NAMES) == ['Beta 2026-06-02.tif'], (bp.evaluate("window.planner.store.get().images.map(r => [r.name, r.where, r.status])"), bp.inner_text('.toast:has-text("Restored")'))
    assert 'removed in the shared folder' in bp.inner_text('.toast:has-text("Restored")')

    # B, only viewing, removes Beta from this computer: it is not brought back by the folder, and comes back when added by hand
    remove(bp, 'Beta 2026-06-02.tif', 'Remove here')
    open_shared(bp)
    assert bp.evaluate(NAMES) == [], bp.evaluate(NAMES)
    bp.reload()
    ready(bp)
    bp.wait_for_timeout(1500)
    assert bp.evaluate(NAMES) == [], bp.evaluate(NAMES)
    bp.set_input_files('#file-images', beta)
    bp.wait_for_function("window.planner.store.get().images.length === 1", timeout=60000)
    open_shared(bp)
    assert bp.evaluate(NAMES) == ['Beta 2026-06-02.tif'], bp.evaluate(NAMES)

    # an entry from before 0.54 has no fingerprint of its content: the same file from another place (the sync folder, with a new
    # date) is still the same entry, not a second one
    bid = bp.evaluate("window.planner.store.get().images[0].id")
    bp.evaluate(f"window.planner.images.patch('{bid}', {{ print: null }})")
    os.utime(elsewhere, (os.stat(elsewhere).st_atime, os.stat(elsewhere).st_mtime + 86400))
    bp.set_input_files('#file-images', elsewhere)
    bp.wait_for_timeout(2500)
    assert bp.evaluate("window.planner.store.get().images.length") == 1, bp.evaluate(NAMES)
    # a double already in the list shows in Manage, which removes one of the two
    bp.evaluate("(() => { const s = window.planner.store.get(); window.planner.store.set({ images: [...s.images, { ...s.images[0], id: 'twin', where: 'old place', status: 'missing' }] }); })()")
    bp.click('#i-manage')
    bp.wait_for_selector('#img-manager li[data-image="twin"]')
    assert 'Listed twice' in bp.text_content('#img-manager li[data-image="twin"]')
    bp.click('#img-manager li[data-image="twin"] [data-m="m-drop"]')
    bp.click('#confirm-yes')
    bp.wait_for_function("window.planner.store.get().images.length === 1")
    assert 'Listed twice' not in bp.text_content('#img-manager')
    # several doubles at once: Remove all doubles keeps the entry on the map and drops each one that waits for its file
    bp.evaluate("(() => { const s = window.planner.store.get(), r = s.images[0]; window.planner.store.set({ images: [...s.images, { ...r, id: 'twin2', where: '', status: 'locked', season: '2026' }, { ...r, id: 'twin3', where: '', status: 'missing' }] }); })()")
    bp.wait_for_selector('#m-doubles-all')
    assert 'Remove all doubles (2)' in bp.inner_text('#m-doubles-all'), bp.inner_text('#m-doubles-all')
    bp.click('#m-doubles-all')
    bp.click('#confirm-yes')
    bp.wait_for_function("window.planner.store.get().images.length === 1")
    assert bp.evaluate("window.planner.store.get().images[0].id") == bid
    assert bp.evaluate("window.planner.store.get().images[0].season") == '2026', 'the season of the entry that went is taken over'
    assert not bp.query_selector('#m-doubles-all')
    # after a restore, a double is tidied by itself: the entry that waits for its file goes, the one on the map stays
    bp.evaluate("(() => { const s = window.planner.store.get(); window.planner.store.set({ images: [...s.images, { ...s.images[0], id: 'twin4', where: '', status: 'locked' }] }); })()")
    assert bp.evaluate("window.planner.images.tidyDoubles({ safe: true })") == 1
    assert bp.evaluate("window.planner.store.get().images.map(r => r.id)") == [bid]

finish('ortho sync', errors)
