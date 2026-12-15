import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../preview.js';
import { parseBackup, serializeBackup } from '../backup.js';
import { emptyWorkspace } from '../model.js';

test('the level a preview is made from', () => {
  const levels = [{ w: 20000, h: 12000 }, { w: 5000, h: 3000 }, { w: 1250, h: 750 }, { w: 625, h: 375 }, { w: 313, h: 188 }];
  assert.equal(P.previewLevel(levels), 2);
  assert.equal(P.previewLevel(levels, 700), 3);
  assert.equal(P.previewLevel([{ w: 9000, h: 9000 }, { w: 4500, h: 4500 }]), 1);
  assert.deepEqual(P.previewSize({ w: 4500, h: 3000 }), { w: 1600, h: 1067 });
  assert.deepEqual(P.previewSize({ w: 1250, h: 750 }), { w: 1250, h: 750 });
});

test('a preview travels in a backup with the place of the picture', () => {
  const geo = { epsg: 25832, originX: 600000, originY: 6620000, resX: 0.02, resY: 0.02, extra: 1 };
  const images = [{ id: 'a', name: '20260703 Vollebekk M3M.tif', size: 9e9, width: 20000, height: 12000, geo, opacity: 70 }, { id: 'b', name: 'b.tif', size: 5, width: 10, height: 10, geo }];
  const back = parseBackup(serializeBackup(emptyWorkspace(), {}, images, {}, '', new Date(), { a: 'data:image/webp;base64,AAAA' }));
  assert.equal(P.canPreview(back.images[0]), true); assert.equal(P.canPreview(back.images[1]), false);
  assert.deepEqual(back.images[0].geo, { epsg: 25832, originX: 600000, originY: 6620000, resX: 0.02, resY: 0.02 });
  const rec = P.previewRecord(back.images[0], new Date('2026-12-15T19:00:00Z'));
  assert.equal(rec.preview, true); assert.equal(rec.opacity, 70); assert.equal(rec.width, 20000); assert.match(rec.id, /^preview-[0-9a-f]{8}-/);
  assert.equal(rec.id, P.previewId('20260703 vollebekk m3m.TIF'.replace('TIF', 'tif'), 9e9));
  assert.deepEqual(P.extentOf(rec.geo, rec.width, rec.height), [600000, 6619760, 600400, 6620000]);
  assert.equal(P.canPreview({ preview: 'javascript:alert(1)', geo, width: 1, height: 1 }), false);
});
