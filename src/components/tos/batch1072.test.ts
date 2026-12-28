// Batch 1072: the two heaviest everyday read paths stop touching the
// questionBank collection. The TOS console library list serves its published
// tab (and an all tab with nothing outside the published file) straight from
// the published bank file, the same source the student side reads, and the
// student offline warm-up seeds from that file first, falling back to the
// per-subject Firestore seeding only when the file is unavailable. The
// publish writes row timestamps so the updated sort can come from the file.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const lib = readFileSync('src/server/questionBankLibrary.ts', 'utf8');
const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
const warm = readFileSync('src/lib/offlineWarmup.ts', 'utf8');
const loader = readFileSync('src/lib/bankLoader.ts', 'utf8');

ok(loader.includes('export async function loadPublicBankQuestions('), 'the bank loader is exported for the warm-up');
ok(warm.includes("import { loadPublicBankQuestions } from './bankLoader';"), 'the warm-up imports the bank loader');
ok(warm.includes('if (bank && bank.length > 0) return;'), 'a device holding the published file skips the Firestore seeding entirely');
ok(warm.includes('when the file is unavailable'), 'the Firestore seeding stays as the offline fallback');
ok(warm.includes('getDocsFromServer'), 'the fallback still seeds the per-subject cache');

ok(lib.includes('async function loadPublishedBankRows('), 'the published-file loader exists');
ok(lib.includes('async function tryListFromPublishedFile('), 'the file-served list path exists');
ok(lib.includes("if (a.kind !== 'practice') return null;"), 'the file path serves practice only');
ok(lib.includes("if (a.status !== 'published' && a.status !== 'all') return null;"), 'draft, removed and changed tabs keep the Firestore scan');
ok(lib.includes("a.scope.some(([k]) => k === 'batchId')"), 'a batchId scope keeps the Firestore scan');
ok(lib.includes("base.where('status', '==', 'draft').count().get()"), 'the all tab checks live draft and removed counts, not a stale summary');
ok(lib.includes("!matched.every((r) => r.updatedAt)) return null;"), 'a sort or search needing timestamps falls back until the file carries them');
ok(lib.includes('const fromFile = await tryListFromPublishedFile('), 'the list route tries the file path first');
ok(lib.includes('if (listCacheKey) readCacheSetPayload(listCacheKey, fromFile);'), 'file-served pages share the list cache');
ok(lib.includes("typeof decoded.fv === 'number' && typeof decoded.off === 'number'"), 'the file cursor shape decodes');
ok(lib.includes("typeof start.i === 'string') page = page.startAfter"), 'the Firestore walk anchors only on a Firestore-shaped cursor');
ok(lib.includes('status: \'published\','), 'file rows report the published status');
ok(lib.includes('currentVersion: meta.currentVersion,'), 'the file payload carries the same meta block');

ok(proxy.includes('row.updatedAt = String(d.updatedAt).replace(/[^0-9]/g, "").slice(0, 12);'), 'the publish writes a compact updatedAt into the file rows (batch 1073 slimmed the stamps)');
ok(!proxy.includes('row.createdAt'), 'createdAt no longer rides the file rows (batch 1073)');

console.log(`batch1072: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
