// One handler decides every one-finger gesture, by where the finger starts and which way it
// first clearly moves. Every gesture is a shortcut for something that also has a button.
//
// | Zone                | sideways            | down                         | hold        |
// | list, no field open | previous / next tab | (scroll)                     | select row  |
// | list, field open    | right: back         | at the top, after rest: back | select row  |
// | sheet               | -                   | close (top strip; or list at top, after rest, longer pull) | - |

const SWIPE_PX = 70, SWIPE_START = 12, CLOSE_PX = 110, BACK_PX = 105, LONG_PRESS_MS = 550, REST_MS = 900, TOP_STRIP_PX = 76, LIST_PULL = 1.7;

let lastScroll = 0;
document.addEventListener('scroll', () => { lastScroll = Date.now(); }, { capture: true, passive: true });

/**
 * @param {{
 *   topSheet: () => ({el: HTMLElement, scroller: HTMLElement, close: () => void} | null),
 *   listEl: HTMLElement, groupOpen: () => boolean, back: () => void, tab: (step: number) => void,
 *   longPress: (row: HTMLElement) => void, motion: () => boolean }} app
 */
export function installGestures(app) {
  let g = null;
  const cancelHold = () => { if (g?.hold) { clearTimeout(g.hold); g.hold = 0; } };

  document.addEventListener('touchstart', (e) => {
    cancelHold();
    g = null;
    if (e.touches.length !== 1) return;
    const target = e.target, t = e.touches[0];
    if (target.closest?.('input, textarea, select, [data-own-touch]')) return;
    const sheet = app.topSheet();
    g = { x: t.clientX, y: t.clientY, axis: '', done: false, zone: '', sheet, hold: 0 };
    if (sheet) {
      if (!sheet.el.contains(target)) { g = null; return; }
      g.zone = 'sheet';
      const fromTop = t.clientY - sheet.el.getBoundingClientRect().top;
      g.strip = fromTop <= TOP_STRIP_PX;
      g.rested = sheet.scroller.scrollTop <= 0 && Date.now() - lastScroll > REST_MS;
    } else if (app.listEl.contains(target)) {
      g.zone = 'list';
      g.rested = app.listEl.scrollTop <= 0 && Date.now() - lastScroll > REST_MS;
      const row = target.closest?.('[data-hold]');
      if (row) g.hold = setTimeout(() => { if (g) { g.done = true; app.longPress(row); } }, LONG_PRESS_MS);
    } else g = null;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!g || g.done) return;
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (!g.axis) {
      if (Math.abs(dx) < SWIPE_START && Math.abs(dy) < SWIPE_START) return;
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      cancelHold();
    }
    if (g.zone === 'sheet' && g.axis === 'y' && dy > 0 && (g.strip || g.rested) && app.motion()) {
      g.sheet.el.style.transform = `translateY(${0.8 * dy}px)`;
      g.sheet.el.style.opacity = String(Math.max(0.4, 1 - dy / 400));
    }
  }, { passive: true });

  const end = (e) => {
    cancelHold();
    if (!g) return;
    const cur = g;
    g = null;
    if (cur.done || !cur.axis || e.type === 'touchcancel') { resetSheet(cur); return; }
    const t = e.changedTouches[0], dx = t.clientX - cur.x, dy = t.clientY - cur.y;
    if (cur.zone === 'sheet') {
      const need = cur.strip ? CLOSE_PX : CLOSE_PX * LIST_PULL;
      if (cur.axis === 'y' && (cur.strip || cur.rested) && dy >= need) cur.sheet.close();
      else resetSheet(cur);
    } else if (cur.zone === 'list') {
      if (cur.axis === 'x' && Math.abs(dx) >= SWIPE_PX && Math.abs(dy) < SWIPE_PX * 0.7) {
        if (app.groupOpen()) { if (dx > 0) app.back(); }
        else app.tab(dx < 0 ? 1 : -1);
      } else if (cur.axis === 'y' && app.groupOpen() && cur.rested && dy >= BACK_PX) app.back();
    }
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', end, { passive: true });

  function resetSheet(cur) {
    if (cur.zone === 'sheet' && cur.sheet.el.isConnected) { cur.sheet.el.style.transform = ''; cur.sheet.el.style.opacity = ''; }
  }
}
