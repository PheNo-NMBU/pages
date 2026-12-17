// Sheets docked along the bottom of the map (a table, how many plots fit, a print frame...): one at a time.
// A new one takes the place of the one that is open, so they never stack up.

let open = null;

/** Dock a sheet along the bottom; the one docked before is closed. */
export function dock(sheet) {
  if (open && open !== sheet && document.contains(open.el)) open.close();
  open = sheet;
  sheet.el.classList.add('dock');
  sheet.el.parentElement.classList.add('dockwrap');
  return sheet;
}
