// Coordinate systems on the map. The map is drawn in one UTM zone; everything else is
// converted to it. Uses the same projection code as MGIS2X Manager web (../mgis2x/utm.js).
// Needs the global `ol` (vendor/ol.js).

import { tx } from '../mgis2x/i18n.js';
import { epsgInfo, lonLatToUtm, utmToLonLat } from '../mgis2x/utm.js';

export const ZONE_CHOICES = [25832, 25833, 25835, 32632, 32633];
const utmRegistered = new Map();   // epsg -> {toLL, fromLL}

export const projCode = (epsg) => `EPSG:${epsg}`;

/** 'ETRS89' or 'WGS 84' (the two are drawn as equal; a mix is shown as a warning). */
export function datumOf(epsg) {
  if ((epsg >= 25828 && epsg <= 25838) || epsg === 4258) return 'ETRS89';
  if (epsg === 4326 || epsg === 3857 || (epsg >= 32601 && epsg <= 32760)) return 'WGS 84';
  return '';
}

/** Name of the conversion applied when data in `from` is drawn on a map in `to`. */
export function conversionName(from, to) {
  if (from === to) return 'none';
  const a = epsgInfo(from), b = epsgInfo(to);
  if (!a || !b) return 'unknown';
  const base = a.kind === 'lonlat' ? 'lonlat-utm/1' : (a.zone === b.zone && a.south === b.south ? 'none' : 'utm-zone/1');
  return datumOf(from) && datumOf(to) && datumOf(from) !== datumOf(to) ? (base === 'none' ? 'datum-equal/1' : `${base} + datum-equal/1`) : base;
}

/** The UTM zone that fits a longitude / latitude, as an EPSG code (ETRS89 in Europe, else WGS 84). */
export function zoneFor(lon, lat) {
  const zone = Math.max(1, Math.min(60, Math.floor((lon + 180) / 6) + 1));
  if (lat >= 0 && zone >= 28 && zone <= 38 && lon > -16 && lon < 40 && lat > 34) return 25800 + zone;
  return (lat >= 0 ? 32600 : 32700) + zone;
}

/**
 * Make sure the map library knows this coordinate system. @returns the code string, or null when unsupported.
 */
export function ensureProjection(epsg) {
  if (epsg === 4326 || epsg === 3857) return projCode(epsg);
  const info = epsgInfo(epsg);
  if (!info) return null;
  const code = projCode(epsg);
  if (info.kind === 'lonlat') {
    if (!ol.proj.get(code)) {
      const p = new ol.proj.Projection({ code, units: 'degrees', extent: [-180, -90, 180, 90], global: true });
      ol.proj.addProjection(p);
      ol.proj.addEquivalentProjections([ol.proj.get('EPSG:4326'), p]);
    }
    return code;
  }
  if (utmRegistered.has(epsg)) return code;
  const toLL = (c) => utmToLonLat(c[0], c[1], info.zone, info.south);
  const fromLL = (c) => lonLatToUtm(c[0], c[1], info.zone, info.south);
  const lon0 = info.zone * 6 - 183;
  const p = new ol.proj.Projection({
    code, units: 'm',
    extent: [-2500000, info.south ? 0 : -1000000, 3500000, info.south ? 10000000 : 9900000],
    worldExtent: [lon0 - 30, info.south ? -84 : -8, lon0 + 30, info.south ? 8 : 84],
  });
  ol.proj.addProjection(p);
  ol.proj.addCoordinateTransforms('EPSG:4326', p, fromLL, toLL);
  ol.proj.addCoordinateTransforms('EPSG:3857', p, (c) => fromLL(ol.proj.toLonLat(c)), (c) => ol.proj.fromLonLat(toLL(c)));
  if (ol.proj.get('EPSG:4258')) ol.proj.addCoordinateTransforms('EPSG:4258', p, fromLL, toLL);
  for (const [other, t] of utmRegistered) {
    ol.proj.addCoordinateTransforms(projCode(other), p, (c) => fromLL(t.toLL(c)), (c) => t.fromLL(toLL(c)));
  }
  utmRegistered.set(epsg, { toLL, fromLL });
  return code;
}

/** A function [x, y] -> [x, y] from one system to another (identity when they are the same). */
export function transformer(from, to) {
  if (from === to) return (c) => c;
  const a = ensureProjection(from), b = ensureProjection(to);
  if (!a || !b) return null;
  return ol.proj.getTransform(a, b);
}

export const zoneName = (epsg) => epsgInfo(epsg)?.name || (epsg ? `EPSG ${epsg}` : tx('not set'));
