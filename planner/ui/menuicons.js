// Small pictures beside the choices of menus, so that a choice is found by its look as well as its words.
// Keys are the choices' keys; a choice can also name its own with `icon`. Lines only, in the text colour.

const P = {
  zoom: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM14.5 14.5 20 20M10 7.5v5M7.5 10h5',
  table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14',
  details: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5',
  history: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4M12 8v4l3 2',
  colour: 'M12 3c-5 0-9 3.6-9 8.2 0 3 2.4 4.8 5 4.8h1.5c1 0 1.5.8 1.2 1.6-.5 1.4.4 3.4 2.3 3.4 4.6 0 8-3.9 8-8.8C21 7 17 3 12 3zM7.5 11.5h.1M10 7.5h.1M14.5 7.5h.1M17 11h.1',
  category: 'M4 4h7l9 9-7 7-9-9zM8 8h.1',
  rename: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4M14 20h6',
  draw: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
  strays: 'M5 5h5v5H5zM14 14h5v5h-5zM10 10l4 4',
  zone: 'M8 8h8v8H8zM4 4h16v16H4z',
  up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', top: 'M5 4h14M12 20V8M6 14l6-6 6 6',
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  copy: 'M8 8h11v11H8zM5 16H4V4h12v1',
  export: 'M12 3v12M7 8l5-5 5 5M5 15v5h14v-5',
  protect: 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3', unlock: 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 7.5-2',
  lock: 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  style: 'M12 3c-5 0-9 3.6-9 8.2 0 3 2.4 4.8 5 4.8h1.5c1 0 1.5.8 1.2 1.6-.5 1.4.4 3.4 2.3 3.4 4.6 0 8-3.9 8-8.8C21 7 17 3 12 3z',
  showall: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', show: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  hideall: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 5.4-1.6', hide: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 5.4-1.6',
  trial: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 14v6M13.5 17h6',
  sortaz: 'M4 6h8M4 12h6M4 18h4M17 5v14M14 16l3 3 3-3',
  names: 'M5 4h10l4 4v12H5zM8 12h8M8 16h5', 'names-in': 'M5 4h10l4 4v12H5zM12 9v7M9 13l3 3 3-3',
  clearstyle: 'M4 20L20 4M6 6h.1M18 18h.1',
  distance: 'M3 17 17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  area: 'M4 18 8 5l11 3-2 11zM4 18h.1M8 5h.1M19 8h.1M17 19h.1',
  coordinates: 'M12 2v4M12 18v4M2 12h4M18 12h4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  goto: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  budget: 'M3 4h18v16H3zM7 8h3v3H7zM14 8h3v3h-3zM7 13h3v3H7zM14 13h3v3h-3z',
  overlaps: 'M4 4h10v10H4zM10 10h10v10H10z',
  sown: 'M4 20h16M7 20v-6M12 20V9M17 20v-9',
  'buffer-hint': 'M8 8h8v8H8zM4 4h16v16H4z',
  'note-add': 'M5 4h14v12l-4 4H5zM15 20v-4h4M12 8v6M9 11h6', notes: 'M5 4h14v12l-4 4H5zM15 20v-4h4M8 9h8M8 13h5',
  print: 'M7 9V3h10v6M5 9h14a2 2 0 0 1 2 2v6h-4M7 17H3v-6a2 2 0 0 1 2-2M7 14h10v7H7z',
  toggle: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  field: 'M4 6h16M4 12h16M4 18h16',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  open: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M9 13l2 2 4-4',
  position: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M21 12l-3-3M21 12l-3 3',
  anchor: 'M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 7v14M5 13a7 7 0 0 0 14 0M8 11h8',
  fill: 'M3 4h18v16H3zM7 8h4v4H7zM13 8h4v4h-4zM7 14h4v3H7zM13 14h4v3h-4z',
  design: 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16M15 4v16',
  labels: 'M4 7V4h16v3M12 4v16M9 20h6',
  fit: 'M3 16h3l2-5h7l3 5h3M7 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  machine: 'M3 16h3l2-5h7l3 5h3M7 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  stake: 'M12 2v20M8 6l4-4 4 4M6 22h12',
  flight: 'M12 9v6M5 6l3 3M19 6l-3 3M5 18l3-3M19 18l-3-3M4 4h3v3H4zM17 4h3v3h-3zM4 17h3v3H4zM17 17h3v3h-3z',
  final: 'M5 12l5 5L20 7', 
  '+new': 'M12 5v14M5 12h14',
};
const ALIAS = { 'reopen': 'unlock' };

/** The picture for a menu choice as SVG markup, or '' when it has none. */
export function iconFor(o) {
  const key = o.icon || ALIAS[o.key] || (String(o.key || '').startsWith('use:') ? 'style' : o.key);
  const d = P[key];
  return d ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>` : '';
}
