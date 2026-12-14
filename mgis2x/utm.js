// UTM -> WGS 84 longitude/latitude (Krüger series, sub-millimetre inside a zone).
// ETRS89 (EPSG 258xx) and WGS 84 (EPSG 326xx / 327xx) share the ellipsoid to within
// a tenth of a millimetre, and differ by well under a metre in position: fine for maps.

const A = 6378137, F = 1 / 298.257223563, K0 = 0.9996, E0 = 500000, N0_SOUTH = 10000000;
const N = F / (2 - F);
const A_BAR = (A / (1 + N)) * (1 + N * N / 4 + N ** 4 / 64);
const BETA = [N / 2 - 2 * N * N / 3 + 37 * N ** 3 / 96, N * N / 48 + N ** 3 / 15, 17 * N ** 3 / 480];
const DELTA = [2 * N - 2 * N * N / 3 - 2 * N ** 3, 7 * N * N / 3 - 8 * N ** 3 / 5, 56 * N ** 3 / 15];
const ALPHA = [N / 2 - 2 * N * N / 3 + 5 * N ** 3 / 16, 13 * N * N / 48 - 3 * N ** 3 / 5, 61 * N ** 3 / 240];

/**
 * What an EPSG code means for this app.
 * @returns {{kind: 'utm', zone: number, south: boolean, name: string} | {kind: 'lonlat', name: string} | null}
 */
export function epsgInfo(epsg) {
  if (epsg === 4326 || epsg === 4258) return { kind: 'lonlat', name: epsg === 4326 ? 'WGS 84' : 'ETRS89' };
  if (epsg >= 32601 && epsg <= 32660) return { kind: 'utm', zone: epsg - 32600, south: false, name: `WGS 84 / UTM zone ${epsg - 32600}N` };
  if (epsg >= 32701 && epsg <= 32760) return { kind: 'utm', zone: epsg - 32700, south: true, name: `WGS 84 / UTM zone ${epsg - 32700}S` };
  if (epsg >= 25828 && epsg <= 25838) return { kind: 'utm', zone: epsg - 25800, south: false, name: `ETRS89 / UTM zone ${epsg - 25800}N` };
  return null;
}

/** UTM easting/northing -> [longitude, latitude] in degrees. */
export function utmToLonLat(x, y, zone, south = false) {
  const xi = (y - (south ? N0_SOUTH : 0)) / (K0 * A_BAR);
  const eta = (x - E0) / (K0 * A_BAR);
  let xi1 = xi, eta1 = eta;
  BETA.forEach((b, i) => {
    const j = 2 * (i + 1);
    xi1 -= b * Math.sin(j * xi) * Math.cosh(j * eta);
    eta1 -= b * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  let phi = chi;
  DELTA.forEach((d, i) => { phi += d * Math.sin(2 * (i + 1) * chi); });
  const lam = Math.atan2(Math.sinh(eta1), Math.cos(xi1));
  return [(zone * 6 - 183) + lam * 180 / Math.PI, phi * 180 / Math.PI];
}

/** [longitude, latitude] in degrees -> UTM [easting, northing] (used to check the inverse). */
export function lonLatToUtm(lon, lat, zone, south = false) {
  const phi = lat * Math.PI / 180, lam = (lon - (zone * 6 - 183)) * Math.PI / 180;
  const e = 2 * Math.sqrt(N) / (1 + N);
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
  const xi1 = Math.atan2(t, Math.cos(lam)), eta1 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let xi = xi1, eta = eta1;
  ALPHA.forEach((a, i) => {
    const j = 2 * (i + 1);
    xi += a * Math.sin(j * xi1) * Math.cosh(j * eta1);
    eta += a * Math.cos(j * xi1) * Math.sinh(j * eta1);
  });
  return [E0 + K0 * A_BAR * eta, (south ? N0_SOUTH : 0) + K0 * A_BAR * xi];
}

/**
 * Point scale factor of the projection at a UTM position: grid distance / ground distance.
 * 0.9996 on the central meridian, 1 about 180 km from it, larger further out.
 */
export function utmScaleFactor(x, y, zone, south = false) {
  const [lon, lat] = utmToLonLat(x, y, zone, south);
  const phi = lat * Math.PI / 180, lam = (lon - (zone * 6 - 183)) * Math.PI / 180;
  const e = 2 * Math.sqrt(N) / (1 + N);
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
  const xi1 = Math.atan2(t, Math.cos(lam)), eta1 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let sigma = 1, tau = 0;
  ALPHA.forEach((a, i) => {
    const j = 2 * (i + 1);
    sigma += j * a * Math.cos(j * xi1) * Math.cosh(j * eta1);
    tau += j * a * Math.sin(j * xi1) * Math.sinh(j * eta1);
  });
  const q = ((1 - N) / (1 + N)) * Math.tan(phi);
  return K0 * (A_BAR / A) * Math.sqrt((1 + q * q) * (sigma * sigma + tau * tau) / (t * t + Math.cos(lam) ** 2));
}

/**
 * A function turning project coordinates into [lon, lat], or null when the EPSG is not supported.
 * @param {number|null} epsg
 */
export function toLonLat(epsg) {
  const info = epsgInfo(epsg);
  if (!info) return null;
  if (info.kind === 'lonlat') return (x, y) => [x, y];
  return (x, y) => utmToLonLat(x, y, info.zone, info.south);
}

/** Do these project coordinates look like they belong to this EPSG? (catches a wrong choice early) */
export function coordsFit(epsg, x, y) {
  const info = epsgInfo(epsg);
  if (!info || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (info.kind === 'lonlat') return Math.abs(x) <= 180 && Math.abs(y) <= 90;
  return x > 100000 && x < 900000 && y >= 0 && y < 10000000;
}
