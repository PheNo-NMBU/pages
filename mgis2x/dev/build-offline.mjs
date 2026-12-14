// Build mgis2x-offline.html: the whole app in one file that runs from disk (file://),
// where browsers refuse to load separate script modules. Run: node dev/build-offline.mjs
// With --check it only reports whether the saved file is up to date.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const order = [], seen = new Set();
const IMPORT = /import\s*\{([^}]*)\}\s*from\s*'([^']+)';?/g;

function visit(path) {
  if (seen.has(path)) return;
  seen.add(path);
  const src = read(path);
  for (const m of src.matchAll(IMPORT)) visit(posix.normalize(posix.join(posix.dirname(path), m[2])));
  order.push(path);
}
visit('ui/app.js');

const exported = {};  // module -> names it exports, filled in dependency order

function wrap(path) {
  let src = read(path);
  src = src.replace(IMPORT, (_, names, from) => {
    const dep = posix.normalize(posix.join(posix.dirname(path), from));
    for (const n of names.split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
      if (!exported[dep].includes(n)) throw new Error(`${path}: ${dep} does not export ${n} in a form the bundler reads (one name per export line)`);
    }
    return `const {${names.replace(/\s+as\s+/g, ': ')}} = __m[${JSON.stringify(dep)}];`;
  });
  const names = [];
  src = src.replace(/^export\s+(async\s+function\*?|function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kind, name) => { names.push(name); return `${kind} ${name}`; });
  exported[path] = names;
  if (/^\s*(import|export)\s/m.test(src)) throw new Error(`${path}: an import or export form the bundler does not handle`);
  return `__m[${JSON.stringify(path)}] = (() => {\n${src}\nreturn { ${names.join(', ')} };\n})();`;
}

const script = `const __m = {};\n${order.map(wrap).join('\n')}`.replace(/<\/script/gi, '<\\/script');
const icon = `data:image/svg+xml;base64,${Buffer.from(read('icon.svg')).toString('base64')}`;
let html = read('index.html')
  .replace(/<link rel="manifest"[^>]*>\n/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\n/, '')
  .replace('<link rel="icon" href="icon.svg" type="image/svg+xml">', `<link rel="icon" href="${icon}">`)
  .replace('<img src="icon.svg"', `<img src="${icon}"`)
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${read('styles.css')}</style>`)
  .replace('<script type="module" src="ui/app.js"></script>', () => `<script>\n${script}\n</script>`);
if (/(src|href)="(?!data:|#)[^"]+"/.test(html.replace(/<script>[\s\S]*<\/script>/, ''))) throw new Error('the offline page still points at another file');

const out = join(root, 'mgis2x-offline.html');
if (process.argv.includes('--check')) {
  if (!existsSync(out) || readFileSync(out, 'utf8') !== html) { console.error('mgis2x-offline.html is out of date: run node dev/build-offline.mjs'); process.exit(1); }
  console.log('offline copy is up to date');
} else {
  writeFileSync(out, html);
  console.log(`wrote mgis2x-offline.html (${(html.length / 1000).toFixed(0)} kB, ${order.length} modules)`);
}
