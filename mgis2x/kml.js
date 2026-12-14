// KML for Google My Maps. Coordinates are WGS 84 lon/lat. Files are split to stay
// under the My Maps import limits (2,000 features, 5 MB per file).

export const KML_MAX_FEATURES = 2000;
export const KML_MAX_BYTES = 5 * 1000 * 1000;

export const xmlEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xmlAttr = (s) => `"${xmlEscape(s).replace(/"/g, '&quot;')}"`;
const utf8Length = (s) => new TextEncoder().encode(s).length;

/** '#RRGGBB' -> KML 'aabbggrr' */
export function kmlColor(hex, alpha = 255) {
  let h = (hex || '').replace('#', '');
  if (h.length !== 6) h = '1565C0';
  return (alpha.toString(16).padStart(2, '0') + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2)).toLowerCase();
}

export function kmlStyle(id, hex, width, fillAlpha, labelScale = 0) {
  const lbl = labelScale ? `<LabelStyle><scale>${labelScale}</scale></LabelStyle>` : '';
  return `<Style id=${xmlAttr(id)}>${lbl}<LineStyle><color>${kmlColor(hex)}</color><width>${width}</width></LineStyle>`
    + `<PolyStyle><color>${kmlColor(hex, fillAlpha)}</color><fill>1</fill><outline>1</outline></PolyStyle></Style>`;
}

/** One polygon Placemark; the ring is closed if it is not. */
export function kmlPlacemark(name, ring, styleId, { decimals = 7, description = '', data = null } = {}) {
  const r = ring.slice();
  if (r.length && (r[0][0] !== r.at(-1)[0] || r[0][1] !== r.at(-1)[1])) r.push(r[0]);
  const coords = r.map(([x, y]) => `${x.toFixed(decimals)},${y.toFixed(decimals)}`).join(' ');
  const ext = data ? '<ExtendedData>' + Object.entries(data).map(([k, v]) =>
    `<Data name=${xmlAttr(k)}><value>${xmlEscape(v ?? '')}</value></Data>`).join('') + '</ExtendedData>' : '';
  const desc = description ? `<description>${xmlEscape(description)}</description>` : '';
  return `<Placemark><name>${xmlEscape(name)}</name>${desc}<styleUrl>#${styleId}</styleUrl>${ext}`
    + `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
}

export function kmlDocument(name, styles, placemarks) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>'
    + `<name>${xmlEscape(name)}</name>${styles.join('')}${placemarks.join('')}</Document></kml>\n`;
}

/** Split placemarks into documents within both limits. Returns [{text, count}]. */
export function kmlChunk(placemarks, name, styles, maxFeatures = KML_MAX_FEATURES, maxBytes = KML_MAX_BYTES) {
  const overhead = utf8Length(kmlDocument(name, styles, [])) + 64;
  const parts = [];
  let cur = [], size = overhead;
  for (const pm of placemarks) {
    const b = utf8Length(pm);
    if (cur.length && (cur.length >= maxFeatures || size + b > maxBytes)) {
      parts.push(cur);
      cur = []; size = overhead;
    }
    cur.push(pm);
    size += b;
  }
  if (cur.length || !parts.length) parts.push(cur);
  if (parts.length === 1) return [{ text: kmlDocument(name, styles, parts[0]), count: parts[0].length }];
  return parts.map((p, i) => ({ text: kmlDocument(`${name} (part ${i + 1} of ${parts.length})`, styles, p), count: p.length }));
}
