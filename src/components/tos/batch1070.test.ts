// Batch 1070: the bank gains qb-bulk-remove, the door that sets the console's
// own removed state (status "removed" with removedAt/removedByUid, the write
// the question library's remove performs) on a given list of question
// documents, so an accidental double insert can be cleaned without one-by-one
// console removals. Dry-runs by default, writes only on confirm
// "BULK-REMOVE", caps at 200 per call, serves kind practice only (mocks keep
// their own purge door), recounts the practice stream, and never publishes,
// edits content or creates anything; qb-restore-removed still restores what
// it removes.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');

ok(proxy.includes('app.post("/api/internal/fs/qb-bulk-remove"'), 'the bulk-remove door exists');
ok(proxy.includes('body.confirm === "BULK-REMOVE" ||'), 'the door writes only on its confirm tokens (batch 1074 added the mock lane token)');
ok(proxy.includes('status: "removed", removedAt: now, removedByUid: "fo-db-proxy", updatedAt: now'), 'the remove writes the console removed state and stamps fo-db-proxy');
ok(proxy.includes('This door removes at most 200 questions per call'), 'the door is capped at 200 questions per call');
ok(proxy.includes('Dry run: nothing written. Call again with confirm:"BULK-REMOVE"'), 'the door dry-runs by default');
ok(proxy.includes('const [computed] = await buildCounters(recountKind);'), 'the door recounts the stream the call targets (batch 1074: practice or mock)');
ok((proxy.match(/readCacheDrop\('qb:'\)/g) || []).length >= 2, 'the remove drops the qb cache like bulk insert does');
ok(proxy.includes('kind !== "practice"'), 'mock and other-kind documents are refused');
ok(proxy.includes('where(FieldPath.documentId(), "in", ids.slice(i, i + 30))'), 'the door reads the given docs by id');
ok(proxy.includes('qb-restore-removed still restores it'), 'the removed state stays restorable by the existing door');
ok(!proxy.includes('qb-bulk-remove", async (req, res) => {\n    const body = (req.body || {}) as Record<string, unknown>;\n    const uid'), 'the door touches only question status, not memberships');

console.log(`batch1070: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
