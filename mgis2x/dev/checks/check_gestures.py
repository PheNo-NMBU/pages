"""Touch gestures: each one does what a button also does, and they do not fight each other."""
from common import browser, finish, open_page, server

errors = []

TOUCH = """
async ([sel, dx, dy, holdMs, ox, oy]) => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect();
  const x0 = r.left + (ox ?? r.width / 2), y0 = r.top + (oy ?? Math.min(r.height / 2, 30));
  const fire = (type, x, y) => {
    const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
  };
  fire('touchstart', x0, y0);
  if (holdMs) await new Promise((r) => setTimeout(r, holdMs));
  for (let i = 1; i <= 8; i++) { fire('touchmove', x0 + dx * i / 8, y0 + dy * i / 8); await new Promise((r) => setTimeout(r, 8)); }
  fire('touchend', x0 + dx, y0 + dy);
  await new Promise((r) => setTimeout(r, 60));
}
"""

with server() as url, browser() as b:
    for device in ('phone', 'tablet'):
        ctx, page = open_page(b, device, url, errors)
        page.click('#btn-sample')
        page.wait_for_selector('#project:not([hidden])')
        tab = lambda: page.get_attribute('[data-tab="fields"]', 'aria-selected')
        touch = lambda sel, dx, dy, hold=0, ox=None, oy=None: page.evaluate(TOUCH, [sel, dx, dy, hold, ox, oy])

        # sideways swipe on the list changes tab; a vertical move or a short swipe does not
        touch('#list', 0, -200)
        assert tab() == 'false'
        touch('#list', -40, 0)
        assert tab() == 'false'
        touch('#list', -150, 10)
        assert tab() == 'true'
        touch('#list', -150, 0)          # already on the last tab
        assert tab() == 'true'

        # hold a field row: selects all its layers, and does not open it
        page.wait_for_timeout(950)
        touch('#list .lrow[data-group="26_demo_south_oats"] .rowmain', 0, 0, 650)
        assert page.inner_text('#sel-count').startswith('2 selected')
        assert page.is_hidden('#banner')
        page.wait_for_timeout(450)   # the tap that ends a hold is ignored for a moment

        # inside a field: swipe right goes back, so does a pull down at the top after a rest
        page.click('#list .lrow[data-group="26_demo_south_oats"] .rowmain')
        page.wait_for_selector('#banner:not([hidden])')
        touch('#list', -150, 0)           # left does nothing here
        assert page.is_visible('#banner')
        touch('#list', 150, 0)
        assert page.is_hidden('#banner') and tab() == 'true'
        page.click('#list .lrow[data-group="26_demo_south_oats"] .rowmain')
        page.wait_for_timeout(950)
        touch('#list', 0, 60)
        assert page.is_visible('#banner')
        touch('#list', 0, 160)
        assert page.is_hidden('#banner')

        touch('#list', 150, 0)
        assert tab() == 'false'

        # hold a layer row: selects it
        touch('#list .lrow[data-layer="8"] .rowmain', 0, 0, 650)
        assert page.inner_text('#sel-count').startswith('3 selected')
        # a hold that turns into a scroll selects nothing
        touch('#list .lrow[data-layer="9"] .rowmain', 0, -80, 200)
        assert page.inner_text('#sel-count').startswith('3 selected')

        # sheet: a short pull leaves it open, a long pull from the top strip closes it
        page.click('#sel-export')
        page.wait_for_selector('.sheet')
        page.wait_for_timeout(300)
        touch('.sheet-top', 0, 60)
        assert page.locator('.sheet').count() == 1
        assert page.evaluate("document.querySelector('.sheet').style.transform") == ''
        touch('.sheet-top', 0, 170)
        assert page.locator('.sheet').count() == 0

        # from the sheet's content: only after it has rested at the top, and with a longer pull
        page.click('#sel-export')
        page.wait_for_selector('.sheet')
        page.evaluate("document.dispatchEvent(new Event('scroll'))")   # the content just scrolled
        touch('.sheet-body', 0, 250, 0, None, 120)
        assert page.locator('.sheet').count() == 1
        page.wait_for_timeout(950)
        touch('.sheet-body', 0, 150, 0, None, 120)                      # rested, but too short for content
        assert page.locator('.sheet').count() == 1
        touch('.sheet-body', 0, 250, 0, None, 120)
        assert page.locator('.sheet').count() == 0

        # chips scroll sideways by themselves and never switch tab
        touch('#chips', -200, 0)
        assert tab() == 'false'
        ctx.close()

finish('gestures', errors)
