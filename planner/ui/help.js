// Help inside the app: the guide's sections in a sheet with a search box, and a short tour of the screen.
// The text is that of guide.html (guide.nb.html in Norwegian), read when help is first opened, so there is one guide to keep up to date.

import { tx } from '../../mgis2x/i18n.js';
import { $, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { GUIDE_FILE, matchTopics, TOUR_STEPS } from '../helptopics.js';

/**
 * @param app {{toast, addSample: (o?: {ask?: boolean}) => Promise, sampleTrialId: () => string|null, whatsNew: () => void, closeLayerSheet: () => void}}
 */
export function setupHelp(app) {
  let topics = null, tourOpen = null;

  /** The sections of the guide: what stands between one numbered heading and the next. */
  async function load() {
    if (topics) return topics;
    const doc = new DOMParser().parseFromString(await (await fetch(GUIDE_FILE)).text(), 'text/html');
    const out = [];
    for (const head of doc.querySelectorAll('h2[id]')) {
      const nodes = [];
      for (let n = head.nextElementSibling; n && n.tagName !== 'H2' && n.tagName !== 'FOOTER'; n = n.nextElementSibling) nodes.push(n);
      out.push({ id: head.id, title: head.textContent.replace(/^\d+\.\s*/, ''), text: nodes.map((n) => n.textContent).join(' '), nodes });
    }
    if (!out.length) throw new Error(tx('the guide has no sections'));
    topics = out;
    return out;
  }

  /** Open help, at the list of topics or straight at one of them (its id in guide.html). */
  async function open(topicId = '') {
    endTour();
    const body = h('div', { class: 'help', id: 'help' }, h('p', { class: 'muted' }, tx('Reading the guide…')));
    const sheet = openSheet({ title: tx('Help'), body });
    let list;
    try { list = await load(); } catch {
      body.replaceChildren(h('p', {}, tx('The guide could not be read here. '), h('a', { href: GUIDE_FILE, target: '_blank', rel: 'noopener' }, tx('Open the guide in its own tab'))));
      return sheet;
    }
    const showList = (query = '') => {
      const search = h('input', { class: 'textfield', type: 'search', id: 'help-search', placeholder: tx('Search the guide'), 'aria-label': tx('Search the guide'), value: query, autocomplete: 'off' });
      const results = h('div', { id: 'help-topics' });
      const fill = () => {
        const found = matchTopics(list, search.value);
        results.replaceChildren(...(found.length ? found.map((t) => h('button', { class: 'choice', 'data-key': t.id, onclick: () => showTopic(t.id, search.value) }, h('span', {}, h('div', {}, t.title))))
          : [h('p', { class: 'muted', id: 'help-none' }, tx('Nothing in the guide has all these words. Try one word, such as "export" or "tractor".'))]));
      };
      search.addEventListener('input', fill);
      body.replaceChildren(
        h('div', { class: 'fs-tools' },
          h('button', { class: 'btn primary', id: 'help-tour', onclick: () => { sheet.close(); tour(); } }, tx('Take the tour')),
          h('button', { class: 'btn', id: 'help-news', onclick: () => { sheet.close(); app.whatsNew(); } }, tx('What is new…')),
          h('a', { class: 'btn', id: 'help-guide', href: GUIDE_FILE, target: '_blank', rel: 'noopener' }, tx('The whole guide'))),
        search, results,
        h('p', { class: 'muted' }, tx('In the list of layers, a right click or a long press on a row opens its menu. Escape closes a sheet.')));
      fill();
    };
    const showTopic = (id, query = '') => {
      const t = list.find((x) => x.id === id);
      if (!t) { showList(query); return; }
      const content = h('div', { class: 'help-text' }, t.nodes.map((n) => document.importNode(n, true)));
      for (const a of content.querySelectorAll('a[href^="#"]')) a.addEventListener('click', (e) => { e.preventDefault(); showTopic(a.getAttribute('href').slice(1), query); });
      for (const a of content.querySelectorAll('a:not([href^="#"])')) { a.target = '_blank'; a.rel = 'noopener'; }
      body.replaceChildren(
        h('div', { class: 'fs-tools' }, h('button', { class: 'btn', id: 'help-back', onclick: () => showList(query) }, tx('‹ All topics'))),
        h('h3', { id: 'help-title' }, t.title), content);
      sheet.body.scrollTop = 0;
    };
    if (topicId) showTopic(topicId); else showList();
    return sheet;
  }

  // ---- the tour ---------------------------------------------------------------------------------

  function endTour() { tourOpen?.close(); }

  const onScreen = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };

  /** Point at the parts of the screen, one after the other, with a few words on each. */
  async function tour() {
    endTour();
    app.closeLayerSheet?.();
    let i = 0, trialId = app.sampleTrialId();
    const ring = h('div', { class: 'tour-ring', 'aria-hidden': 'true' });
    const card = h('div', { class: 'tour-card', role: 'dialog', 'aria-label': tx('Tour'), id: 'tour', tabindex: '-1' });
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); };
    const place = () => draw(false);
    function close() {
      ring.remove(); card.remove();
      document.removeEventListener('keydown', onKey, true);
      removeEventListener('resize', place);
      tourOpen = null;
    }
    tourOpen = { close };
    const targetOf = (step) => {
      for (const sel of step.targets) {
        if (sel.includes('{trial}') && !trialId) continue;
        const el = document.querySelector(sel.replace('{trial}', trialId || ''));
        if (el && el.getClientRects().length) { if (!onScreen(el)) el.scrollIntoView({ block: 'center' }); if (onScreen(el)) return el; }
      }
      return null;
    };
    let going = false;
    async function go(by) {
      if (going) return;              // a second tap while the sample is being added does not skip a step
      going = true;
      try { await step(by); } finally { going = false; }
    }
    async function step(by) {
      if (i === 0 && by > 0 && !trialId) {          // the tour walks through the sample, put in the middle of the map as it is so it need not stop to ask
        try { await app.addSample({ ask: false }); } catch { /* the tour goes on without it */ }
        trialId = app.sampleTrialId();
        for (const t of document.querySelectorAll('#toasts .toast .iconbtn')) t.click();
      }
      if (i === 0 && by > 0 && trialId) {           // the trial is selected, so its bar of actions is there to point at
        app.select?.(trialId);
        await new Promise((r) => setTimeout(r, 250));
      }
      const next = i + by;
      if (next < 0) return;
      if (next >= TOUR_STEPS.length) { close(); return; }
      i = next;
      draw(true);
    }
    function draw(focus) {
      const step = TOUR_STEPS[i], el = targetOf(step), last = i === TOUR_STEPS.length - 1;
      card.replaceChildren(
        h('div', { class: 'tour-count' }, tx`${i + 1} of ${TOUR_STEPS.length}`),
        h('h3', { id: 'tour-title' }, step.title), h('p', { id: 'tour-text' }, step.text),
        step.guide ? h('p', {}, h('a', { href: `${GUIDE_FILE}#${step.guide}`, id: 'tour-more', onclick: (e) => { e.preventDefault(); close(); open(step.guide); } }, tx('More in the guide'))) : null,
        h('div', { class: 'tour-foot' },
          h('button', { class: 'btn', id: 'tour-skip', onclick: close }, last ? tx('Close') : tx('Skip')),
          i ? h('button', { class: 'btn', id: 'tour-back', onclick: () => go(-1) }, tx('Back')) : null,
          h('button', { class: 'btn primary', id: 'tour-next', onclick: () => go(1) }, last ? tx('Done') : tx('Next'))));
      card.dataset.step = step.key;
      const cw = Math.min(360, innerWidth - 24);
      card.style.width = `${cw}px`;
      if (!el) {
        ring.hidden = true;
        card.style.left = `${(innerWidth - cw) / 2}px`; card.style.top = `${Math.max(12, (innerHeight - card.offsetHeight) / 2)}px`;
      } else {
        const r = el.getBoundingClientRect(), big = r.width > innerWidth * 0.5 && r.height > innerHeight * 0.5, pad = big ? -8 : 6;
        ring.hidden = false;
        Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
        const ch = card.offsetHeight;
        let top = big ? r.top + 24 : r.bottom + 14;
        if (!big && top + ch > innerHeight - 12) top = r.top - ch - 14;
        top = Math.min(Math.max(12, top), Math.max(12, innerHeight - ch - 12));
        const left = Math.min(Math.max(12, big ? r.left + 24 : r.left + r.width / 2 - cw / 2), innerWidth - cw - 12);
        card.style.left = `${left}px`; card.style.top = `${top}px`;
      }
      if (focus) card.querySelector('#tour-next').focus({ preventScroll: true });
    }
    document.body.append(ring, card);
    document.addEventListener('keydown', onKey, true);
    addEventListener('resize', place);
    draw(true);
  }

  return { open, tour, endTour, topics: load };
}
