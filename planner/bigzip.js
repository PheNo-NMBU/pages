// A ZIP of large files that is never held in memory: the archive is a Blob made of the files' own Blobs with
// small headers between them (stored, no packing; ZIP64, so a picture may be larger than 4 GB). Reading one
// back gives each entry as a slice of the archive, again without reading it all.

import { tx } from '../mgis2x/i18n.js';
import { crc32 } from '../mgis2x/zip.js';

const enc = new TextEncoder();
let table = null;
function crcOf(c, bytes) {
  if (!table) { table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let x = n; for (let k = 0; k < 8; k++) x = x & 1 ? 0xedb88320 ^ (x >>> 1) : x >>> 1; table[n] = x >>> 0; } }
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return c;
}
/** The CRC-32 of a Blob, read in pieces. */
export async function blobCrc(blob, onBytes = () => {}) {
  let c = 0xffffffff, done = 0;
  const reader = blob.stream().getReader();
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    c = crcOf(c, value); done += value.length; onBytes(done);
  }
  return (c ^ 0xffffffff) >>> 0;
}
export { crc32 };

const u16 = (v, n) => v.setUint16(n[0], n[1], true);
function header(size) { const b = new Uint8Array(size); return [b, new DataView(b.buffer)]; }
const big = (v, at, n) => { v.setUint32(at, n % 0x100000000, true); v.setUint32(at + 4, Math.floor(n / 0x100000000), true); };

/**
 * @param entries {{name: string, blob: Blob}[]} names with folders, such as 'images/field.tif'
 * @param onProgress (text) => void
 * @returns {Promise<Blob>} the archive
 */
export async function zipBlob(entries, onProgress = () => {}, when = new Date()) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts = [], central = [];
  let offset = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i], name = enc.encode(e.name), size = e.blob.size;
    const crc = await blobCrc(e.blob, (n) => onProgress(tx`Checking ${e.name}: ${Math.round((100 * n) / Math.max(1, size))} % (file ${i + 1} of ${entries.length})`));
    // local header with a ZIP64 field for the sizes
    const [lh, lv] = header(30 + name.length + 20);
    lv.setUint32(0, 0x04034b50, true); u16(lv, [4, 45]); u16(lv, [6, 0x0800]); u16(lv, [8, 0]); u16(lv, [10, time]); u16(lv, [12, date]);
    lv.setUint32(14, crc, true); lv.setUint32(18, 0xffffffff, true); lv.setUint32(22, 0xffffffff, true); u16(lv, [26, name.length]); u16(lv, [28, 20]);
    lh.set(name, 30);
    const x = 30 + name.length; u16(lv, [x, 1]); u16(lv, [x + 2, 16]); big(lv, x + 4, size); big(lv, x + 12, size);
    parts.push(lh, e.blob);
    // its entry in the central directory, with sizes and place in a ZIP64 field
    const [ch, cv] = header(46 + name.length + 28);
    cv.setUint32(0, 0x02014b50, true); u16(cv, [4, 45]); u16(cv, [6, 45]); u16(cv, [8, 0x0800]); u16(cv, [10, 0]); u16(cv, [12, time]); u16(cv, [14, date]);
    cv.setUint32(16, crc, true); cv.setUint32(20, 0xffffffff, true); cv.setUint32(24, 0xffffffff, true); u16(cv, [28, name.length]); u16(cv, [30, 28]);
    cv.setUint32(42, 0xffffffff, true); ch.set(name, 46);
    const y = 46 + name.length; u16(cv, [y, 1]); u16(cv, [y + 2, 24]); big(cv, y + 4, size); big(cv, y + 12, size); big(cv, y + 20, offset);
    central.push(ch);
    offset += lh.length + size;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const [z, zv] = header(56 + 20 + 22);
  zv.setUint32(0, 0x06064b50, true); big(zv, 4, 44); u16(zv, [12, 45]); u16(zv, [14, 45]); big(zv, 24, entries.length); big(zv, 32, entries.length); big(zv, 40, cdSize); big(zv, 48, offset);
  zv.setUint32(56, 0x07064b50, true); big(zv, 64, offset + cdSize); zv.setUint32(72, 1, true);
  zv.setUint32(76, 0x06054b50, true); u16(zv, [84, 0xffff]); u16(zv, [86, 0xffff]); zv.setUint32(88, 0xffffffff, true); zv.setUint32(92, 0xffffffff, true);
  return new Blob([...parts, ...central, z], { type: 'application/zip' });
}

/**
 * The entries of a ZIP (stored ones; packed ones are left out), each as a slice of the archive.
 * @returns {Promise<{name: string, size: number, blob: Blob}[]>} throws Error with a plain message
 */
export async function readZip(file) {
  const view = async (from, n) => new DataView(await file.slice(from, from + n).arrayBuffer());
  const tailFrom = Math.max(0, file.size - 65557), tail = new Uint8Array(await file.slice(tailFrom).arrayBuffer()), tv = new DataView(tail.buffer);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { at = i; break; }
  if (at < 0) throw new Error(tx('This is not a ZIP file.'));
  let count = tv.getUint16(at + 10, true), cdSize = tv.getUint32(at + 12, true), cdAt = tv.getUint32(at + 16, true);
  const num = (v, o) => v.getUint32(o, true) + v.getUint32(o + 4, true) * 0x100000000;
  if (at >= 20 && tv.getUint32(at - 20, true) === 0x07064b50) {
    const z = await view(num(tv, at - 20 + 8), 56);
    if (z.getUint32(0, true) === 0x06064b50) { count = num(z, 32); cdSize = num(z, 40); cdAt = num(z, 48); }
  }
  const cd = new DataView(await file.slice(cdAt, cdAt + cdSize).arrayBuffer()), dec = new TextDecoder();
  const out = [];
  for (let p = 0, k = 0; k < count && p + 46 <= cd.byteLength; k++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const method = cd.getUint16(p + 10, true), nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    let size = cd.getUint32(p + 24, true), local = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
    // ZIP64: the real sizes and place in the extra field, in this order, for the fields that are full
    for (let q = p + 46 + nl; q + 4 <= p + 46 + nl + xl;) {
      const id = cd.getUint16(q, true), len = cd.getUint16(q + 2, true);
      if (id === 1) {
        let r = q + 4;
        const comp = cd.getUint32(p + 20, true);
        if (size === 0xffffffff) { size = num(cd, r); r += 8; }
        if (comp === 0xffffffff) r += 8;
        if (local === 0xffffffff) { local = num(cd, r); r += 8; }
      }
      q += 4 + len;
    }
    p += 46 + nl + xl + cl;
    if (method !== 0 || name.endsWith('/')) continue;
    const lh = await view(local, 30);
    const start = local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    out.push({ name, size, blob: file.slice(start, start + size) });
  }
  return out;
}
