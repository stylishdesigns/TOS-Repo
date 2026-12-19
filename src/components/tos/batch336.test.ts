// Batch 336, piece 1: the topic-drawer fix. The Fo bulk-insert door wrote
// questions without the derived fields the topic drawers and search need
// (subject/topic keys, tokens, paths, hash), so a bank filled through it
// showed every topic drawer as empty, and the one-time backfill flag it
// stored during the recount hid the console's own backfill button forever.
// Two fixes: bulk inserts now carry the derived fields, and a new Fo
// backfill door lets the same one-time setup run again through the proxy
// the assistant already drives, in bounded chunks, derived fields only.
import { readFileSync } from 'fs';
import { join } from 'path';
process.env.FIREBASE_PROJECT_ID ||= 'tos-tests';
process.env.FIRESTORE_DATABASE_ID ||= 'tos-tests';
// Batch 337: the library helpers are pure, but the module initialises the
// admin config on import, so the chain reads them with a placeholder project
// and database and never touches Firestore.
const { enrichFields, mapKey, tokensOf } = await import('../../server/questionBankLibrary');

const root = join(import.meta.dirname, '..', '..', '..');

let pass = 0; const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };

// 1. The derived fields an insert must carry.
const item = {
  kind: 'practice', examType: 'JAMB', subject: 'Biology', topic: 'Cell Biology',
  klass: 'SS1', year: 2019, difficulty: 'easy', text: 'The organelle that controls the cell is the',
  options: ['nucleus', 'vacuole', 'ribosome', 'lysosome'], correct: 'A',
};
const got = enrichFields(item) as Record<string, unknown>;
ok(got.subjectKey === mapKey('Biology'), 'subjectKey follows the subject');
ok(got.topicKey === mapKey('Cell Biology'), 'topicKey follows the topic');
ok(Array.isArray(got.tokens) && (got.tokens as string[]).length > 0, 'search tokens are set');
ok((got.tokens as string[]).includes('organelle'), 'tokens come from the question text');
ok(Array.isArray(got.paths) && (got.paths as string[]).includes('e:jamb'), 'paths carry the exam key');
ok((got.paths as string[]).includes('y:2019'), 'paths carry the year');
ok((got.paths as string[]).includes(`s:${mapKey('Biology')}`), 'paths carry the subject key');
ok(typeof got.hash === 'string' && (got.hash as string).length === 64, 'the content hash is a sha-256 hex');

// 2. Enrichment is a pure addition: none of the caller's own fields ride back.
ok(!('subject' in got) && !('text' in got), 'enrich returns derived fields only');

// 3. Bulk inserts carry them: both the essay and MCQ write spread the enrich
// result, and the payload is built from the item being written.
const proxy = readFileSync(join(root, 'src/server/foDbProxy.ts'), 'utf8');
const insertBlock = proxy.slice(proxy.indexOf('"/api/internal/fs/qb-bulk-insert"'), proxy.indexOf('"/api/internal/fs/qb-backfill"'));
ok((insertBlock.match(/enrichFields\(/g) || []).length === 2, 'both insert branches enrich their payload');
ok(insertBlock.includes('correct: item.correct }'), 'the MCQ enrich reads the item it writes');
ok(insertBlock.includes('correct: "" }'), 'the essay enrich reads the essay it writes');

// 4. The backfill door exists, is guarded, bounded and derived-only.
ok(proxy.includes('"/api/internal/fs/qb-backfill"'), 'the qb-backfill door is registered');
const backfillBlock = proxy.slice(proxy.indexOf('"/api/internal/fs/qb-backfill"'), proxy.indexOf('"/api/internal/fs/qb-backfill"') + 3400);
ok(backfillBlock.includes('confirm !== "QB-BACKFILL"'), 'the door demands its confirm token');
ok(backfillBlock.includes('kindRaw !== "practice" && kindRaw !== "mock"'), 'the door accepts only a real bank kind');
ok(backfillBlock.includes('Math.min(Math.floor(body.maxDocs), 400)'), 'one call updates at most 400 documents');
ok(backfillBlock.includes('!d.subjectKey || !d.topicKey'), 'only questions missing derived fields are touched');
ok(backfillBlock.includes('batch.update'), 'the door writes through a batch update, never a set');
ok(backfillBlock.includes('markSetup') === false, 'the door marks setup through qbCounts directly');
ok(backfillBlock.includes('readCacheDrop("qb:")'), 'the cache is dropped so drawers read fresh');
ok(backfillBlock.includes('backfilled: true, recounted: true'), 'done marks both one-time setups set');

// 5. Chain guard.
ok(!readFileSync(join(root, 'src/server/foDbProxy.ts'), 'utf8').includes('batch338'), 'no batch 338 yet');

console.log(`batch336: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch336: checks complete`);
