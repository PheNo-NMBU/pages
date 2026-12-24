// Every text of the planner and of the browser Manager has Norwegian, and the language never reaches a file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

globalThis.APP_LANG = 'nb';
const { counted, logged, phrase, shownText, translationOf, tx } = await import('../../mgis2x/i18n.js');
await import('../lang/index.js');
const { RELEASES } = await import('../releases.js');
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (name) => readFileSync(ROOT + name, 'utf8');

const SOURCES = ['mgis2x', 'mgis2x/ui', 'planner', 'planner/ui', 'planner/trial'].flatMap((dir) => readdirSync(ROOT + dir)
  .filter((n) => n.endsWith('.js') && !['i18n.js', 'sw.js', 'releases.js', 'testpage.js'].includes(n)).map((n) => `${dir}/${n}`));

/** The end of the string or template that starts at `i`; for a template also its key and the code of its values. */
function readText(s, i) {
  const quote = s[i], values = [];
  let key = '';
  for (let p = i + 1; p < s.length; p++) {
    if (s[p] === '\\') { key += JSON.parse(`"${s[p + 1] === '"' ? '\\"' : /[nt\\]/.test(s[p + 1]) ? `\\${s[p + 1]}` : s[p + 1]}"`); p++; continue; }
    if (s[p] === quote) return { key, values, end: p + 1 };
    if (quote === '`' && s[p] === '$' && s[p + 1] === '{') {
      const from = p + 2;
      let depth = 1;
      for (p = from; depth; p++) {
        if ('\'"`'.includes(s[p])) { p = readText(s, p).end - 1; continue; }
        if (s[p] === '{') depth++;
        if (s[p] === '}') depth--;
      }
      p--;
      key += `{${values.length}}`;
      values.push(s.slice(from, p));
      continue;
    }
    key += s[p];
  }
  throw new Error(`no end: ${s.slice(i, i + 60)}`);
}

const found = [];
for (const file of SOURCES) {
  const s = read(file);
  for (const m of s.matchAll(/(?<![\w.$`])(tx|logged|phrase)(\(\s*(?=['"])|(?=`))/g)) {
    const text = readText(s, m.index + m[0].length);
    // a text that is only the first part of a longer expression is not a key by itself
    if (text.key.trim()) found.push({ ...text, file, by: m[1], line: s.slice(0, m.index).split('\n').length });
  }
}
const where = (f) => `${f.file}:${f.line} ${JSON.stringify(f.key)}`;

// Pieces that history.js and the trial's versions put together into one stored line; the whole lines are in nb.js.
const PIECES = ['the group', 'the season', 'Unlocked', 'Fixed', 'Freed', ' to {0}', '{0} m along the rows', '{0} m across'];

test('every text in the code has Norwegian', () => {
  assert.ok(found.length > 2500, `the scan found ${found.length}`);
  const missing = found.filter((f) => translationOf(f.key) === undefined && !(f.by === 'logged' && PIECES.includes(f.key)));
  assert.deepEqual(missing.map(where), [], 'add these to planner/lang/nb.js or mgis2x/lang/nb.js');
});

test('a translation uses only values that are there, and has a word for every English word put into it', () => {
  const wrong = [];
  for (const f of found) {
    const nb = translationOf(f.key);
    if (nb === undefined) continue;
    for (const m of nb.matchAll(/\{(\d+(?:\+\d+)*)(?:\|([^{}]*))?\}/g)) {
      const ids = m[1].split('+').map(Number);
      if (ids.some((i) => i >= f.values.length)) { wrong.push(`${where(f)}: no value ${m[1]}`); continue; }
      const words = f.values[ids[0]].match(/\?\s*'([^']*)'\s*:\s*'([^']*)'\s*$/);      // ${n === 1 ? 'plot' : 'plots'}
      if (ids.length > 1 || !words) continue;
      const known = m[2]?.split('|').map((c) => c.slice(0, c.indexOf(':'))) || [];
      for (const w of [words[1], words[2]]) if (/[a-z]/i.test(w) && !known.includes('*') && !known.includes(w)) wrong.push(`${where(f)}: "${w}" has no Norwegian`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('the words of the two pages, the starter designs and the backgrounds have Norwegian', async () => {
  const missing = [];
  for (const page of ['planner/index.html', 'mgis2x/index.html']) {
    const html = read(page).replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, '');
    const words = [...html.replace(/^[\s\S]*<body/, '<body').matchAll(/>([^<]+)</g)].map((m) => m[1]);
    const said = [...html.matchAll(/ (?:title|aria-label|placeholder)="([^"]+)"/g)].map((m) => m[1]);
    for (const w of [...words, ...said]) {
      const t = w.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&hellip;', '…');
      if (/[a-z]{3}/i.test(t) && translationOf(t) === undefined && translationOf(t.trim()) === undefined) missing.push(`${page}: ${t.trim()}`);
    }
  }
  const { STARTER_DESIGNS } = await import('../trial/starter.js');
  for (const d of STARTER_DESIGNS) for (const t of [d.pattern.name, d.category, d.description]) if (t && translationOf(t) === undefined) missing.push(t);
  for (const b of JSON.parse(read('planner/config.json')).backgrounds) if (translationOf(b.name) === undefined) missing.push(b.name);
  const SAME = ['MGIS2X Manager', '.mgis2x', 'English', 'OpenStreetMap'];
  assert.deepEqual(missing.filter((t) => !SAME.some((s) => t.endsWith(s))), []);
});

test('every release note has Norwegian', () => {
  const missing = RELEASES.flatMap((r) => r.items.filter((i) => translationOf(i.text) === undefined).map((i) => `${r.version}: ${i.text}`));
  assert.deepEqual(missing, [], 'add these to planner/lang/nb-releases.js');
});

test('the two guides have the same sections, and buttons are named as they are on the page', () => {
  const en = read('planner/guide.html'), nb = read('planner/guide.nb.html');
  const ids = (s) => [...s.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids(nb), ids(en));
  const count = (s, tag) => s.split(`<${tag}`).length;
  for (const tag of ['p>', 'li', 'tr', 'h2', 'h3', 'figure', 'b class="ui"']) assert.ok(Math.abs(count(nb, tag) - count(en, tag)) <= (tag.startsWith('b ') ? 4 : 0), tag);
  const pictures = [...nb.matchAll(/src="(guide\/[^"]+)"/g)].map((m) => m[1]);
  for (const p of pictures) assert.ok(p.startsWith('guide/nb/') && readFileSync(`${ROOT}planner/${p}`).length > 1000, p);
  const inApp = new Set([...(read('planner/lang/nb.js') + read('mgis2x/lang/nb.js')).matchAll(/': '((?:[^'\\]|\\.)*)',$/gm)].map((m) => m[1].replaceAll("\\'", "'")));
  const OTHER = ['?', 'EN', '⋯', 'Språk / Language', 'Add a trial…', 'Show logo', 'Plasser i «Sesong 2027»', 'Bare grensene', 'klarest', 'Ta også vare på NDVI', 'Lagret: …', 'Notater…', 'Tillate endringer i …?'];
  assert.deepEqual([...new Set([...nb.matchAll(/<b class="ui">(.*?)<\/b>/g)].map((m) => m[1]))].filter((b) => !inApp.has(b) && !OTHER.includes(b)), []);
});

test('counted things, choices and quotes', () => {
  assert.equal(String(counted(1, 'plot')), '1 rute');
  assert.equal(String(counted(3, 'plot')), '3 ruter');
  assert.equal(tx`Copied ${2} field${'s'} to "${'Season 2027'}".`, 'Kopierte 2 felt til «Season 2027».');
  assert.equal(tx('no such text'), 'no such text');
});

test('the history is stored in English and shown in Norwegian', () => {
  assert.equal(logged`Renamed "${'A'}" to "${'B'}"`, 'Renamed "A" to "B"');
  const p = phrase`${3} ${'plot'}${'s'}`;
  assert.equal(`${p}`, '3 plots', 'as text it is English');
  for (const [en, nb] of [
    ['Renamed "A" to "B"', 'Ga «A» navnet «B»'],
    ['Renamed "From here to there" to "B"', 'Ga «From here to there» navnet «B»'],
    ['Moved 3 plots of "X" by 2 m east', 'Flyttet 3 ruter i «X» 2 m østover'],
    ['Undid: Moved plot 101 of "X" by 4.58 m', 'Angret: Flyttet rute 101 i «X» 4.58 m'],
    ['Made the season "S"; Added "A; B" to "S"', 'Laget sesongen «S»; La til «A; B» i «S»'],
    ['Gave "A", "B" and 3 more another category', 'Ga «A», «B» og 3 til en annen kategori'],
    ['Undo', 'Angret'],
    ['a note of my own about a plot', 'a note of my own about a plot'],
  ]) assert.equal(shownText(en), nb);
  assert.equal(tx('Undo'), 'Angre', 'the button says it another way than the history');
});

test('files are the same, byte for byte, in both languages', () => {
  const make = (lang) => execFileSync(process.execPath, [fileURLToPath(new URL('fixtures/every-file.mjs', import.meta.url)), lang], { encoding: 'utf8', maxBuffer: 1e8 });
  const en = make('en').trim().split('\n'), nb = make('nb').trim().split('\n');
  assert.ok(en.length > 25, `${en.length} files`);
  assert.deepEqual(nb, en);
});
