// Makes one of every kind of file the planner and the Manager write, in the language given, and prints
// each file's name, size and checksum. lang.test.mjs runs it once per language: the lists must be equal.
import { createHash } from 'node:crypto';

globalThis.APP_LANG = process.argv[2];
await import('../../lang/index.js');
const M = await import('../../model.js'), T = await import('../../trials.js');
const { makeRecord, trialFromRecord } = await import('../../trial/record.js');
const { buildTrialExport, FORMATS } = await import('../../trial/export.js');
const { aggpsFiles } = await import('../../trial/machines.js');
const { buildSeasonExport } = await import('../../seasonexport.js');
const { buildMgisExport, MGIS_CHOICES } = await import('../../mgiswrite.js');
const { serializeBackup } = await import('../../backup.js');
const { addToLog, describeChange, logCsv } = await import('../../history.js');
const { addNote, notesCsv } = await import('../../notes.js');
const { namesCsv } = await import('../../layers.js');
const { STARTER_DESIGNS } = await import('../../trial/starter.js');
const { transformer } = await import('../../crs.js');
const { readProject } = await import('../../../mgis2x/reader.js');
const { assignGroups } = await import('../../../mgis2x/groups.js');
const { sampleProject } = await import('../../../mgis2x/sample.js');
const { buildExport, EXPORT_MODES } = await import('../../../mgis2x/exporter.js');

const now = new Date(2027, 4, 3, 9, 30, 0);
const print = (what, name, bytes) => console.log(`${what} | ${name} | ${bytes.length} | ${createHash('sha256').update(bytes).digest('hex')}`);
const files = (what, list) => { if (!list.length) throw new Error(`${what}: no files`); for (const f of list) print(what, f.name, f.bytes ?? f.text); };
const record = makeRecord({ zone: 25832, position: [600000, 6614000], ground: false });

// a trial of every starter design, with plot data and with maintenance lines and control points as the design has them
STARTER_DESIGNS.forEach((d, i) => {
  const t = trialFromRecord(d, record, { now, data: { columns: ['Variety'], plots: { r1c1: { label: 'Odin', attrs: { Variety: 'Odin' } }, r1c2: { removed: true } } } });
  const o = { formats: FORMATS.map((f) => f.key), design: d, frame: true, lines: true, inset: { left: 0.1, right: 0.1 }, now };
  files(`trial ${i}`, buildTrialExport(t, { id: 'f1', name: 'Oats' }, o).files);
  files(`display ${i}`, aggpsFiles(t, { name: 'Oats' }, { boundary: true, swaths: true, firstPoint: true, outlines: true }, now).files);
});
const machine = { pattern: { name: 'T', rows: 2, cols: 4, parcel_width: 1.5, parcel_length: 8, way_width: 2, use_machine_pattern: true, machine_pattern: { name: 'Drill', working_width: 3, section_count: 2 } } };
files('TMX-2050', aggpsFiles(trialFromRecord(machine, record, { now }), { name: 'Oats' }, { tmx: true }, now).files);

// a season with a trial and a layer from a file
const trial = T.newTrialField('Oats', { design: { pattern: machine.pattern, rows_per_block: 1 }, record }, now, 't1');
const stored = { id: 's1', name: 'Old field', visible: true, epsg: 25832, source: 'x.mgis2x', layers: [{ name: 'Old', kind: 'plots', count: 1, columns: ['ROW', 'COL'] }, { name: 'Old_AB', kind: 'ab', count: 1, columns: [] }] };
const shapes = { t1: trial.shapes, s1: [{ features: [{ coords: [[600100, 6614010], [600102, 6614010], [600102, 6614000], [600100, 6614000]], attrs: { ROW: 1, COL: 1 }, label: '1' }] }, { features: [{ coords: [[600101, 6613999], [600101, 6614011]], attrs: {}, label: '' }] }] };
let ws = M.addFields(M.addGroup({ ...M.emptyWorkspace(), zone: 25832 }, 'Season 2027', 'g1'), 'g1', [trial.field, stored]);
ws = M.addGroup(ws, 'Every year', 'g2', true);
const season = { fields: ['t1', 's1'], lines: true, points: true, frame: true, boundaries: 'season', now };
files('season', buildSeasonExport(ws, shapes, 'g1', { ...season, kinds: FORMATS.map((f) => f.key).filter((k) => k !== 'mgis2x') }).files);
files('WINTERSTEIGER', buildSeasonExport(ws, shapes, 'g1', { ...season, machine: { kind: 'wintersteiger' } }).files);
files('Trimble', buildSeasonExport(ws, shapes, 'g1', { ...season, machine: { kind: 'trimble', client: '', farm: '', practice: 'Sowing', outlines: true } }).files);
for (const c of MGIS_CHOICES) {
  let n = 1;
  const out = buildMgisExport(ws, shapes, c.key, { groupId: 'g1', convert: transformer, random: () => [n++, 2, 3, 4] });
  if (c.key !== 'permanent') files(`MiniGIS ${c.key}`, out.files);
}

// what is kept: the workspace, its history and its lists
const renamed = { ...ws, groups: ws.groups.map((g) => (g.id === 'g1' ? { ...g, name: 'Sowing 2027' } : g)) };
const logged = addToLog(renamed, describeChange(ws, renamed), 'Kari', now);
print('history', 'log.csv', logCsv(logged));
print('notes', 'notes.csv', notesCsv(addNote(ws, { at: [600000, 6614000], epsg: 25832, text: 'a stone', date: '2027-05-03', groupId: 'g1' }, 'n1').notes, () => 'Season 2027'));
print('names', 'names.csv', namesCsv(ws, 'g1'));
const backup = serializeBackup(logged, shapes, [], {}, '0', now);
print('backup', 'planner-backup.json', typeof backup === 'string' ? backup : JSON.stringify(backup));

// the browser Manager
const project = readProject(sampleProject(), 'x.mgis2x');
assignGroups(project.layers);
for (const m of EXPORT_MODES) files(`Manager ${m.key}`, buildExport(project, project.layers, { mode: m.key, epsg: 25832, now }).files);
