// Batch 297: the Firestore read cache. Firestore reads are billable, and
// the study-material and video/short lists were re-reading Firestore on
// every open: a centre's students each re-read the same material snapshot
// (up to 400 docs), and every viewer worldwide re-read the whole TOS video,
// short and TOS-material registry. This batch adds a tiny in-process server
// cache in front of those LIST reads only: the first caller inside the TTL
// window pays the Firestore read, everyone else in that window (any portal,
// any centre) is served from memory at zero read cost. Every write route
// drops its cache prefix, so an upload or edit is live on the next open.
// Per-caller reads (a student's own record, membership checks) stay
// uncached because they differ per person.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const pass: string[] = [];
const fails: string[] = [];
function ok(label: string, cond: boolean): void {
  (cond ? pass : fails).push(label);
}

const cache = readFileSync('src/server/readCache.ts', 'utf8');
const er = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const tm = readFileSync('src/server/tosMaterialRoutes.ts', 'utf8');

// 1. The cache module itself.
ok('the read cache module exports get, set and drop', cache.includes('export function readCacheGet') && cache.includes('export function readCacheSet') && cache.includes('export function readCacheDrop'));
ok('materials lists cache for 60 seconds', cache.includes('MATERIALS_CACHE_TTL_MS = 60_000'));
ok('shared registries cache for 5 minutes', cache.includes('REGISTRY_CACHE_TTL_MS = 300_000'));
ok('expired entries are never served', cache.includes('if (Date.now() - hit.at > ttlMs)'));
ok('the store is bounded so it can never grow unbounded', cache.includes('READ_CACHE_MAX_ENTRIES'));

// 2. The materials lists share ONE cached read per centre.
ok('both materials list routes share the per-centre cache key', (er.match(/materialsCacheKey = `studyMaterials:\$\{centreId\}`/g) || []).length === 2);
ok('the raw material read happens only inside the cache fill', (er.match(/collection\('studyMaterials'\)\.where\('centreId', '==', centreId\)\.limit\(400\)\.get\(\)/g) || []).length === 2);

// 3. The shared registries are read once per TTL window, worldwide.
ok('both video list routes use one cached read', er.includes('const videos = await videoRowsCached();') && er.includes('const all = await videoRowsCached();'));
ok('both shorts list routes use one cached read', er.includes('const shorts = await shortRowsCached();') && er.includes('const all = await shortRowsCached();'));
ok('the raw video registry read survives only in the helper and the TOS write helpers', (er.match(/collection\('videoResources'\)\.get\(\)/g) || []).length === 3);
ok('the raw shorts registry read survives only in its helper', (er.match(/collection\('shortResources'\)\.get\(\)/g) || []).length === 1);
ok('the TOS material registry read is shared and cached', (tm.match(/collection\('tosMaterials'\)\.get\(\)/g) || []).length === 1 && tm.includes('const materials = [...(await tosMaterialRowsCached())]') && tm.includes('const all = await tosMaterialRowsCached();'));

// 4. Every write route drops its cache so an edit is live on the next open.
ok('material writes drop the centre snapshot (upload, edit, delete)', (er.match(/readCacheDrop\('studyMaterials:'\)/g) || []).length === 3);
ok('video writes drop the registry (add, bulk import, backfill, edit, delete)', (er.match(/readCacheDrop\('videoResources:'\)/g) || []).length === 5);
ok('short writes drop the registry (add, edit, delete)', (er.match(/readCacheDrop\('shortResources:'\)/g) || []).length === 3);
ok('TOS material writes drop the registry (upload, edit, delete)', (tm.match(/readCacheDrop\('tosMaterials:'\)/g) || []).length === 3);
ok('the examTypes seed write stays clear of the video cache', (er.match(/\n        await batch\.commit\(\);\n        readCacheDrop\('videoResources:'\);/g) || []).length === 2);

// 5. Per-caller reads stay uncached.
ok("the per-caller student lookup stays a direct read", er.includes("collection('students').where('uid', '==', caller.uid).limit(20).get()"));

// 6. Chain placement: batch 297 is the newest test in the chain.
ok('no batch number beyond 310 exists yet', !Array.from({ length: 24 }, (_, i) => 311 + i).some((n) => {
  const f = join('src/components/tos', `batch${n}.test.ts`);
  return existsSync(f) && readFileSync(f, 'utf8').includes(`batch${n}`);
}));
ok('batch310 is the newest chain file', existsSync('src/components/tos/batch310.test.ts') && !existsSync('src/components/tos/batch311.test.ts'));

if (fails.length) { console.error(`batch297: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch297: ${pass.length} passed`);
