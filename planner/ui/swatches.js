// A small colour picker: circles of colour in a popup right above (or below) the button that opened it.
// Resolves with the colour picked, '-' for "no colour of its own", or null when closed without a pick.

import { tx } from '../../mgis2x/i18n.js';
import { h } from '../../mgis2x/ui/dom.js';

let openOne = null;

/**
 * @param o {{anchor?: Element, title: string, colours: string[], value?: string, none?: string, custom?: boolean, used?: Set<string>}}
 *   none: the label of a first circle that takes the own colour away; custom: also any colour from the system picker
 */
export function pickColour(o) {
  openOne?.(null);
  return new Promise((resolve) => {
    const cur = String(o.value || '').toLowerCase();
    let done = false;
    const finish = (v) => {
      if (done) return; done = true; openOne = null;
      pop.remove();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', place);
      resolve(v);
      if (o.anchor && document.contains(o.anchor)) o.anchor.focus?.({ preventScroll: true });
    };
    const dot = (c, label) => h('button', { class: `swdot${c.toLowerCase() === cur ? ' on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(c.toLowerCase() === cur), 'aria-label': label || c, title: label || c, 'data-colour': c,
      style: `background:${c}`, onclick: () => finish(c) }, o.used?.has(c) ? h('span', { class: 'swused', 'aria-hidden': 'true' }, '•') : null);
    const pop = h('div', { class: 'swpop', role: 'dialog', 'aria-label': o.title, id: 'colour-pop' },
      h('div', { class: 'swtitle' }, o.title),
      h('div', { class: 'swgrid', role: 'radiogroup', 'aria-label': o.title },
        o.none ? h('button', { class: `swdot none${!cur || cur === '-' ? ' on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(!cur || cur === '-'), 'aria-label': o.none, title: o.none, 'data-colour': '-', onclick: () => finish('-') }) : null,
        o.colours.map((c) => dot(c)),
        o.custom !== false ? h('label', { class: 'swdot custom', title: tx('Any colour') }, h('input', { type: 'color', 'aria-label': tx('Any colour'), value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#888888', onchange: (e) => finish(e.target.value) })) : null),
      o.none ? h('div', { class: 'swnote' }, tx`The crossed circle: ${o.none.toLowerCase()}.`) : null);
    document.body.append(pop);
    function place() {
      const pw = pop.offsetWidth, ph = pop.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
      const r = o.anchor && document.contains(o.anchor) && o.anchor.offsetParent ? o.anchor.getBoundingClientRect() : { left: vw / 2 - pw / 2, right: vw / 2 + pw / 2, top: vh - 20, bottom: vh - 20, width: pw };
      let top = r.top - ph - 8;
      if (top < 8) top = Math.min(vh - ph - 8, r.bottom + 8);
      const left = Math.max(8, Math.min(vw - pw - 8, r.left + (r.width || 0) / 2 - pw / 2));
      pop.style.top = `${Math.max(8, top)}px`; pop.style.left = `${left}px`;
    }
    const outside = (e) => { if (!pop.contains(e.target) && e.target !== o.anchor) finish(null); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); } };
    place();
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    openOne = finish;
    pop.querySelector('.swdot.on, .swdot')?.focus({ preventScroll: true });
  });
}

// the button last pressed: a picker opened from a menu goes by the button that opened the menu
let pressed = null;
document.addEventListener('pointerdown', (e) => { const b = e.target.closest?.('button, [role="button"]'); if (b && !b.closest('.swpop') && !b.closest('.sheet .choice')) pressed = b; }, true);
export const lastPressed = () => (pressed && document.contains(pressed) && pressed.offsetParent ? pressed : null);
