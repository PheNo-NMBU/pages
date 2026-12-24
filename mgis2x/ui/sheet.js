// Sheets (dialogs). Every sheet closes four ways: its X, a click outside, Escape, and a pull down on touch.

import { tx } from '../i18n.js';
import { $, h } from './dom.js';

const stack = [];

/**
 * @param {{title: string, body: Node|Node[], foot?: Node[], onClose?: () => void}} o
 * @returns {{close: () => void, el: HTMLElement, body: HTMLElement}}
 */
export function openSheet({ title, body, foot, onClose }) {
  const opener = document.activeElement;
  const bodyEl = h('div', { class: 'sheet-body' }, body);
  const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' },
    h('div', { class: 'sheet-top' }, h('span', { class: 'handle' }), h('h2', {}, title),
      h('button', { class: 'btn icon', 'aria-label': tx('Close'), onclick: () => api.close() }, '✕')),
    bodyEl, foot ? h('div', { class: 'sheet-foot' }, foot) : null);
  const backdrop = h('div', { class: 'backdrop', onclick: (e) => { if (e.target === backdrop) api.close(); } }, panel);
  const api = {
    el: panel, body: bodyEl, scroller: bodyEl,
    close() {
      const i = stack.indexOf(api);
      if (i < 0) return;
      stack.splice(i, 1);
      backdrop.remove();
      onClose?.();
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    },
  };
  $('#sheets').append(backdrop);
  stack.push(api);
  panel.focus({ preventScroll: true });
  return api;
}

export const topSheet = () => stack.at(-1) || null;

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length) { e.preventDefault(); topSheet().close(); }
});

/**
 * A chooser: a list of options in a sheet (used in place of drop-downs).
 * @param {{title: string, options: {key: string, label: string, sub?: string}[], value: string, onPick: (key: string) => void}} o
 */
export function chooseFrom({ title, options, value, onPick }) {
  const sheet = openSheet({
    title,
    body: h('div', { role: 'radiogroup', 'aria-label': title }, options.map((o) =>
      h('button', { class: 'choice', role: 'radio', 'aria-checked': String(o.key === value), 'data-key': o.key,
        onclick: () => { sheet.close(); onPick(o.key); } },
      h('span', {}, h('div', {}, o.label), o.sub ? h('div', { class: 'sub' }, o.sub) : null)))),
  });
  return sheet;
}
