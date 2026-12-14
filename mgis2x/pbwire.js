// Protocol Buffers wire format: just enough to read (and build, for tests) MiniGIS projects.
// A .mgis2x file is one protobuf message; what the fields mean is in reader.js.

export const VARINT = 0;
export const FIXED64 = 1;
export const BYTES = 2;
export const FIXED32 = 5;

export class WireError extends Error {}

/** Read a varint at pos. Returns [value, nextPos]. Values above 2^53 lose precision (not needed here). */
export function readVarint(buf, pos, end) {
  let result = 0, mul = 1;
  for (let i = 0; i < 10; i++) {
    if (pos >= end) throw new WireError('truncated varint');
    const b = buf[pos++];
    result += (b & 0x7f) * mul;
    if (!(b & 0x80)) return [result, pos];
    mul *= 128;
  }
  throw new WireError('varint too long');
}

/**
 * Yield [number, wireType, a, b] for each field in buf[start, end).
 * Varint: a = value. 64-bit / 32-bit: a = offset of the bytes. Length-delimited: a, b = payload start, end.
 */
export function* fields(buf, start = 0, end = buf.length) {
  let pos = start;
  while (pos < end) {
    let key;
    [key, pos] = readVarint(buf, pos, end);
    const num = Math.floor(key / 8), wt = key & 7;
    if (num === 0) throw new WireError('field number 0');
    if (wt === VARINT) {
      let v;
      [v, pos] = readVarint(buf, pos, end);
      yield [num, wt, v, 0];
    } else if (wt === BYTES) {
      let n;
      [n, pos] = readVarint(buf, pos, end);
      if (pos + n > end) throw new WireError(`field ${num}: length ${n} runs past the end`);
      yield [num, wt, pos, pos + n];
      pos += n;
    } else if (wt === FIXED64) {
      if (pos + 8 > end) throw new WireError('truncated 64-bit value');
      yield [num, wt, pos, 0];
      pos += 8;
    } else if (wt === FIXED32) {
      if (pos + 4 > end) throw new WireError('truncated 32-bit value');
      yield [num, wt, pos, 0];
      pos += 4;
    } else {
      throw new WireError(`field ${num}: unsupported wire type ${wt}`);
    }
  }
}

const decoder = new TextDecoder('utf-8');

/** UTF-8 text of buf[a, b). */
export function text(buf, a, b) {
  return decoder.decode(buf.subarray(a, b));
}

/** Little-endian double at off. */
export function doubleAt(view, off) {
  return view.getFloat64(off, true);
}

/** The 8 bytes at off as hex (used as a map key for GUID halves). */
export function hex8(buf, off) {
  let s = '';
  for (let i = 0; i < 8; i++) s += buf[off + i].toString(16).padStart(2, '0');
  return s;
}

// --- writing (tests and sample files) ----------------------------------------------

const encoder = new TextEncoder();

export function encVarint(v) {
  const out = [];
  if (v < 0) {  // int32/int64 negatives are 10-byte two's complement
    let big = BigInt.asUintN(64, BigInt(v));
    while (big > 0x7fn) { out.push(Number(big & 0x7fn) | 0x80); big >>= 7n; }
    out.push(Number(big));
    return Uint8Array.from(out);
  }
  while (v > 0x7f) { out.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  out.push(v);
  return Uint8Array.from(out);
}

export function concat(...parts) {
  const flat = parts.flat();
  const out = new Uint8Array(flat.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of flat) { out.set(p, pos); pos += p.length; }
  return out;
}

export const encTag = (num, wt) => encVarint(num * 8 + wt);
export const encInt = (num, v) => concat(encTag(num, VARINT), encVarint(v));
export const encBytes = (num, payload) => concat(encTag(num, BYTES), encVarint(payload.length), payload);
export const encStr = (num, s) => encBytes(num, encoder.encode(s));
export function encDouble(num, v) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v, true);
  return concat(encTag(num, FIXED64), b);
}
export function encFixed64(num, lo32, hi32 = 0) {
  const b = new Uint8Array(8);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, lo32, true);
  dv.setUint32(4, hi32, true);
  return concat(encTag(num, FIXED64), b);
}
