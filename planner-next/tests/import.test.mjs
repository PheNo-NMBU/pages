import test from 'node:test';
import assert from 'node:assert/strict';
import { LAYOUTS, ownLayout, readCells, readPlotData, readTable, sizesText, splitLine } from '../trial/import.js';
import { designProblems, makeRecord, normalizeDesign, trialFromRecord } from '../trial/record.js';
import { newTrialField, editTrial, undoTrial } from '../trials.js';
import { emptyWorkspace } from '../model.js';

const layout = (key) => LAYOUTS.find((l) => l.key === key).table;
const rec = makeRecord({ zone: 25832, position: [600000, 6600000], ground: false });
const pattern = (rows, cols) => ({ name: 'T', rows, cols, parcel_width: 1.5, parcel_length: 8, way_width: 2 });

test('cells: the top line is the last row; an empty cell is no plot', () => {
  const d = readCells('A\tB\tC\r\nD\t\tF\r\n\r\n');
  assert.deepEqual([d.rows, d.cols, d.count, d.empty], [2, 3, 5, 1]);
  assert.equal(d.plots.r1c1.label, 'D');
  assert.equal(d.plots.r2c3.label, 'C');
  assert.deepEqual(d.plots.r1c2, { removed: true });
  assert.equal(d.sizes, null);
  assert.throws(() => readCells(';;\n;'), /empty/);
  assert.throws(() => readCells(''), /no cells/);
});

test('cells: a ragged block and semicolons', () => {
  const d = readCells('1;2\n3;4;5');
  assert.deepEqual([d.rows, d.cols, d.count], [2, 3, 5]);
  assert.equal(d.plots.r1c3.label, '5');
  assert.equal(d.plots.r2c3.removed, true);
});

test('quoted fields may hold the separator', () => {
  assert.deepEqual(splitLine('a,"b, c","say ""hi""", d ', ','), ['a', 'b, c', 'say "hi"', 'd']);
});

test('table with a header: found columns, label, attributes, reserved names', () => {
  const d = readPlotData('plot_id,row,column,block,ID,Variety\n101,1,1,1,x,Odin\n102,1,2,1,y,\n201,2,1,2,z,Thor\n');
  assert.equal(d.layout, 'table');
  assert.deepEqual([d.rows, d.cols, d.count, d.empty], [2, 2, 3, 1]);
  assert.deepEqual(d.columns, ['block_1', 'ID_1', 'Variety']);
  assert.deepEqual(d.plots.r1c2, { label: '102', attrs: { block_1: '1', ID_1: 'y', Variety: null } });
  assert.equal(d.plots.r2c2.removed, true);
});

test('FielDHub field book: ROW and COLUMN, PLOT is the label', () => {
  const d = readPlotData('ID,LOCATION,PLOT,REP,ROW,COLUMN,ENTRY,TREATMENT\n1,FARGO,101,1,1,1,3,G-3\n2,FARGO,102,1,1,2,1,G-1\n');
  assert.equal(d.plots.r1c2.label, '102');
  assert.deepEqual(d.plots.r1c2.attrs, { ID_1: '2', LOCATION: 'FARGO', REP: '1', ENTRY: '1', TREATMENT: 'G-1' });
});

test('Schlingmann and Haldrup: column first, row second', () => {
  for (const key of ['schlingmann', 'haldrup']) {
    const d = readPlotData('Col;Row;Name;Seed\n1;1;P1;a\n2;1;P2;b\n1;2;P3;c\n2;2;P4;d\n', key);
    assert.deepEqual([d.rows, d.cols], [2, 2]);
    assert.equal(d.plots.r2c1.label, 'P3');
    assert.deepEqual(d.columns, ['Seed']);
  }
});

test('piaf: sizes per column and row, in metres', () => {
  const lines = ['a;b;c;d;row;col;w;l;way'];
  for (let r = 1; r <= 2; r++) for (let c = 1; c <= 3; c++) lines.push(`x;y;z;q;${r};${c};${c === 2 ? '3' : '1,5'};${r === 1 ? 8 : 6};${r === 1 ? 2 : 0}`);
  const d = readPlotData(lines.join('\n'), 'piaf');
  assert.deepEqual(d.sizes, { parcel_widths: [1.5, 3, 1.5], base_widths: [0, 0, 0], parcel_lengths: [8, 6], way_widths: [2, 0] });
  assert.equal(sizesText(d.sizes), 'plot widths, plot lengths and ways');
  const t = trialFromRecord({ pattern: pattern(2, 3), sizes: d.sizes }, rec, { data: d });
  assert.deepEqual(t.size.map((v) => Math.round(v * 100) / 100), [6, 16]);
  assert.equal(t.plots.find((f) => f.id === 'r2c2').attrs.AREA, 18);
});

test('WINTERSTEIGER: named columns, centimetres, found by auto', () => {
  const text = 'PlotsWideX,PlotsDeepY,PlotWidth,PlotLength,Alley,Entry\n1,1,150,800,200,A\n2,1,150,800,200,B\n';
  const d = readPlotData(text);
  assert.equal(d.layout, 'wintersteiger');
  assert.deepEqual(d.sizes, { parcel_widths: [1.5, 1.5], base_widths: [0, 0], parcel_lengths: [8], way_widths: [2] });
  assert.deepEqual(d.columns, ['PlotWidth', 'PlotLength', 'Alley', 'Entry']);
});

test('problems are said with their line', () => {
  assert.throws(() => readTable('row;column\n1;1\n1;1\n', layout('table')), /Lines 2 and 3 both give row 1, column 1/);
  assert.throws(() => readTable('row;column\n1;x\n', layout('table')), /Line 2: row "1" and column "x"/);
  assert.throws(() => readTable('row;column\n0;1\n', layout('table')), /count from 1/);
  assert.throws(() => readTable('a;b\n1;1\n', layout('table')), /No row column was found/);
  assert.throws(() => readTable('row;column\n', layout('table')), /no data lines/);
  assert.throws(() => readTable('a;b;c;d;row;col;w;l;way\nx;y;z;q;1;1;2;8;2\nx;y;z;q;2;1;3;8;2\n', layout('piaf')), /Column 1 has more than one value for the plot width \(line 3\)/);
  assert.throws(() => readTable('a;b;c;d;row;col;w;l;way\nx;y;z;q;1;1;2;8;2\nx;y;z;q;1;3;2;8;2\n', layout('piaf')), /No plot width for column 2/);
  assert.throws(() => readPlotData('  '), /Paste the plot data/);
});

test('own layout: columns by name or by position from 1', () => {
  assert.throws(() => ownLayout({ row: '', col: '2' }), /row number/);
  const d = readPlotData('3 1 Odin 150\n3 2 Thor 150\n', 'own', { separator: 'space', header: false, row: '1', col: '2', label: '3', width: '4', unit: 'cm' });
  assert.deepEqual([d.rows, d.cols, d.count, d.empty], [3, 2, 2, 4]);
  assert.equal(d.plots.r3c2.label, 'Thor');
  assert.deepEqual(d.sizes.parcel_widths, [1.5, 1.5]);
  const e = readPlotData('Rad;Kolonne;Sort\n1;1;Odin\n', 'own', { row: 'rad', col: 'Kolonne', label: 'Sort' });
  assert.equal(e.plots.r1c1.label, 'Odin');
});

test('a trial with plot data: labels, places without a plot, sizes kept through undo', () => {
  const d = readCells('A\tB\n\tD\nE\tF');
  const design = normalizeDesign({ pattern: pattern(3, 2) });
  const t = trialFromRecord(design, rec, { data: d });
  assert.equal(t.plots.find((f) => f.id === 'r1c1').label, 'E');
  assert.equal(t.plots.find((f) => f.id === 'r2c1').removed, true);
  const { field, shapes } = newTrialField('Oats', { design, record: rec, data: d });
  assert.equal(field.layers[0].count, 5);
  assert.equal(shapes[0].features.length, 6);
  assert.equal(shapes[0].features.filter((f) => f.removed).length, 1);

  const sized = { ...design, sizes: { parcel_widths: [2, 4], parcel_lengths: [5, 6, 7] } };
  assert.deepEqual(designProblems(sized), []);
  assert.match(designProblems({ ...sized, sizes: { parcel_widths: [2] } })[0], /do not fit/);
  let ws = { ...emptyWorkspace(), fields: { [field.id]: field } };
  [ws] = editTrial(ws, field.id, { design: sized }, 'Design changed');
  assert.deepEqual(ws.fields[field.id].trial.design.sizes.parcel_widths, [2, 4]);
  [ws] = undoTrial(ws, field.id);
  assert.equal(ws.fields[field.id].trial.design.sizes, null);
});
