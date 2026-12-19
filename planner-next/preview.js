// A small preview of an orthomosaic: one light picture that travels inside a backup, so a phone (which does not
// have the large file) still shows the orthomosaic under the plots. Pure: no DOM, no storage.

export const PREVIEW_SIDE = 1600;      // pixels on the long side, at most

/** Which level of an image to make the preview from: the largest whose long side fits, else the smallest there is. */
export function previewLevel(levels, maxSide = PREVIEW_SIDE) {
  let best = -1;
  levels.forEach((L, i) => { if (Math.max(L.w, L.h) <= maxSide && (best < 0 || L.w > levels[best].w)) best = i; });
  if (best >= 0) return best;
  let small = 0;
  levels.forEach((L, i) => { if (L.w < levels[small].w) small = i; });
  return small;
}

/** The size the preview is drawn at: the level's own size, made smaller when even the smallest level is too large. */
export function previewSize(L, maxSide = PREVIEW_SIDE) {
  const k = Math.min(1, maxSide / Math.max(L.w, L.h));
  return { w: Math.max(1, Math.round(L.w * k)), h: Math.max(1, Math.round(L.h * k)) };
}

/** A stable id for a picture known only by its preview. */
export function previewId(name, size) {
  let h = 0x811c9dc5;
  for (const c of `${String(name).toLowerCase()}|${size}`) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
  return `preview-${h.toString(16).padStart(8, '0')}-${Number(size).toString(36)}`;
}

/** Where a picture lies: [minX, minY, maxX, maxY] in its own coordinate system. */
export function extentOf(geo, width, height) {
  return [geo.originX, geo.originY - height * geo.resY, geo.originX + width * geo.resX, geo.originY];
}

/** Can this backup entry be shown as a preview? It needs the picture and where it lies. */
export function canPreview(entry) {
  const g = entry?.geo;
  return !!(entry && typeof entry.preview === 'string' && entry.preview.startsWith('data:image/') && g && [g.epsg, g.originX, g.originY, g.resX, g.resY].every(Number.isFinite) && entry.width > 0 && entry.height > 0);
}

/** The catalogue record for a picture that is here only as a preview. */
export function previewRecord(entry, when = new Date()) {
  return { id: previewId(entry.name, entry.size), preview: true, previewData: entry.preview, name: entry.name, size: entry.size, width: entry.width, height: entry.height,
    geo: { epsg: entry.geo.epsg, originX: entry.geo.originX, originY: entry.geo.originY, resX: entry.geo.resX, resY: entry.geo.resY },
    opacity: entry.opacity ?? 100, visible: entry.visible !== false, order: entry.order ?? 0, added: when.toISOString(), ...(entry.season ? { season: String(entry.season) } : {}),
    ...(Array.isArray(entry.shift) ? { shift: entry.shift.slice(0, 2).map(Number) } : {}) };
}
