// Keys of satellite sources shared with everyone who opens the same workspace (its file, backup or shared folder).
// They are written into the workspace only sealed: AES-GCM with a key made from a team passphrase (PBKDF2,
// SHA-256). Without the passphrase the sealed text is of no use to whoever finds the file. Each browser asks for
// the passphrase once and keeps only the key made from it, as a CryptoKey that cannot be read out (IndexedDB);
// the passphrase itself is never kept. The opened keys stay in memory and are never shown on the page.
//
// What this cannot do: a browser that shows a source's pictures sends the key to that source, so someone who has
// the passphrase can find the key in the browser's network tools. Limit each key at its source where the source
// allows it (Mapbox URL restrictions, MapTiler allowed origins, Esri referrers).

import { tx } from '../mgis2x/i18n.js';

export const SEALED_VERSION = 1;
export const ITERATIONS = 310000;
export const MIN_PASSPHRASE = 10;
const enc = new TextEncoder(), dec = new TextDecoder();

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0));
const subtle = () => globalThis.crypto?.subtle;

/** What is wrong with a new passphrase, in words; '' when it can be used. */
export function passphraseProblem(pass, again) {
  const p = String(pass || '');
  if (p.length < MIN_PASSPHRASE) return tx`The passphrase needs at least ${MIN_PASSPHRASE} characters. A few words in a row are easy to remember.`;
  if (again !== undefined && p !== again) return tx('The two passphrases are not the same.');
  return '';
}

/** A new salt, as text for the workspace. */
export const newSalt = () => b64(globalThis.crypto.getRandomValues(new Uint8Array(16)));

/** The key made from the passphrase and the workspace's salt. It can seal and open, but cannot be read out. */
export async function teamKeyFrom(pass, salt, iterations = ITERATIONS) {
  const base = await subtle().importKey('raw', enc.encode(String(pass)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', salt: unb64(salt), iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/**
 * The keys sealed for the workspace: {v, salt, iter, iv, data}. `keys` is {sourceId: {key}}.
 * A new iv every time; the salt stays the workspace's, so the passphrase does not change.
 */
export async function sealKeys(keys, cryptoKey, salt, iterations = ITERATIONS) {
  const clean = {};
  for (const [id, k] of Object.entries(keys || {})) if (k && String(k.key || '').trim()) clean[id] = { key: String(k.key).trim() };
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const data = await subtle().encrypt({ name: 'AES-GCM', iv }, cryptoKey, enc.encode(JSON.stringify(clean)));
  return { v: SEALED_VERSION, salt, iter: iterations, iv: b64(iv), data: b64(data) };
}

/** The keys in a sealed record, or null when the key does not open it (a wrong passphrase). */
export async function openKeys(sealed, cryptoKey) {
  if (!isSealed(sealed)) return null;
  try {
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv) }, cryptoKey, unb64(sealed.data));
    const keys = JSON.parse(dec.decode(plain));
    return keys && typeof keys === 'object' ? keys : null;
  } catch {
    return null;
  }
}

/** True for a sealed record this version can read. */
export const isSealed = (x) => !!x && x.v === SEALED_VERSION && typeof x.salt === 'string' && typeof x.iv === 'string' && typeof x.data === 'string' && Number(x.iter) > 0;

/** The ids of the sources a sealed record has keys for cannot be read without opening it; this lists those of opened keys. */
export const sharedSources = (keys) => Object.keys(keys || {}).filter((id) => String(keys[id]?.key || '').trim());
