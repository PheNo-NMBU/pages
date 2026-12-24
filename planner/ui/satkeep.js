// Kept Sentinel-2 pictures (satstore.js has the logic): the areas, fetching the pictures of their seasons once,
// and the newer ones each time the planner opens. Only Sentinel Hub sources (Copernicus, Planet's Sentinel Hub)
// can fetch; what is kept shows without them, and without a network.
import { tx } from '../../mgis2x/i18n.js';
import { loadPref, savePref } from '../../mgis2x/ui/store.js';
import { SAT_PRESETS, satelliteBackground } from '../satellite.js';
import { clearNoData, dropArea, dropDate, getPicture, keptAt, missingPasses, newestKept, overCap, pictureUrl, putPicture, seasonSpans } from '../satstore.js';

const PREF = 'satAreas';
const AT_ONCE = 2;

/** A transparent PNG from the service made smaller: WebP keeps the see-through parts; where the browser cannot write WebP the PNG stays. */
async function smaller(blob) {
  try {
    if (typeof OffscreenCanvas === 'undefined') return blob;
    const bmp = await createImageBitmap(blob), cv = new OffscreenCanvas(bmp.width, bmp.height);
    cv.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close?.();
    const out = await cv.convertToBlob({ type: 'image/webp', quality: 0.85 });
    return out.type === 'image/webp' && out.size < blob.size ? out : blob;
  } catch (ex) {
    console.warn('A kept picture stays PNG', ex);
    return blob;
  }
}

/** A picture kept by an older version (JPEG, black where there was no data) with the black parts see-through. */
async function withoutBlack(file) {
  try {
    const bmp = await createImageBitmap(file), cv = new OffscreenCanvas(bmp.width, bmp.height), c = cv.getContext('2d');
    c.drawImage(bmp, 0, 0);
    bmp.close?.();
    const img = c.getImageData(0, 0, cv.width, cv.height);
    if (!clearNoData(img.data)) return file;
    c.putImageData(img, 0, 0);
    return await cv.convertToBlob({ type: 'image/png' });
  } catch (ex) {
    console.warn('An older kept picture is shown as it is', ex);
    return file;
  }
}

export function setupSatKeep({ satPref, fetchPasses, onChange = () => {} }) {
  let areas = loadPref(PREF, []);
  if (!Array.isArray(areas)) areas = [];
  const running = new Map();      // area id -> {done, total, note}
  const urls = new Map();         // `${id}|${date}|${layer}` -> object URL

  const save = () => { savePref(PREF, areas); onChange(); };
  const find = (id) => areas.find((a) => a.id === id);

  /** The source to fetch with, or null with the reason. */
  function source() {
    const p = satPref(), preset = SAT_PRESETS.find((x) => x.id === p.preset);
    if (!preset?.dated || !String(p.key || '').trim()) return { why: tx('Choose Copernicus Sentinel-2 under Settings, Satellite imagery, and paste its instance id.') };
    const bg = satelliteBackground({ ...p, when: 'latest' });
    if (!bg?.wms) return { why: tx('The satellite source is not complete. Open Settings, Satellite imagery.') };
    return { pref: p, wmsUrl: bg.url };
  }

  function add(area) { areas = [...areas, area]; save(); return area; }

  async function remove(id) {
    running.delete(id);
    for (const [k, u] of urls) if (k.startsWith(`${id}|`)) { URL.revokeObjectURL(u); urls.delete(k); }
    areas = areas.filter((a) => a.id !== id);
    save();
    await dropArea(id);
  }

  /**
   * Fetch what the area is missing. The first time: every season. Later: from a little before the newest kept
   * date (Copernicus adds pictures a few days late) to today.
   */
  async function update(id, today = new Date()) {
    const a0 = find(id);
    if (!a0 || running.has(id)) return;
    const src = source();
    if (!src.pref) { running.set(id, { done: 0, total: 0, note: src.why }); onChange(); running.delete(id); return { error: src.why }; }
    const state = { done: 0, total: 0, note: tx('Looking for pictures…') };
    running.set(id, state); onChange();
    try {
      const iso = (t) => t.toISOString().slice(0, 10), since = a0.checked ? iso(new Date(Date.parse(a0.checked) - 20 * 864e5)) : '';
      const spans = seasonSpans(a0.fromYear, a0.months, today).map((s) => (since && s.to < since ? null : { from: since && s.from < since ? since : s.from, to: s.to })).filter(Boolean);
      let passes = [];
      for (const s of spans) passes = passes.concat(await fetchPasses({ ...src.pref, cloud: a0.cloud }, a0.bbox, s.from, s.to));
      const todo = missingPasses(a0, passes);
      state.total = todo.length; state.note = todo.length ? '' : tx('Nothing new.'); onChange();
      let failed = 0, networkGone = null;
      const one = async (p) => {
        const a = find(id);
        if (!a || networkGone) return;
        let bytes = 0;
        try {
          for (const layer of a.layers) {
            const res = await fetch(pictureUrl(src.wmsUrl, a, p.date, layer));
            const type = res.headers.get('content-type') || '';
            if (!res.ok || !type.startsWith('image/')) throw Object.assign(new Error(tx`answered ${res.status}`), { refused: true });
            const blob = await smaller(await res.blob());
            await putPicture(id, p.date, layer, blob);
            bytes += blob.size;
          }
          a.dates = { ...a.dates, [p.date]: { cloud: p.cloud, bytes, layers: [...a.layers], clear: true } };
        } catch (ex) {
          if (ex.refused) { failed++; a.failed = [...new Set([...(a.failed || []), p.date])]; }
          else networkGone = ex;      // no answer: stop, and try again next time
        }
        state.done++;
        save();
      };
      const queue = [...todo];
      await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length && !networkGone) await one(queue.shift()); }));
      const a = find(id);
      if (!a) return;
      for (const date of overCap(a)) {
        await dropDate(id, date, a.dates[date]?.layers || a.layers);
        const { [date]: _, ...rest } = a.dates;
        a.dates = rest;
      }
      if (networkGone) throw networkGone;
      a.checked = iso(today);
      state.note = tx`${state.done - failed} new${failed ? tx`, ${failed} refused by the service` : ''}.`;
      save();
      return { added: state.done - failed, failed };
    } catch (ex) {
      state.note = tx`Stopped: ${ex.message || tx('no answer')}. What was fetched is kept; the rest is fetched next time.`;
      return { error: state.note };
    } finally {
      running.delete(id);
      onChange();
      const a = find(id);
      if (a) a.lastNote = state.note;
      savePref(PREF, areas);
    }
  }

  /** Fetch every picture of an area again, for example after the logo was turned off in the configuration. */
  async function refetch(id) {
    const a = find(id);
    if (!a || running.has(id)) return;
    for (const date of Object.keys(a.dates || {})) await dropDate(id, date, a.dates[date]?.layers || a.layers);
    for (const [k, u] of urls) if (k.startsWith(`${id}|`)) { URL.revokeObjectURL(u); urls.delete(k); }
    Object.assign(a, { dates: {}, failed: [], checked: '' });
    save();
    return update(id);
  }

  /** Fetch the newer pictures of every area not checked today. */
  async function updateAll(today = new Date()) {
    const day = today.toISOString().slice(0, 10), out = [];
    if (!source().pref) return out;
    for (const a of areas) if (a.checked !== day) out.push({ area: a, ...(await update(a.id, today)) });
    return out;
  }

  /** The kept picture to show at a date for each area, as {key, url, extent} for the map. */
  async function shownAt(date, layer = '') {
    const out = [];
    for (const k of keptAt(areas, date)) {
      const l = layer && k.area.layers.includes(layer) ? layer : k.area.layers[0], key = `${k.area.id}|${k.date}|${l}`;
      if (!urls.has(key)) {
        const file = await getPicture(k.area.id, k.date, l);
        if (!file) continue;
        urls.set(key, URL.createObjectURL(k.area.dates[k.date]?.clear ? file : await withoutBlack(file)));
      }
      out.push({ key, url: urls.get(key), extent: k.area.bbox, date: k.date, cloud: k.cloud, area: k.area.name });
    }
    return out;
  }

  return { areas: () => areas, add, remove, update, refetch, updateAll, shownAt, progress: (id) => running.get(id) || null, source, newestKept };
}
