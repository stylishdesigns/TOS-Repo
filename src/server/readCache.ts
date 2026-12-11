// Batch 297: the server read cache. Firestore reads are billable, and the
// study-material and video/short lists were re-reading Firestore on every
// open: a centre's students each re-read the same material snapshot, and
// every viewer worldwide re-read the whole TOS video/short registry. This
// tiny in-process cache sits in front of those LIST reads only. The first
// request inside the TTL window pays the Firestore read; every other caller
// in that window (any portal, any centre, for the shared registries) is
// served from memory at zero read cost. Every write route drops its cache
// prefix, so an upload or edit is live on the next open at the latest, and
// per-caller reads (a student's own record, membership checks) stay
// uncached because they differ per person.
export const MATERIALS_CACHE_TTL_MS = 60_000;
export const REGISTRY_CACHE_TTL_MS = 300_000;

const READ_CACHE_MAX_ENTRIES = 400;

type ReadCacheEntry = { at: number; value: Record<string, any>[] };

const readCacheStore = new Map<string, ReadCacheEntry>();

export function readCacheGet(key: string, ttlMs: number): Record<string, any>[] | null {
  const hit = readCacheStore.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > ttlMs) {
    readCacheStore.delete(key);
    return null;
  }
  return hit.value;
}

export function readCacheSet(key: string, rows: Record<string, any>[]): void {
  readCacheStore.set(key, { at: Date.now(), value: rows });
  while (readCacheStore.size > READ_CACHE_MAX_ENTRIES) {
    const oldest = readCacheStore.keys().next().value;
    if (oldest === undefined) break;
    readCacheStore.delete(oldest);
  }
}

export function readCacheDrop(prefix: string): void {
  for (const key of Array.from(readCacheStore.keys())) {
    if (key.startsWith(prefix)) readCacheStore.delete(key);
  }
}

// Single-payload variants (batch 299): same store, same eviction, but the
// cached value is one response object instead of a row array. The question
// bank's library responses (the list page, the tree, a topic's questions)
// are whole objects, so they store as a one-element array and come back
// untouched on a hit.
export function readCacheGetPayload(key: string, ttlMs: number): Record<string, any> | null {
  const hit = readCacheStore.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > ttlMs) {
    readCacheStore.delete(key);
    return null;
  }
  return hit.value[0];
}

export function readCacheSetPayload(key: string, value: Record<string, any>): void {
  readCacheStore.set(key, { at: Date.now(), value: [value] });
  while (readCacheStore.size > READ_CACHE_MAX_ENTRIES) {
    const oldest = readCacheStore.keys().next().value;
    if (oldest === undefined) break;
    readCacheStore.delete(oldest);
  }
}
