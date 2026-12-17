// Satellite imagery as a background of the map. Nothing is built in that needs an account: the user
// chooses a source in Settings and, where the source asks for one, pastes its key. The choice and
// the key stay in this browser (they are not written to workspace files).
//
// A source is {kind: 'xyz' | 'wms', url, layers?, key?, name?, attribution?, maxZoom?}.
// xyz: a tile address with {z}, {x}, {y} and, if needed, {key}.  wms: a WMS address (with {key} if
// needed) and the name of its layer, as Sentinel Hub and Copernicus services offer.

export const SAT_ID = 'satellite';
export const SAT_PRESETS = [
  { id: 'none', name: 'No satellite imagery' },
  { id: 'esri', name: 'Esri World Imagery', kind: 'xyz', needsKey: false, maxZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', help: 'Aerial and satellite pictures, no key. Not dated: it shows what Esri has, often a few years old.' },
  { id: 'maptiler', name: 'MapTiler Satellite', kind: 'xyz', needsKey: true, maxZoom: 20, attribution: '© MapTiler © Maxar',
    url: 'https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key={key}', help: 'Needs a key from a MapTiler account.' },
  { id: 'sentinelhub', name: 'Sentinel Hub (Sentinel-2)', kind: 'wms', needsKey: true, maxZoom: 16, attribution: 'Contains modified Copernicus Sentinel data',
    url: 'https://services.sentinel-hub.com/ogc/wms/{key}', layers: 'TRUE-COLOR', keyName: 'Instance id', help: 'Recent 10 m pictures. The key is the instance id of a Sentinel Hub configuration; the layer is a layer name of that configuration.' },
  { id: 'custom_xyz', name: 'Another tile address', kind: 'xyz', custom: true, help: 'An address with {z}, {x} and {y}; put {key} where the key goes.' },
  { id: 'custom_wms', name: 'Another WMS service', kind: 'wms', custom: true, help: 'The address of the service and the name of its layer; put {key} where the key goes.' },
];
export const EMPTY_SATELLITE = { preset: 'none', key: '', url: '', layers: '', name: '' };

/** What is wrong with a choice, in words for the user; '' when it can be used (or is "none"). */
export function satelliteProblem(pref) {
  const p = SAT_PRESETS.find((x) => x.id === pref?.preset);
  if (!p) return 'Choose a source.';
  if (p.id === 'none') return '';
  const url = String((p.custom ? pref.url : p.url) || '').trim(), key = String(pref.key || '').trim();
  if (!url) return 'Paste the address of the source.';
  if (/^http:\/\//i.test(url)) return 'The address must start with https://, not http://';
  if (!/^https:\/\//i.test(url)) return 'The address must start with https://';
  if (/[<>]/.test(url)) return 'Replace the part in < > (for example <mosaic name>) with the real name, without the < >.';
  if (/\s/.test(url)) return 'The address has a space in it. Remove it, or replace the words that are not part of the address.';
  if (!/^https:\/\/[^/]+/i.test(url)) return 'The address needs a site name after https://';
  if (p.kind === 'xyz' && !['{z}', '{x}', '{y}'].every((t) => url.includes(t))) return 'A tile address needs {z}, {x} and {y}.';
  if (p.kind === 'wms' && !String((p.custom ? pref.layers : pref.layers || p.layers) || '').trim()) return 'Give the name of the layer.';
  if (url.includes('{key}') && !key) return `${p.keyName || 'A key'} is needed for this source.`;
  if (/[\s{}<>"]/.test(key)) return 'The key has a character that cannot be in an address.';
  return '';
}

/**
 * The background entry for a choice, or null when there is none or it cannot be used.
 * @returns {{id, name, url, maxZoom, attribution, wms?: {layers: string}} | null}
 */
export function satelliteBackground(pref) {
  const p = SAT_PRESETS.find((x) => x.id === pref?.preset);
  if (!p || p.id === 'none' || satelliteProblem(pref)) return null;
  const url = (p.custom ? pref.url : p.url).trim().replaceAll('{key}', encodeURIComponent(String(pref.key || '').trim()));
  const out = { id: SAT_ID, name: (pref.name || '').trim() || (p.custom ? 'Satellite' : p.name), url, maxZoom: p.maxZoom || 19, attribution: p.attribution || '' };
  if (p.kind === 'wms') out.wms = { layers: String(pref.layers || p.layers).trim() };
  return out;
}

/** The background list with the satellite source at its end (or without it). */
export function withSatellite(backgrounds, pref) {
  const rest = backgrounds.filter((b) => b.id !== SAT_ID), sat = satelliteBackground(pref);
  return sat ? [...rest, sat] : rest;
}
