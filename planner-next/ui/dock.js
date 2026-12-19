// Sheets docked along the bottom of the map (a table, how many plots fit, a print frame...): one at a time.
// A new one takes the place of the one that is open, so they never stack up. A docked sheet stays over the map
// only, never over the side bar with the layers.

let open = null;

/** Keep the docked sheet's row over the map area alone (left and right edges of #mapwrap). */
function fitToMap() {
  const wrap = open?.el.parentElement, map = document.getElementById('mapwrap');
  if (!wrap || !map) return;
  const r = map.getBoundingClientRect();
  wrap.style.left = `${Math.max(0, Math.round(r.left))}px`;
  wrap.style.right = `${Math.max(0, Math.round(window.innerWidth - r.right))}px`;
}
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  window.addEventListener('resize', fitToMap);
  const map = document.getElementById('mapwrap');
  if (map && typeof ResizeObserver === 'function') new ResizeObserver(fitToMap).observe(map);
}

// work elsewhere (the side bar, the top bar, the map's buttons) closes a sheet docked with `leaveOnWork`
const ELSEWHERE = '#panel, header.top, #measure-bar, #undo-bar, #timebar';
document.addEventListener('pointerdown', (e) => {
  if (!open?.leaveOnWork || !document.contains(open.el)) return;
  if (e.target instanceof Element && e.target.closest(ELSEWHERE) && !open.el.contains(e.target)) open.close();
}, true);

/**
 * Dock a sheet along the bottom of the map; the one docked before is closed.
 * @param {{leaveOnWork?: boolean}} [o] leaveOnWork: it closes when the person turns to something else (a table they only glance at)
 */
export function dock(sheet, { leaveOnWork = false } = {}) {
  if (open && open !== sheet && document.contains(open.el)) open.close();
  open = sheet;
  sheet.leaveOnWork = leaveOnWork;
  sheet.el.classList.add('dock');
  sheet.el.parentElement.classList.add('dockwrap');
  watch();
  fitToMap();
  return sheet;
}
