// The language of the page: English or Norwegian (bokmål). The English text in the code is the key.
//
//   tx('Save')                        a text
//   tx`Moved ${n} line${s} to ${g}`   a text with values; its key is 'Moved {0} line{1} to {2}'
//   logged`Removed ${name}`           a line that is stored (the history, a trial's versions): always written in
//                                     English, so files are the same whatever the language; shownText() translates it
//
// The Norwegian texts are in lang/nb.js of each app. In a translation {0} is a value, and
// {0|1:plot|*:plots} picks words by a value ('*' is every other value; {1+2|...} joins two values first).
// What is written into files for MiniGIS and the machines (Alley, Way, column names) is never translated.

const KEY = 'mgis2x.lang', CHOSEN = 'mgis2x.langChosen';
export const LANGUAGES = [{ key: 'nb', label: 'Norsk', short: 'NO' }, { key: 'en', label: 'English', short: 'EN' }];
const known = (v) => LANGUAGES.some((l) => l.key === v);

/** The saved language. A new browser starts in Norwegian; one that used the app before there was a choice stays in English. */
function startLanguage() {
  if (known(globalThis.APP_LANG)) return globalThis.APP_LANG;      // set by tests
  if (typeof document === 'undefined') return 'en';                // workers: the page translates what they say
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (known(saved)) return saved;
    const usedBefore = Object.keys(localStorage).some((k) => k.startsWith('mgis2x.') || k.startsWith('planner-'));
    const lang = usedBefore ? 'en' : 'nb';
    localStorage.setItem(KEY, JSON.stringify(lang));
    return lang;
  } catch { return 'nb'; }
}
export const lang = startLanguage();
/** The language a single button changes to. */
export const otherLanguage = LANGUAGES.find((l) => l.key !== lang);

/** The language the user picked here or brought along, or '' while it is only the one the app started in. */
export function chosenLanguage() {
  try { return localStorage.getItem(CHOSEN) ? JSON.parse(localStorage.getItem(KEY) || 'null') || '' : ''; } catch { return ''; }
}
/** Keep a language as the user's choice. It counts from the next time the page opens. */
export function chooseLanguage(v) {
  if (!known(v)) return false;
  try { localStorage.setItem(KEY, JSON.stringify(v)); localStorage.setItem(CHOSEN, 'true'); return true; } catch { return false; }
}

/** The locale for dates and numbers; in English it is what the code asked for before (`english`). */
export const locale = (english) => (lang === 'nb' ? 'nb-NO' : english);

const texts = new Map(), lines = new Map();
let patterns = null;
/** Take in translations. `stored`: lines that are kept in English and translated when shown. A word can be both a button and such a line ('Undo'). */
export function addTexts(dict, stored = {}) {
  for (const [k, v] of Object.entries(dict)) texts.set(k, v);
  for (const [k, v] of Object.entries(stored)) { if (!texts.has(k)) texts.set(k, v); lines.set(k, v); }
  patterns = null;
}

/** The Norwegian of a text as it stands in the lists, or undefined. For the tests. */
export const translationOf = (key) => texts.get(key);

const put = (text, values) => text.replace(/\{(\d+(?:\+\d+)*)(?:\|([^{}]*))?\}/g, (_, which, choices) => {
  const value = which.split('+').map((i) => String(values[i] ?? '')).join('');
  if (choices === undefined) return value;
  let other = value;
  for (const c of choices.split('|')) {
    const at = c.indexOf(':'), when = c.slice(0, at), then = c.slice(at + 1);
    if (when === value) return then;
    if (when === '*') other = then;
  }
  return other;
});
const keyOf = (strings) => strings.reduce((a, s, i) => `${a}{${i - 1}}${s}`);
const english = (strings, values) => strings.reduce((a, s, i) => a + String(values[i - 1] ?? '') + s);

function say(first, values) {
  if (typeof first === 'string') return (lang === 'en' ? null : texts.get(first)) ?? first;
  const text = lang === 'en' ? undefined : texts.get(keyOf(first));
  // a value that is a counted thing brings its own Norwegian
  return text === undefined ? english(first, values.map((v) => (v?.shown !== undefined ? v.shown : v))) : put(text, values.map((v) => (v?.shown !== undefined ? v.shown : v)));
}
/** The text in the language of the page. */
export const tx = (first, ...values) => say(first, values);
/** The text in English, for a line that is stored. */
export const logged = (first, ...values) => (typeof first === 'string' ? first : english(first, values));

/** A number and what it counts, by its English word: '1 plot', '3 plots'. */
export const counted = (n, one) => tx`${n} ${one}${n === 1 ? '' : 's'}`;

/** A few words used both on screen and in stored lines: English as text, `shown` in the language of the page. */
export function phrase(first, ...values) {
  const en = logged(first, ...values);
  if (lang === 'en') return en;
  return { shown: say(first, values), toString: () => en };
}

/** A stored English line in the language of the page. What it does not know stays as it is. */
export function shownText(line) {
  const s = String(line ?? '');
  if (lang === 'en' || !s) return s;
  if (lines.has(s)) return lines.get(s);
  if (!patterns) {
    patterns = [...lines].filter(([k]) => /\{\d+\}/.test(k)).map(([k, v]) => ({ text: v, fixed: k.replace(/\{\d+\}/g, '').length,
      // '{0} plots' is a number and what it counts; a value never ends inside a name in quotes
      re: new RegExp(`^${k.replace(/^\{0\} (?=[A-Za-z ]+$)/, '\u0000').split(/\{\d+\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('((?:"[^"]*"|[^"])*?)').replace('\u0000', '([\\d ]+) ')}$`) }))
      .sort((a, b) => b.fixed - a.fixed);
  }
  const parts = s.split(/; (?=(?:[^"]*"[^"]*")*[^"]*$)/);       // several changes at once; a name may hold '; ' too
  if (parts.length > 1) { const shown = parts.map(shownText); if (shown.every((x, i) => x !== parts[i])) return shown.join('; '); }
  if (!/^"[^"]*"( and |, |$)/.test(s)) {
    for (const p of patterns) { const m = p.re.exec(s); if (m) return put(p.text, m.slice(1).map((v) => (v.length < s.length ? shownText(v) : v))); }
    return s;
  }
  return s.replaceAll('" and "', '" og "').replace(/ and (\d+) more$/, ' og $1 til').replace(/"([^"]*)"/g, '«$1»');      // names in quotes: only the words between them
}

/** Translate the fixed text of the page itself: its words, tips, labels and placeholders. Call it before anything is drawn. */
export function translatePage(root = document) {
  document.documentElement.lang = lang;
  if (lang !== 'en') {
    const walk = document.createTreeWalker(root.body || root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (/^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.parentNode.nodeName)) continue;
      if (texts.has(n.data)) { n.data = texts.get(n.data); continue; }      // a piece of a sentence, with its spaces
      const words = n.data.trim();
      if (words && texts.has(words)) n.data = n.data.replace(words, () => texts.get(words));
    }
    for (const a of ['title', 'aria-label', 'placeholder']) for (const el of root.querySelectorAll(`[${a}]`)) el.setAttribute(a, tx(el.getAttribute(a)));
    if (root === document) document.title = tx(document.title);
  }
  document.documentElement.classList.remove('untranslated');
}
