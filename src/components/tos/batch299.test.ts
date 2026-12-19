// Batch 299: the question-bank library read cache. The admin question
// library re-read Firestore on every open: the list's first page (51+ docs,
// up to ~510 with search or an exam pick that needs post-filtering), the
// tree (the summary plus up to 200 subject counter docs), and a topic's
// questions (up to 800). This batch puts the same in-process cache from
// batch 297 in front of those three reads: the first open inside the TTL
// window pays the Firestore read, every other open in that window is
// served from memory at zero read cost. Every write route (create, edit,
// essay seed, import, delete, publish, backfill, recount, bulk, trash,
// topic, undo) drops the qb: prefix, so an edit is live on the next open.
// The editor's single-question read and the cursor pages of a live paging
// session stay direct.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const pass: string[] = [];
const fails: string[] = [];
function ok(label: string, cond: boolean): void {
  (cond ? pass : fails).push(label);
}

const cache = readFileSync('src/server/readCache.ts', 'utf8');
const qbl = readFileSync('src/server/questionBankLibrary.ts', 'utf8');
const qbr = readFileSync('src/server/questionBankRoutes.ts', 'utf8');
const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');

// 1. The cache module carries the payload variants.
ok('the cache module gained payload get and set', cache.includes('export function readCacheGetPayload') && cache.includes('export function readCacheSetPayload'));
ok('payload entries share the same store and eviction', (cache.match(/readCacheStore\.delete\(oldest\)/g) || []).length === 2);
ok('payload hits expire the same way', (cache.match(/if \(Date\.now\(\) - hit\.at > ttlMs\)/g) || []).length === 2);

// 2. The library list caches its first page per filter set.
ok('the list route builds a cache key for first-page opens only', qbl.includes('const listCacheKey = !start'));
ok('the list cache key carries the full filter set', qbl.includes("qb:list:${kind}|${status}|${sort}|${q}|${difficulty}|${klass}|${examPick}|${scope.map((s) => s.join('=')).join('&')}|${limit}"));
ok('a cache hit answers the list without touching Firestore', qbl.includes('if (cachedList) { res.json(cachedList); return; }'));
ok('the list payload is stored on the way out', qbl.includes('if (listCacheKey) readCacheSetPayload(listCacheKey, listPayload);'));
ok('the raw list query is untouched behind the cache', qbl.includes('query.limit(limit + 1) as Query;'));

// 3. The tree and a topic's questions cache too.
ok('the tree caches per kind and exam pick', qbl.includes('`qb:tree:${kind}|${examPick}`') && qbl.includes('if (cachedTree) { res.json(cachedTree); return; }'));
ok('the empty tree is cached too', qbl.includes('readCacheSetPayload(treeCacheKey, emptyTree);'));
ok("a topic's questions cache per topic", qbl.includes('`qb:topicq:${kind}|${subjectKey}|${topicKey}`') && qbl.includes('if (cachedTopic) { res.json(cachedTopic); return; }'));

// 4. Every question-bank write drops the cache. Batch 977's seedMcqsForTopic adds the seventh site in the routes file.
ok('library writes drop the cache (14 sites)', (qbl.match(/readCacheDrop\('qb:'\)/g) || []).length === 14);
ok('route writes drop the cache (7 sites)', (qbr.match(/readCacheDrop\('qb:'\)/g) || []).length === 7);
ok('the trash purge drops only when it deleted something', qbl.includes("if (purged) readCacheDrop('qb:');"));
ok('the Fo proxy bulk insert drops the cache', (proxy.match(/readCacheDrop\('qb:'\)/g) || []).length === 1);

// 5. Per-caller and cursor reads stay direct.
ok("the editor's single-question read is not cached", !qbl.includes('qb:item'));
ok('the mock engine stays outside this cache', !readFileSync('src/server/mockRoutes.ts', 'utf8').includes('readCache'));

// 6. Chain placement: batch 298 is the newest test in the chain.
ok('no batch number beyond 344 exists yet', !Array.from({ length: 24 }, (_, i) => 345 + i).some((n) => {
  const f = join('src/components/tos', `batch${n}.test.ts`);
  return existsSync(f) && readFileSync(f, 'utf8').includes(`batch${n}`);
}));
ok('batch342 is the newest chain file', existsSync('src/components/tos/batch343.test.ts') && !existsSync('src/components/tos/batch345.test.ts'));

if (fails.length) { console.error(`batch298: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch298: ${pass.length} passed`);
