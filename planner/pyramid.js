// Tile pyramid maths, and the streaming reducer that turns rows of the full image into
// every lower level without holding the image in memory.

export const TILE = 512;

/**
 * Levels from full size (0) down to the first one that fits in a single tile.
 * @returns {{level: number, w: number, h: number, cols: number, rows: number}[]}
 */
export function pyramidLevels(width, height, tile = TILE) {
  const out = [];
  let w = width, h = height, level = 0;
  for (;;) {
    out.push({ level, w, h, cols: Math.ceil(w / tile), rows: Math.ceil(h / tile) });
    if (w <= tile && h <= tile) break;
    w = Math.ceil(w / 2); h = Math.ceil(h / 2); level++;
  }
  return out;
}

export const tileCount = (levels) => levels.reduce((n, l) => n + l.cols * l.rows, 0);

/**
 * Halve a strip of RGBA rows (w x h -> ceil(w/2) x ceil(h/2)). Colours are weighted by
 * opacity so transparent pixels do not darken edges.
 */
export function halve(src, w, h) {
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2);
  const out = new Uint8ClampedArray(w2 * h2 * 4);
  const row = w * 4;
  for (let y = 0; y < h2; y++) {
    const top = 2 * y * row, twoRows = 2 * y + 1 < h;
    let o = y * w2 * 4;
    for (let x = 0; x < w2; x++, o += 4) {
      const a = top + x * 8, twoCols = 2 * x + 1 < w;
      let al = src[a + 3], r = src[a] * al, g = src[a + 1] * al, bl = src[a + 2] * al, n = 1;
      if (twoCols) { const k = src[a + 7]; r += src[a + 4] * k; g += src[a + 5] * k; bl += src[a + 6] * k; al += k; n++; }
      if (twoRows) {
        const c = a + row;
        let k = src[c + 3]; r += src[c] * k; g += src[c + 1] * k; bl += src[c + 2] * k; al += k; n++;
        if (twoCols) { k = src[c + 7]; r += src[c + 4] * k; g += src[c + 5] * k; bl += src[c + 6] * k; al += k; n++; }
      }
      if (al > 0) { out[o] = r / al; out[o + 1] = g / al; out[o + 2] = bl / al; out[o + 3] = al / n; }
    }
  }
  return out;
}

/**
 * Feed bands of full-resolution rows; get every tile of every level through onTile.
 * A band is `tile` rows high (the last one may be shorter). Bands must come top to bottom.
 * Memory: about two bands per level.
 *
 * @param {number} width
 * @param {number} height
 * @param {(level: number, col: number, row: number, rgba: Uint8ClampedArray) => Promise<void>|void} onTile
 *        rgba is always tile x tile, transparent where the image ends; all-transparent tiles are not sent
 * @param {number} [tile]
 * @param {number} [emitFrom] tiles of levels below this one are not made (1 = every level but the full-size one)
 */
export function createReducer(width, height, onTile, tile = TILE, emitFrom = 0) {
  const levels = pyramidLevels(width, height, tile);
  // per level: rows waiting to be paired for the next level
  const pending = levels.map(() => null);
  const nextRow = levels.map(() => 0);

  async function emit(level, rgba, h) {
    const L = levels[level], row = nextRow[level]++;
    for (let col = 0; level >= emitFrom && col < L.cols; col++) {
      const x0 = col * tile, tw = Math.min(tile, L.w - x0);
      const out = new Uint8ClampedArray(tile * tile * 4);
      let any = false;
      for (let y = 0; y < h; y++) {
        const s = (y * L.w + x0) * 4;
        out.set(rgba.subarray(s, s + tw * 4), y * tile * 4);
      }
      for (let i = 3; i < out.length; i += 4) if (out[i]) { any = true; break; }
      if (any) await onTile(level, col, row, out);
    }
    if (level + 1 >= levels.length) return;
    // hand the band to the next level: two bands of this level make one band there
    const half = halve(rgba, L.w, h), hw = levels[level + 1].w, hh = Math.ceil(h / 2);
    const last = row === L.rows - 1;
    if (pending[level] === null && !last) { pending[level] = { data: half, h: hh }; return; }
    let band = half, bh = hh;
    if (pending[level]) {
      const p = pending[level];
      band = new Uint8ClampedArray(hw * (p.h + hh) * 4);
      band.set(p.data, 0);
      band.set(half, hw * p.h * 4);
      bh = p.h + hh;
      pending[level] = null;
    }
    await emit(level + 1, band, bh);
  }

  return {
    levels,
    /** @param {Uint8ClampedArray} rgba width x h pixels */
    push: (rgba, h) => emit(0, rgba, h),
  };
}

/**
 * The levels an image is shown from, largest first: the full image and the overviews its file
 * carries are read from the file; levels below the smallest of those, down to one tile, are made here.
 * @param {{width: number, height: number, overviews?: {width: number, height: number}[]}} tiff
 * @returns {{w: number, h: number, cols: number, rows: number, from: 'file'|'store', n: number}[]}
 *          n: for 'file' 0 = the full image, 1.. = overview number; for 'store' the level of the reducer (1..)
 */
export function planLevels(tiff, tile = TILE) {
  const out = [tiff, ...(tiff.overviews || [])].map((p, n) => ({ w: p.width, h: p.height, cols: Math.ceil(p.width / tile), rows: Math.ceil(p.height / tile), from: 'file', n }));
  const base = out.at(-1);
  for (const L of pyramidLevels(base.w, base.h, tile).slice(1)) out.push({ w: L.w, h: L.h, cols: L.cols, rows: L.rows, from: 'store', n: L.level });
  return out;
}

/**
 * How many pixels of the full image one pixel of each level covers (1 for the full image).
 * @param {{width: number, levels: {w: number, from?: string, n?: number}[]}} meta what is kept for an image
 */
export function levelScales(meta) {
  let base = 1;
  return meta.levels.map((L, i) => {
    if (L.from === 'store') return base * 2 ** L.n;
    if (L.from !== 'file') return 2 ** i;                    // an older copy: every level is half the one before
    const f = Math.round(meta.width / L.w);
    base = Math.ceil(meta.width / f) === L.w ? f : meta.width / L.w;
    return base;
  });
}
