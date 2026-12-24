// Background worker: cut map tiles straight out of the user's own GeoTIFF, at the file's full
// resolution and without any loss. Nothing is written; the file is only read.
// Messages in: {type: 'open', id, file, budget}, {type: 'close', id},
//   {type: 'tile', req, id, n, col, row}   n: 0 = the full image, 1.. = an overview inside the file
//   {type: 'halfband', req, id, n, width, y, h}   rows y .. y+h across the whole picture, at half size
// Messages out: {req, bitmap|null} or {req, rgba} or {req, error, known}.

import { tx } from '../mgis2x/i18n.js';
import { TiffError, openTiff } from './tiff.js';
import { createBlockReader, decodeJpeg, fileReader, halfBand } from './blocks.js';
import { TILE } from './pyramid.js';

const files = new Map();     // id -> Promise<{readers: object[]}>
let budget = 96 * 1024 * 1024, clock = 0;

async function load(file) {
  const read = fileReader(file);
  const tiff = await openTiff(read, file.size, { decodeJpeg });
  return { readers: [tiff, ...tiff.overviews].map((img) => ({ r: createBlockReader(img, read, { budget }), used: 0 })) };
}

/** Keep the decoded blocks of all open images together under the limit: the longest unused go first. */
async function trim() {
  const all = [];
  for (const p of files.values()) { try { all.push(...(await p).readers); } catch { /* could not be opened */ } }
  let total = all.reduce((a, x) => a + x.r.bytes(), 0);
  for (const x of all.sort((a, b) => a.used - b.used)) {
    if (total <= budget) break;
    if (x.used === clock) continue;
    total -= x.r.bytes();
    x.r.clear();
  }
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'open') { if (m.budget) budget = m.budget; files.set(m.id, load(m.file)); files.get(m.id).catch(() => {}); return; }
  if (m.type === 'close') { files.delete(m.id); return; }
  try {
    const src = files.get(m.id);
    if (!src) throw new Error(tx('The image is not open.'));
    const reader = (await src).readers[m.n];
    if (!reader) throw new Error(tx('The image has no such level.'));
    reader.used = ++clock;
    if (m.type === 'halfband') {
      const rgba = await halfBand(reader.r, m.width, m.y, m.h);
      self.postMessage({ req: m.req, rgba }, [rgba.buffer]);
    } else {
      const rgba = await reader.r.window(m.col * TILE, m.row * TILE, TILE, TILE);
      let any = false;
      for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) { any = true; break; }
      if (!any) self.postMessage({ req: m.req, bitmap: null });
      else {
        const bitmap = await createImageBitmap(new ImageData(rgba, TILE, TILE));
        self.postMessage({ req: m.req, bitmap }, [bitmap]);
      }
    }
    if (files.size > 1 || (await src).readers.length > 1) trim();
  } catch (ex) {
    self.postMessage({ req: m.req, error: ex.message || String(ex), known: ex instanceof TiffError });
  }
};
