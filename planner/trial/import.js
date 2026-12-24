// Plot data for a trial, from pasted cells or a text file. Pure: text in, data out.
//
// Two ways of matching data to plots, as in MiniGIS:
// - cells: a block copied from a spreadsheet. The block is the field seen from above, so its top
//   line is the last row of the trial. Each cell is the plot's label; an empty cell is "no plot here".
// - table: one line per plot, with a row and a column number. Every other column becomes an
//   attribute. Places the file does not mention have no plot. The file can also carry plot widths,
//   plot lengths, ways and paths; those then replace the typed sizes.
//
// Row 1 is the bottom row and column 1 the left column, as everywhere else in the trial code.

import { tx } from '../../mgis2x/i18n.js';
import { TrialError } from './design.js';

/** Factor from a file's length unit to metres. */
export const UNITS = { km: 1000, m: 1, dm: 0.1, cm: 0.01, mm: 0.001 };
const SEPARATORS = { tab: '\t', semicolon: ';', comma: ',', space: ' ' };
/** Names the plot table already uses; an imported column of that name gets "_1" added. */
const TAKEN = ['||', 'ROW', 'COL', 'DATE', 'TIME', 'ID', 'NAME', 'AREA', 'CROP', 'ACTUAL', 'TARGET', 'ACTIVE', 'NUMBER', 'BLOCK'];
const ROW_NAMES = ['row', 'rows', 'plot_row', 'plotrow', 'range', 'plotsdeepy'];
const COL_NAMES = ['column', 'col', 'columns', 'plot_col', 'plot_column', 'plotcol', 'plotswidex'];
const LABEL_NAMES = ['plot_id', 'plotid', 'plot', 'label', 'name', 'plot_name'];
const MAX_SIDE = 2000;

/**
 * How to read one kind of table. Column positions count from 0; a column is given by header text
 * (`*_name`, needs `has_header`) or by position (`*_index`), and a name wins. `separator` 'auto'
 * picks tab, semicolon or comma from the first line. `find` looks the row, column and label
 * columns up by their usual header names.
 */
const TABLE = { separator: ';', has_header: true, find: false, row_name: '', col_name: '', label_name: '', row_index: -1, col_index: -1,
  has_sizes: false, length_unit: 'm', parcel_width_name: '', parcel_length_name: '', way_width_name: '', base_width_name: '',
  parcel_width_index: -1, parcel_length_index: -1, way_width_index: -1, base_width_index: -1 };

/** The layouts offered, in order. `own` is filled in by the user (see ownLayout). */
export const LAYOUTS = [
  { key: 'auto', name: tx('Find out from the text'), help: tx('A table whose header names a row and a column, or else a block of cells.') },
  { key: 'cells', name: tx('Cells copied from a spreadsheet'), help: tx('The block is the field seen from above. Each cell is a plot label; an empty cell is no plot.'), cells: true },
  { key: 'table', name: tx('Table with a header'), help: tx('One line per plot. Columns named row and column (also range, plot_row, plot_col); plot_id, plot or label names the plot. Fits a plan saved as CSV and a FielDHub field book.'),
    table: { ...TABLE, separator: 'auto', find: true } },
  { key: 'schlingmann', name: 'Schlingmann', help: tx('Semicolons, a header line, column number first, row number second.'), table: { ...TABLE, col_index: 0, row_index: 1 } },
  { key: 'haldrup', name: 'Haldrup', help: tx('Semicolons, a header line, column number first, row number second.'), table: { ...TABLE, col_index: 0, row_index: 1 } },
  { key: 'piaf', name: 'piaf', help: tx('Semicolons, a header line; row in column 5, column in 6, then plot width, plot length and way in metres.'),
    table: { ...TABLE, row_index: 4, col_index: 5, has_sizes: true, parcel_width_index: 6, parcel_length_index: 7, way_width_index: 8 } },
  { key: 'wintersteiger', name: 'WINTERSTEIGER', help: tx('Commas; PlotsDeepY and PlotsWideX give row and column; PlotWidth, PlotLength and Alley in centimetres.'),
    table: { ...TABLE, separator: ',', row_name: 'PlotsDeepY', col_name: 'PlotsWideX', has_sizes: true, length_unit: 'cm', parcel_width_name: 'PlotWidth', parcel_length_name: 'PlotLength', way_width_name: tx('Alley') } },
  { key: 'own', name: tx('My own layout'), help: tx('Say which columns hold what.') },
];

/** What the "own layout" form starts with (all text, as typed). A column is a header name or a position from 1. */
export const OWN_DEFAULT = Object.freeze({ separator: 'semicolon', header: true, row: '', col: '', label: '', unit: 'm', width: '', length: '', way: '', base: '' });

/** The table layout an "own layout" form stands for. Throws TrialError naming what is missing. */
export function ownLayout(own = {}) {
  const o = { ...OWN_DEFAULT, ...own }, t = { ...TABLE, separator: SEPARATORS[o.separator] || 'auto', has_header: !!o.header, length_unit: UNITS[o.unit] ? o.unit : 'm' };
  const put = (value, key, what, required) => {
    const v = String(value ?? '').trim();
    if (!v) { if (required) throw new TrialError(tx`Say which column holds the ${what}: its header name, or its position counted from 1.`); return; }
    if (/^\d+$/.test(v) && Number(v) >= 1) t[`${key}_index`] = Number(v) - 1; else t[`${key}_name`] = v;
  };
  put(o.row, 'row', tx('row number'), true); put(o.col, 'col', tx('column number'), true);
  put(o.width, 'parcel_width', tx('plot width')); put(o.length, 'parcel_length', tx('plot length')); put(o.way, 'way_width', 'way'); put(o.base, 'base_width', 'path');
  t.has_sizes = !!(String(o.width + o.length + o.way + o.base).trim());
  const label = String(o.label ?? '').trim();
  if (/^\d+$/.test(label) && Number(label) >= 1) t.label_index = Number(label) - 1; else t.label_name = label;
  return t;
}

const plotId = (row, col) => `r${row}c${col}`;
const linesOf = (text) => String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');

/** Split one line of a delimited file; a field in double quotes may hold the separator, and "" is a quote. */
export function splitLine(line, sep) {
  if (!line.includes('"')) return line.split(sep).map((c) => c.trim());
  const out = [];
  let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) { if (ch === '"') { if (line[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cell.trim()); cell = ''; }
    else cell += ch;
  }
  out.push(cell.trim());
  return out;
}

function finish(d) {
  const ids = Object.keys(d.plots), count = ids.filter((id) => !d.plots[id].removed).length;
  if (d.rows > MAX_SIDE || d.cols > MAX_SIDE) throw new TrialError(tx`The data has ${d.rows} rows and ${d.cols} columns; that is more than a trial can hold.`);
  for (let r = 1; r <= d.rows; r++) for (let c = 1; c <= d.cols; c++) if (!d.plots[plotId(r, c)]) d.plots[plotId(r, c)] = { removed: true };
  return { ...d, count, empty: d.rows * d.cols - count };
}

/**
 * A block of cells; every cell is one plot's label.
 * @returns {{rows, cols, columns: string[], plots: object, sizes: null, count: number, empty: number}}
 */
export function readCells(text) {
  const lines = linesOf(text);
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  while (lines.length && lines[0] === '') lines.shift();      // a first line of empty cells is a row without plots
  if (!lines.length) throw new TrialError(tx('There are no cells to read.'));
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(';')) ? ';' : '\t';
  const grid = lines.reverse().map((l) => splitLine(l, sep));     // bottom row first
  const d = { rows: grid.length, cols: Math.max(...grid.map((g) => g.length)), columns: [], plots: {}, sizes: null };
  grid.forEach((cells, r) => cells.forEach((cell, c) => { if (cell) d.plots[plotId(r + 1, c + 1)] = { label: cell, attrs: {} }; }));
  if (!Object.keys(d.plots).length) throw new TrialError(tx('Every cell is empty.'));
  return finish(d);
}

const autoSeparator = (line) => ['\t', ';', ','].map((s) => [s, line.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
const SIZE_KEYS = [['parcel_widths', 'parcel_width', tx('plot width'), true], ['parcel_lengths', 'parcel_length', tx('plot length'), false], ['way_widths', 'way_width', 'way', false], ['base_widths', 'base_width', 'path', true]];

/**
 * A delimited table with a row and a column number on every line.
 * @param {object} layout a table layout (LAYOUTS[].table or ownLayout())
 * @returns as readCells; `sizes` is null or {parcel_widths, base_widths, parcel_lengths, way_widths} in metres
 *          (widths and paths per column, lengths and ways per row; a list the file does not give is null)
 */
export function readTable(text, layout) {
  const L = { ...TABLE, ...layout }, raw = linesOf(text).filter((l) => l.trim());
  if (!raw.length) throw new TrialError(tx('There are no lines to read.'));
  const sep = L.separator === 'auto' ? autoSeparator(raw[0]) : L.separator;
  const table = raw.map((l) => splitLine(l, sep));
  let header = null, firstLine = 1;
  if (L.has_header) {
    const width = Math.max(...table.map((t) => t.length)), head = table.shift();
    header = Array.from({ length: width }, (_, i) => head[i] || tx`Column ${i + 1}`);
    firstLine = 2;
  }
  if (!table.length) throw new TrialError(tx('The text holds no data lines.'));
  const lower = header ? header.map((s) => s.toLowerCase()) : null;
  const column = (name, index, what, required, usual) => {
    if (name) {
      if (!header) throw new TrialError(tx`The ${what} column is given by name ("${name}") but there is no header line.`);
      const i = lower.indexOf(name.toLowerCase());
      if (i < 0 && required) throw new TrialError(tx`There is no column "${name}" (${what}). The header has: ${header.join(', ')}.`);
      return i;
    }
    if (index >= 0) return index;
    if (L.find && lower) { const i = lower.findIndex((s) => usual.includes(s)); if (i >= 0) return i; }
    if (required) throw new TrialError(L.find ? tx`No ${what} column was found. Name it ${usual.slice(0, 2).join(tx(' or '))} in the header line.` : tx`The layout names no ${what} column.`);
    return -1;
  };
  const ri = column(L.row_name, L.row_index, 'row', true, ROW_NAMES), ci = column(L.col_name, L.col_index, 'column', true, COL_NAMES);
  if (ri === ci) throw new TrialError(tx('Row and column cannot be the same column of the file.'));
  let li = column(L.label_name, L.label_index ?? -1, 'label', false, LABEL_NAMES);
  if (li < 0 && lower) li = lower.indexOf('name');
  const sizeAt = {};
  if (L.has_sizes) for (const [key, k, what] of SIZE_KEYS) sizeAt[key] = column(L[`${k}_name`], L[`${k}_index`], what, false, []);
  const factor = UNITS[L.length_unit] || 1;

  const names = (header || table[0].map((_, i) => `Column_${i + 1}`)).map((n) => { let s = n; while (TAKEN.includes(s.toUpperCase())) s += '_1'; return s; });
  const d = { rows: 0, cols: 0, columns: [], plots: {}, sizes: null }, seen = {}, lineOf = {};
  table.forEach((cells, n) => {
    const line = n + firstLine;
    if (cells.length <= Math.max(ri, ci)) throw new TrialError(tx`Line ${line} has too few columns.`);
    if (!/^\d+$/.test(cells[ri]) || !/^\d+$/.test(cells[ci])) throw new TrialError(tx`Line ${line}: row "${cells[ri]}" and column "${cells[ci]}" must be whole numbers.`);
    const row = Number(cells[ri]), col = Number(cells[ci]);
    if (row < 1 || col < 1) throw new TrialError(tx`Line ${line}: row and column count from 1.`);
    const id = plotId(row, col);
    if (lineOf[id]) throw new TrialError(tx`Lines ${lineOf[id]} and ${line} both give row ${row}, column ${col}.`);
    lineOf[id] = line;
    d.rows = Math.max(d.rows, row); d.cols = Math.max(d.cols, col);
    const attrs = {};
    cells.forEach((cell, i) => {
      if (i === ri || i === ci || i === li) return;
      const name = names[i] ?? `Column_${i + 1}`;
      if (!d.columns.includes(name)) d.columns.push(name);
      attrs[name] = cell === '' ? null : cell;
    });
    d.plots[id] = { ...(li >= 0 && cells[li] ? { label: cells[li] } : {}), attrs };
    for (const [key, , what, byCol] of SIZE_KEYS) {
      const ix = sizeAt[key];
      if (ix === undefined || ix < 0) continue;
      if (ix >= cells.length) throw new TrialError(tx`Line ${line} has too few columns.`);
      const t = cells[ix].replace(',', '.');
      if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) throw new TrialError(tx`Line ${line}: "${cells[ix]}" is not a number (${what}).`);
      const value = Math.round(Number(t) * factor * 1e6) / 1e6, number = byCol ? col : row, store = (seen[key] ||= {});
      if (number in store && Math.abs(store[number] - value) > 1e-9) throw new TrialError(tx`${byCol ? tx('Column') : tx('Row')} ${number} has more than one value for the ${what} (line ${line}).`);
      store[number] = value;
    }
  });
  const list = (key, what, count, byCol) => {
    const s = seen[key];
    if (!s) return null;
    for (let i = 1; i <= count; i++) if (!(i in s)) throw new TrialError(tx`No ${what} for ${byCol ? 'column' : 'row'} ${i}.`);
    return Array.from({ length: count }, (_, i) => s[i + 1]);
  };
  const sizes = { parcel_widths: list('parcel_widths', tx('plot width'), d.cols, true), base_widths: list('base_widths', 'path', d.cols, true),
    parcel_lengths: list('parcel_lengths', tx('plot length'), d.rows, false), way_widths: list('way_widths', 'way', d.rows, false) };
  if (sizes.parcel_widths && !sizes.base_widths) sizes.base_widths = Array(d.cols).fill(0);
  if (Object.values(sizes).some(Boolean)) d.sizes = sizes;
  return finish(d);
}

/**
 * Read plot data in a named layout. 'auto' reads a table when the first line names a row and a
 * column, and a block of cells otherwise.
 * @param {string} key a LAYOUTS key
 * @param {object} own the "own layout" form, for key 'own'
 * @returns the data, plus `layout`: the key that was used
 */
export function readPlotData(text, key = 'auto', own = null) {
  if (!String(text ?? '').trim()) throw new TrialError(tx('Paste the plot data or choose a file first.'));
  if (key === 'auto') {
    const first = linesOf(text).find((l) => l.trim()) || '', head = splitLine(first, autoSeparator(first)).map((s) => s.toLowerCase());
    key = head.some((s) => ROW_NAMES.includes(s)) && head.some((s) => COL_NAMES.includes(s)) ? (head.includes('plotsdeepy') ? 'wintersteiger' : 'table') : 'cells';
  }
  const layout = LAYOUTS.find((l) => l.key === key);
  if (!layout) throw new TrialError(tx`There is no layout "${key}".`);
  const data = layout.cells ? readCells(text) : readTable(text, key === 'own' ? ownLayout(own || {}) : layout.table);
  return { ...data, layout: key };
}

/** 'Plot widths and lengths' - which sizes a file gave, for a message; '' when none. */
export function sizesText(sizes) {
  if (!sizes) return '';
  const parts = [sizes.parcel_widths && tx('plot widths'), sizes.parcel_lengths && tx('plot lengths'), sizes.way_widths && tx('ways'), sizes.base_widths?.some((v) => v) && tx('paths')].filter(Boolean);
  return parts.length > 1 ? tx`${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] || '';
}
