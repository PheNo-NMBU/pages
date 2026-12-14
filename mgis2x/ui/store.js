// One small state store. Views read state and re-render; nothing else holds app state.

export function createStore(initial) {
  let state = initial;
  const subs = new Set();
  let queued = false;
  return {
    get: () => state,
    /** Merge a patch (object or function of the state) and notify once per frame. */
    set(patch) {
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
      if (!queued) {
        queued = true;
        queueMicrotask(() => { queued = false; subs.forEach((f) => f(state)); });
      }
    },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
  };
}

const PREFIX = 'mgis2x.';
/** Read a saved setting; storage can be missing or blocked, so never throw. */
export function loadPref(key, fallback) {
  try {
    const v = localStorage.getItem(PREFIX + key);
    return v === null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
export function savePref(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* private mode: settings last for this visit only */ }
}
