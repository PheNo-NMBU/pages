// A small menu right by a row of the list, for a right click or a long press.
// The same choices as the full menu behind ⋯, in short lines; what a choice does shows as a tip on hover.
// Resolves with the chosen key, or null when closed.

import { h } from '../../mgis2x/ui/dom.js';
import { iconFor } from './menuicons.js';

let openOne = null;

/** @param o {{title: string, options: {key?: string, label?: string, sub?: string, head?: string, danger?: boolean}[], value?: string, at: {x: number, y: number, row?: DOMRect}}} */
export function popMenu(o) {
  openOne?.(null);
  return new Promise((resolve) => {
    let done = false;
    const back = document.activeElement;
    const finish = (v) => {
      if (done) return; done = true; openOne = null;
      menu.remove();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', close);
      if (back && document.contains(back)) back.focus?.({ preventScroll: true });
      resolve(v);
    };
    const close = () => finish(null);
    const menu = h('div', { class: 'ctxmenu', id: 'ctx-menu', role: 'menu', 'aria-label': o.title },
      h('div', { class: 'ctxtitle', title: o.title }, o.title),
      o.options.map((x) => (x.head ? h('div', { class: 'ctxhead', role: 'presentation' }, x.head)
        : h('button', { class: `ctxitem${x.danger ? ' danger' : ''}`, type: 'button', role: 'menuitem', 'data-key': x.key, title: x.sub || '',
          'aria-checked': o.value && x.key === o.value ? 'true' : null, onclick: () => finish(x.key) }, h('span', { class: 'cicon', html: iconFor(x) }), h('span', {}, x.label)))));
    document.body.append(menu);
    const items = () => [...menu.querySelectorAll('.ctxitem')];
    const mw = menu.offsetWidth, mh = menu.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    const r = o.at.row;
    // under the row where it was pressed, or above it when there is no room; never over the screen's edge
    let top = r ? r.bottom + 2 : o.at.y + 2;
    if (top + mh > vh - 8) top = r && r.top - mh - 2 >= 8 ? r.top - mh - 2 : Math.max(8, vh - mh - 8);
    menu.style.top = `${top}px`;
    menu.style.left = `${Math.max(8, Math.min(vw - mw - 8, o.at.x - 12))}px`;
    const outside = (e) => { if (!menu.contains(e.target)) finish(null); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const list = items(), i = list.indexOf(document.activeElement);
      list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    };
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', close);
    openOne = finish;
    items()[0]?.focus({ preventScroll: true });
  });
}
