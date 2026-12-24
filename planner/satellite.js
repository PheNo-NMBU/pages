// Satellite imagery as a background of the map. The user chooses a source in Settings and, where the
// source asks for one, pastes its key. The choice and the key stay in this browser (they are not
// written to workspace files).
//
// A source is {kind: 'xyz' | 'wms', url, layers?, key?, name?, attribution?, maxZoom?}.
// xyz: a tile address with {z}, {x}, {y} and, if needed, {key} (and {mosaic} for Planet).
// wms: a WMS address (with {key} if needed) and the name of its layer.
// Sentinel-2 sources (`dated`) also take which pictures to show: the latest, one date or one month,
// and the most cloud a picture may have. Their passes over an area are listed through WFS.

import { tx } from '../mgis2x/i18n.js';
import { MAPBOX_LOGO } from './mapboxlogo.js';

export const SAT_ID = 'satellite';
const S2_ATTRIBUTION = tx('Contains modified Copernicus Sentinel data');
export const SAT_PRESETS = [
  { id: 'none', name: tx('No satellite imagery') },
  { id: 'norgeibilder', setup: [tx("Nothing is needed to start: choose Norge i bilder and press Use this. It shows the newest aerial photo of each place from Kartverket's open service."),
    tx("Press List the layers to see what the service offers; pick another layer in Layer if you want one."),
    tx("When Kartverket gives you access to its own Norge i bilder service, it sends an address (and perhaps a key). Choose Another WMS service, or Another tile address for a WMTS or tile address, and paste it there.")],
    name: 'Norge i bilder', kind: 'wms', maxZoom: 21, layers: 'ortofoto', listWithoutKey: true,
    attribution: '© <a href="https://www.norgeibilder.no/" target="_blank" rel="noopener">Norge i bilder</a> (Kartverket, Geovekst og kommunene)',
    url: 'https://wms.geonorge.no/skwms1/wms.nib',
    help: tx('Aerial photos of Norway from Kartverket, about 10 to 25 cm, no account. Each area is flown every few years, so the photo may be older than this season. Only Norway is covered. Kartverket\'s terms apply.') },
  { id: 'mapbox', setup: [tx("Sign in at [account.mapbox.com](https://account.mapbox.com/) and open [Tokens](https://console.mapbox.com/account/access-tokens/)."),
    tx("Press Create a token. Give it a name such as Planner and keep the public scopes that are ticked already; tick no secret scope."),
    tx("Under URL restrictions add {site} and save. The token then works on this site only."),
    tx("Copy the token (it starts with pk.) and paste it in Mapbox access token here, then press Use this.")],
    name: 'Mapbox Satellite', kind: 'xyz', needsKey: true, keyName: tx('Mapbox access token'), maxZoom: 22, publicToken: 'pk.',
    attribution: `<a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noopener"><img src="${MAPBOX_LOGO}" alt="Mapbox" width="66" height="17" style="vertical-align:middle"></a> © <a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noopener">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> © <a href="https://www.maxar.com/" target="_blank" rel="noopener">Maxar</a> <a href="https://apps.mapbox.com/feedback/" target="_blank" rel="noopener">Improve this map</a>`,
    url: 'https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.jpg90?access_token={key}',
    help: tx('Sharp satellite and aerial pictures worldwide, not dated. Needs a public access token (pk.…) from your Mapbox account; Mapbox gives a free number of tiles each month and bills beyond it. Limit the token to this site under URL restrictions.') },
  { id: 'esri', setup: [tx("Nothing is needed to start: choose Esri World Imagery and press Use this."),
    tx("For the optional token, make a free account at [location.arcgis.com](https://location.arcgis.com/), sign in and open My portal."),
    tx("Go to Content, My content, New item, Developer credentials, API key credentials. Choose Public application."),
    tx("Under privileges tick Basemap styles service and Static basemap tiles. Under Referrers put {site}, and choose an expiry date (at most one year)."),
    tx("Finish, then copy the key from the Generate API key window (it is shown only once) and paste it in ArcGIS access token here.")], name: 'Esri World Imagery', kind: 'xyz', optionalKey: 'token', keyName: tx('ArcGIS access token (optional)'), maxZoom: 19,
    attribution: 'Sources: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    help: tx('Sharp aerial and satellite pictures, often a few years old and not dated. Works without a key; Esri asks for an access token from a free ArcGIS Location Platform account (2 million tiles a month free). Limit the token to this site.') },
  { id: 'maptiler', setup: [tx("Make a free account at [cloud.maptiler.com](https://cloud.maptiler.com/). The free plan is for non-commercial use."),
    tx("Open [API keys](https://cloud.maptiler.com/account/keys/) in the account and press New key (or Edit on the key that is there)."),
    tx("Under Allowed HTTP origins put {site} only, and save. A copied key then works nowhere else."),
    tx("Copy the key and paste it in Key here, then press Use this.")], name: 'MapTiler Satellite', kind: 'xyz', needsKey: true, maxZoom: 20, attribution: '© MapTiler © Vantor',
    url: 'https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key={key}',
    help: tx('Needs a key from a MapTiler account (the free plan is for non-commercial use). In the account, set the key\'s allowed origins to this site only, so a copied key is of no use elsewhere.') },
  { id: 'eox', setup: [tx("Nothing to set up: choose it and press Use this."),
    tx("It is free for non-commercial use. For commercial use buy a licence from [EOX](https://cloudless.eox.at/).")], name: 'Sentinel-2 cloudless (EOX)', kind: 'xyz', maxZoom: 15,
    attribution: 'Sentinel-2 cloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025)',
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg',
    help: tx('One cloud-free 10 m picture of the whole of 2025, no account. Free for non-commercial use (CC BY-NC-SA 4.0); commercial use needs a licence from EOX.') },
  { id: 'copernicus', setup: [tx("Open [dataspace.copernicus.eu](https://dataspace.copernicus.eu/), press the person icon at the top right, then REGISTER. Fill in the form, accept the terms, and open the link in the email Copernicus sends. The account is free."),
    tx("Open the [Sentinel Hub dashboard](https://shapps.dataspace.copernicus.eu/dashboard/#/configurations) and sign in with the same account. You land in the Configuration Utility."),
    tx("Use the configuration that is already there (Simple WMS Instance), or press New configuration, give it a name such as Planner, choose the Full WMS template and save."),
    tx("Open the configuration. Its Instance ID, a long code, is shown under its name: copy it and paste it in Instance id here."),
    tx("In the same configuration, press the pencil by its name to edit it, untick Show logo and save. Otherwise Copernicus puts its logo all over every picture."),
    tx("Press List my layers here: the planner reads the configuration's layers and picks the true colour one (TRUE_COLOR). You can also pick another, such as NDVI. One layer is enough: every date is fetched from it."),
    tx("Press Use this. Zoom to your fields and press Find pictures over the map to list the dates. The free account allows about 10 000 tiles a month.")], name: 'Copernicus Sentinel-2', kind: 'wms', needsKey: true, dated: true, maxZoom: 16, attribution: S2_ATTRIBUTION,
    url: 'https://sh.dataspace.copernicus.eu/ogc/wms/{key}', layers: 'TRUE_COLOR', keyName: 'Instance id',
    wfs: 'https://sh.dataspace.copernicus.eu/ogc/wfs/{key}', wfsType: 'S2.TILE',
    help: tx('Free 10 m pictures every few days. Make a free account at dataspace.copernicus.eu; in its Configuration Utility make a configuration with a true colour layer. Paste the configuration\'s instance id and press List my layers. The free account allows about 10 000 tiles a month.') },
  { id: 'sentinelhub', setup: [tx("This needs a Planet account with Sentinel Hub (paid; the trial stops after 30 days). For the free service choose Copernicus Sentinel-2 instead."),
    tx("Open the [Sentinel Hub dashboard](https://apps.sentinel-hub.com/dashboard/#/configurations) and sign in with the Planet account."),
    tx("Press New configuration (or open one), copy its Instance ID into Instance id here, and the name of its true colour layer into Layer."),
    tx("Press the pencil by the configuration's name, untick Show logo and save, so the pictures come without the logo."),
    tx("Press Use this.")], name: tx('Sentinel Hub by Planet (paid)'), kind: 'wms', needsKey: true, dated: true, maxZoom: 16, attribution: S2_ATTRIBUTION,
    url: 'https://services.sentinel-hub.com/ogc/wms/{key}', layers: 'TRUE-COLOR', keyName: 'Instance id',
    wfs: 'https://services.sentinel-hub.com/ogc/wfs/{key}',
    help: tx('The same Sentinel-2 pictures from Planet\'s own Sentinel Hub, for a paid Planet account (its trial stops after 30 days). For the free service choose Copernicus Sentinel-2.') },
  { id: 'planet', setup: [tx("You need a Planet account that includes basemaps (from Planet, or through your institute)."),
    tx("Sign in at [planet.com/account](https://www.planet.com/account/), open My Settings in the left menu, press the eye button under API Key and copy the key. On the Planet Insights Platform it is under [Settings, User Settings](https://insights.planet.com/account/#/)."),
    tx("Paste it in Planet API key here and press List my mosaics, then pick a mosaic."),
    tx("If the list cannot be read, open [Planet Explorer](https://www.planet.com/explorer/), go to Basemaps, and type the mosaic's name (such as global_monthly_2026_10_mosaic) in Mosaic."),
    tx("Press Use this. Keep the key to yourself: it opens your whole Planet account and cannot be limited to this site.")], name: tx('Planet basemap'), kind: 'xyz', needsKey: true, needsMosaic: true, maxZoom: 18, attribution: 'Imagery © Planet Labs PBC',
    url: 'https://tiles.planet.com/basemaps/v1/planet-tiles/{mosaic}/gmap/{z}/{x}/{y}.png?api_key={key}', keyName: tx('Planet API key'),
    help: tx('Monthly or quarterly mosaics from your Planet account. Paste your API key, then list your mosaics and pick one. The key opens your whole Planet account and cannot be limited to this site: use it only on your own device.') },
  { id: 'custom_xyz', setup: [tx("Paste the tile address of the service, with {z}, {x} and {y} where the zoom, column and row go."),
    tx("If the service needs a key, write {key} in the address where the key goes and paste the key in Key."),
    tx("Addresses copied from Google Maps or Bing are refused: their terms do not allow this use.")], name: tx('Another tile address'), kind: 'xyz', custom: true, help: tx('An address with {z}, {x} and {y}; put {key} where the key goes.') },
  { id: 'custom_wms', setup: [tx("Paste the address of the WMS service and the name of the layer to show."),
    tx("If the service needs a key in its address, write {key} there and paste the key in Key.")], name: tx('Another WMS service'), kind: 'wms', custom: true, help: tx('The address of the service and the name of its layer; put {key} where the key goes.') },
];
export const EMPTY_SATELLITE = { preset: 'none', key: '', url: '', layers: '', name: '', mosaic: '', when: 'latest', date: '', month: '', cloud: 30, sources: {} };

/** What belongs to one source and is kept apart for each: its key, layer, address, name and mosaic. */
export const SOURCE_FIELDS = ['key', 'url', 'layers', 'name', 'mosaic'];

/**
 * A saved choice as it is used now: the fields of the chosen source are on the top level, and every source keeps
 * its own fields under `sources`, so a key pasted for one source never shows up under another. A choice saved by
 * an older version had one key for all: it is given to the source it was saved with only.
 */
export function normalSatellite(saved) {
  const d = { ...EMPTY_SATELLITE, ...(saved || {}) }, sources = {};
  for (const [id, f] of Object.entries(d.sources && typeof d.sources === 'object' ? d.sources : {})) if (SAT_PRESETS.some((x) => x.id === id) && f && typeof f === 'object') sources[id] = pick(f);
  if (d.preset !== 'none') sources[d.preset] = pick(d);
  return { ...d, sources };
}
const pick = (f) => Object.fromEntries(SOURCE_FIELDS.map((k) => [k, typeof f[k] === 'string' ? f[k] : '']));

/** The choice with another source chosen: the fields of the one left are kept under `sources`, and the new one's own come back. */
export function switchSource(pref, id) {
  const d = normalSatellite(pref);
  if (d.preset === id) return d;
  const next = d.sources[id] || pick({});
  return { ...d, preset: id, ...next };
}

/** The choice as it may be written to a file: no key of any source. */
export function withoutKeys(pref) {
  const d = normalSatellite(pref);
  return { ...d, key: '', sources: Object.fromEntries(Object.entries(d.sources).map(([id, f]) => [id, { ...f, key: '' }])) };
}

/**
 * The choice with the team's key filled in where this browser has none of its own for the chosen source.
 * `team` is {sourceId: {key}} from the workspace's shared keys (sharedkeys.js), opened with the team passphrase.
 * The result says `teamKey: true` when the key came from the team, so the page never shows it.
 */
export function withTeamKey(pref, team) {
  const d = normalSatellite(pref), t = team?.[d.preset];
  if (String(d.key || '').trim() || !t?.key) return { ...d, teamKey: false };
  return { ...d, key: t.key, teamKey: true };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Words for a key that clearly belongs to another source ('' when it may be right). */
function keyOfAnother(p, key) {
  if (!key) return '';
  if (p.keyName === 'Instance id') {
    if (/^pk\.|^sk\./.test(key)) return tx('This is a Mapbox token, not an instance id. Paste it under Mapbox Satellite; the instance id is a code like 1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d.');
    if (!UUID.test(key)) return tx('An instance id is a code like 1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d. Copy the Instance ID of the configuration again.');
  }
  if (p.id !== 'mapbox' && /^pk\.ey/.test(key)) return tx('This is a Mapbox token. Paste it under Mapbox Satellite.');
  if (p.id === 'mapbox' && UUID.test(key)) return tx('This looks like a Sentinel Hub instance id, not a Mapbox token. Paste it under Copernicus Sentinel-2.');
  return '';
}
export const WHEN_CHOICES = [{ key: 'latest', label: tx('Latest') }, { key: 'date', label: tx('One date') }, { key: 'month', label: tx('Clearest of a month') }];

/** Addresses that are taken from the Google or Bing apps without their own keys and terms. */
const NOT_ALLOWED = [
  [/(^|\.)google\.[a-z.]+\/(vt|kh)\b|\/\/(mt|khm|khms)\d*\.google/i, tx('Google\'s own tile addresses may not be used outside Google\'s maps (Google Maps Platform terms), and Google gives no satellite tiles to projects in Norway. Choose another source.')],
  [/virtualearth\.net|tiles\.bing\.com/i, tx('Bing\'s tile addresses need a Bing Maps key, and free Bing keys ended in June 2025. Choose another source.')],
];

const presetOf = (pref) => SAT_PRESETS.find((x) => x.id === pref?.preset);
const pad = (n) => String(n).padStart(2, '0');

/** What is wrong with a choice, in words for the user; '' when it can be used (or is "none"). */
export function satelliteProblem(pref) {
  const p = presetOf(pref);
  if (!p) return tx('Choose a source.');
  if (p.id === 'none') return '';
  const url = String((p.custom ? pref.url : p.url) || '').trim(), key = String(pref.key || '').trim();
  if (!url) return tx('Paste the address of the source.');
  if (/^http:\/\//i.test(url)) return tx('The address must start with https://, not http://');
  if (!/^https:\/\//i.test(url)) return tx('The address must start with https://');
  for (const [re, why] of NOT_ALLOWED) if (re.test(url)) return why;
  if (/[<>]/.test(url)) return tx('Replace the part in < > (for example <mosaic name>) with the real name, without the < >.');
  if (/\s/.test(url)) return tx('The address has a space in it. Remove it, or replace the words that are not part of the address.');
  if (!/^https:\/\/[^/]+/i.test(url)) return tx('The address needs a site name after https://');
  if (p.kind === 'xyz' && !['{z}', '{x}', '{y}'].every((t) => url.includes(t))) return tx('A tile address needs {z}, {x} and {y}.');
  if (p.kind === 'wms' && !String((p.custom ? pref.layers : pref.layers || p.layers) || '').trim()) return tx('Give the name of the layer.');
  if (url.includes('{key}') && !key) return tx`${p.keyName ? tx(p.keyName) : tx('A key')} is needed for this source.`;
  if (/[\s{}<>"]/.test(key)) return tx('The key has a character that cannot be in an address.');
  const other = keyOfAnother(p, key);
  if (other) return other;
  if (p.publicToken && key && !key.startsWith(p.publicToken)) return key.startsWith('sk.')
    ? tx('This is a secret token: it must never be put in a web page. Make a public token (it starts with pk.) and paste that.')
    : tx`A ${p.keyName || 'key'} starts with ${p.publicToken}`;
  if (p.needsMosaic) {
    const m = String(pref.mosaic || '').trim();
    if (!m) return tx('Choose a mosaic (List my mosaics), or type its name.');
    if (!/^[\w.-]+$/.test(m)) return tx('A mosaic name has only letters, digits, _ . and -');
  }
  if (p.dated) {
    const when = pref.when || 'latest';
    if (when === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(String(pref.date || ''))) return tx('Choose the date of the pictures.');
    if (when === 'month' && !/^\d{4}-\d{2}$/.test(String(pref.month || ''))) return tx('Choose the month.');
  }
  return '';
}

/** Most cloud a Sentinel-2 picture may have, 0 to 100 (default 30). */
export function cloudLimit(pref) {
  const n = Number(pref?.cloud);
  return Number.isFinite(n) && pref?.cloud !== '' ? Math.max(0, Math.min(100, Math.round(n))) : 30;
}

/** The WMS parameters that pick which Sentinel-2 pictures are shown. */
export function sentinelParams(pref, { fillDays = 0 } = {}) {
  // a transparent PNG, so where a date has no picture the map below shows instead of black; and no logo on the
  // pictures (a Copernicus configuration also needs "Show logo" unticked, see the setup steps)
  const out = { MAXCC: String(cloudLimit(pref)), FORMAT: 'image/png', TRANSPARENT: 'TRUE', SHOWLOGO: 'false', WARNINGS: 'NO' }, when = pref?.when || 'latest';
  if (when === 'date' && pref.date && fillDays > 0) {
    // that day's picture, with the parts its pass did not reach taken from the newest pass before it
    const from = new Date(Date.parse(`${pref.date}T00:00:00Z`) - fillDays * 864e5).toISOString().slice(0, 10);
    out.TIME = `${from}T00:00:00Z/${pref.date}T23:59:59Z`;
    out.PRIORITY = 'mostRecent';
  } else if (when === 'date' && pref.date) out.TIME = `${pref.date}T00:00:00Z/${pref.date}T23:59:59Z`;
  else if (when === 'month' && pref.month) {
    const [y, m] = pref.month.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    out.TIME = `${pref.month}-01T00:00:00Z/${pref.month}-${pad(last)}T23:59:59Z`;
    out.PRIORITY = 'leastCC';
  } else out.PRIORITY = 'mostRecent';
  return out;
}

/** A short name for the pictures shown, for the list of backgrounds. */
function whenLabel(pref) {
  const when = pref.when || 'latest';
  if (when === 'date') return pref.date;
  if (when === 'month') return pref.month;
  return 'latest';
}

/**
 * The background entry for a choice, or null when there is none or it cannot be used.
 * @returns {{id, name, url, maxZoom, attribution, wms?: {layers: string, params?: object}} | null}
 */
export function satelliteBackground(pref, opts = {}) {
  const p = presetOf(pref);
  if (!p || p.id === 'none' || satelliteProblem(pref)) return null;
  const key = String(pref.key || '').trim();
  let url = (p.custom ? pref.url : p.url).trim().replaceAll('{key}', encodeURIComponent(key))
    .replaceAll('{mosaic}', encodeURIComponent(String(pref.mosaic || '').trim()));
  if (p.optionalKey && key) url += `${url.includes('?') ? '&' : '?'}${p.optionalKey}=${encodeURIComponent(key)}`;
  let name = (pref.name || '').trim() || (p.custom ? tx('Satellite') : p.name);
  if (p.dated && !(pref.name || '').trim()) name = tx`Sentinel-2, ${whenLabel(pref)}`;
  if (p.needsMosaic && !(pref.name || '').trim()) name = tx`Planet, ${String(pref.mosaic).trim()}`;
  const out = { id: SAT_ID, name, url, maxZoom: p.maxZoom || 19, attribution: p.attribution || '' };
  if (p.kind === 'wms') out.wms = { layers: String(pref.layers || p.layers).trim(), ...(p.dated ? { params: sentinelParams(pref, opts) } : {}) };
  return out;
}

/** The background list with the satellite source at its end (or without it). */
export function withSatellite(backgrounds, pref) {
  const rest = backgrounds.filter((b) => b.id !== SAT_ID), sat = satelliteBackground(pref);
  return sat ? [...rest, sat] : rest;
}

// ---- Sentinel-2 passes over an area --------------------------------------------------------------------------------

/**
 * The WFS address that lists Sentinel-2 L2A pictures over `bbox` (web mercator, [minX, minY, maxX, maxY])
 * taken between `from` and `to` (YYYY-MM-DD), 100 at a time from `offset`. Null when the source has no list.
 */
export function passesUrl(pref, bbox, from, to, offset = 0, type = '') {
  const p = presetOf(pref), key = String(pref?.key || '').trim();
  if (!p?.wfs || !key) return null;
  const q = new URLSearchParams({ SERVICE: 'WFS', REQUEST: 'GetFeature', TYPENAMES: type || p.wfsType || 'DSS2', OUTPUTFORMAT: 'application/json',
    SRSNAME: 'EPSG:3857', BBOX: bbox.map((v) => Math.round(v)).join(','), TIME: `${from}T00:00:00Z/${to}T23:59:59Z`,
    MAXCC: String(cloudLimit(pref)), MAXFEATURES: '100', FEATURE_OFFSET: String(offset) });
  return `${p.wfs.replace('{key}', encodeURIComponent(key))}?${q}`;
}

/** The GetCapabilities address of a source's WMS ('wms') or WFS ('wfs'), to read its layers or feature types. Null when there is none. */
export function capabilitiesUrl(pref, service = 'wms') {
  const p = presetOf(pref), key = String(pref?.key || '').trim();
  const base = service === 'wfs' ? p?.wfs : (p?.kind === 'wms' && !p.custom ? p.url : null);
  if (!base || (!key && !(p.listWithoutKey && service === 'wms'))) return null;
  return `${base.replace('{key}', encodeURIComponent(key))}?SERVICE=${service.toUpperCase()}&REQUEST=GetCapabilities`;
}

/** The layer names in a WMS GetCapabilities answer, as listed. */
export function layersFrom(xml) {
  return [...new Set([...String(xml || '').matchAll(/<Layer\b[^>]*>\s*<Name>([^<]+)<\/Name>/g)].map((m) => m[1].trim()).filter(Boolean))];
}

/** The feature type names in a WFS GetCapabilities answer. */
export function featureTypesFrom(xml) {
  return [...String(xml || '').matchAll(/<(?:wfs:)?FeatureType\b[^>]*>\s*<(?:wfs:)?Name>([^<]+)<\/(?:wfs:)?Name>/g)].map((m) => m[1].trim());
}

/** The true colour layer among `names` ('' when there is none): TRUE_COLOR, TRUE-COLOR, 1_TRUE_COLOR and the like. */
export function trueColourLayer(names) {
  const tc = (names || []).filter((n) => /TRUE[\s_-]?COLOU?R/i.test(n));
  return tc.find((n) => /^TRUE[_-]COLOU?R$/i.test(n)) || tc.find((n) => !/S1|SAR|L1C/i.test(n)) || tc[0] || '';
}

/** The words of a Sentinel Hub (OGC) error answer, without the XML around them. */
export function serviceMessage(text) {
  const t = String(text || ''), m = t.match(/<!\[CDATA\[([\s\S]*?)\]\]>/) || t.match(/<ServiceException[^>]*>([\s\S]*?)<\/ServiceException>/);
  return (m ? m[1] : t.startsWith('<') ? '' : t).replace(/\s+/g, ' ').trim().slice(0, 200);
}

/**
 * What an error answer to the list of passes means: {none: true} when the area simply has no pictures,
 * {retryType: true} when the service knows another feature type, otherwise {message} in words for the user.
 */
export function passesError(status, text, sourceName = tx('The service')) {
  const said = serviceMessage(text);
  if (/must intersect/i.test(said)) return { none: true };
  if (/TYPENAMES?=.*not found/i.test(said)) return { retryType: true, message: tx`${sourceName} does not offer the list of pictures this way (${said})` };
  if (/invalid instance id|instance.*not found/i.test(said) || status === 401 || status === 403 || (status === 404 && !said))
    return { message: tx`${sourceName} did not accept the instance id. Copy the Instance ID again from the configuration in the Sentinel Hub dashboard` };
  return { message: said ? tx`${sourceName} answered: ${said}` : tx`${sourceName} answered ${status}` };
}

/** The passes in WFS answers: one per date, with the least cloud of that date's pictures, newest first. */
export function passesFrom(features) {
  const byDate = new Map();
  for (const f of features || []) {
    const pr = f?.properties || {}, date = String(pr.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const cloud = Number.isFinite(Number(pr.cloudCoverPercentage)) ? Number(pr.cloudCoverPercentage) : null;
    const was = byDate.get(date);
    if (!was || (cloud != null && (was.cloud == null || cloud < was.cloud))) byDate.set(date, { date, cloud, time: pr.time || '' });
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** The passes grouped by month, newest month first: [{month: 'YYYY-MM', passes, clearest}]. */
export function passesByMonth(passes) {
  const out = new Map();
  for (const p of passes) {
    const m = p.date.slice(0, 7), g = out.get(m) || { month: m, passes: [] };
    g.passes.push(p);
    out.set(m, g);
  }
  return [...out.values()].map((g) => ({ ...g, clearest: g.passes.reduce((a, b) => ((b.cloud ?? 101) < (a.cloud ?? 101) ? b : a)) }));
}

// ---- Planet mosaics ------------------------------------------------------------------------------------------------

/** The Planet Basemaps API address that lists the mosaics a key may use. */
export const planetMosaicsUrl = (key, next = '') => next || `https://api.planet.com/basemaps/v1/mosaics?_page_size=250&api_key=${encodeURIComponent(String(key).trim())}`;

/** Mosaic names in one answer of the Basemaps API, newest first, and the address of the next page. */
export function planetMosaics(json) {
  const list = (json?.mosaics || []).map((m) => ({ name: m.name, from: (m.first_acquired || '').slice(0, 10), to: (m.last_acquired || '').slice(0, 10) }))
    .filter((m) => typeof m.name === 'string' && m.name);
  list.sort((a, b) => b.to.localeCompare(a.to) || a.name.localeCompare(b.name));
  return { list, next: json?._links?._next || '' };
}

/**
 * One setup step in parts for the page: plain text and links written as [label](https://…).
 * `{site}` stands for this site's address. @returns {({text: string}|{label: string, href: string})[]}
 */
export function stepParts(step, site = '') {
  const out = [], re = /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, s = String(step).replaceAll('{site}', site || tx('the address of this site'));
  let last = 0, m;
  while ((m = re.exec(s))) { if (m.index > last) out.push({ text: s.slice(last, m.index) }); out.push({ label: m[1], href: m[2] }); last = re.lastIndex; }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}
