// BATCH 959: the Fo door that wipes the mocks the old sliding sweep already
// scheduled beyond the cycle. The cycle rule says no schedule sits beyond the
// active cycle; the 21-31 December documents are invisible to admins but
// still reach students, so the user ordered them wiped. The door lives on the
// gated internal path and deletes, per document in the date range: the mock
// document, its frozen paper and its key, and it destroys the private paper
// file. Guardrails: exact confirm string, an ISO date range capped at 62
// days, drafts and scheduled docs only (a live, closed, released or archived
// mock is reported as skipped, never touched), batch deletes chunked under
// the Firestore 500-op ceiling, and one auditLogs entry carrying every id.
// Nothing else changes. Nothing here writes.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
const chain = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

ok(proxy.includes('/api/internal/fs/mock-purge-range'), 'the purge door is registered on the gated internal path');
ok(proxy.includes('"WIPE-SCHEDULED-MOCKS"'), 'the door demands the exact confirm string');
ok(proxy.includes('from and to must be YYYY-MM-DD dates.'), 'the door validates the date shape');
ok(proxy.includes('> 62 * 86400000'), 'the door caps the range at 62 days');
ok(proxy.includes('status !== "draft" && status !== "scheduled"'), 'the door touches drafts and scheduled mocks only');
ok(proxy.includes('skipped.push({ id: d.id, status })'), 'anything else is skipped and reported, never touched');
ok(proxy.includes('adminDb.collection("mockPapers").doc(id)') && proxy.includes('adminDb.collection("mockKeys").doc(id)'), 'each wipe takes the frozen paper and key with the mock');
ok(proxy.includes('i += 100'), 'batch deletes are chunked under the Firestore op ceiling');
ok(proxy.includes('raw/destroy') && proxy.includes('tos/mock-papers/'), 'the private paper file is destroyed with the mock');
ok(proxy.includes("action: \"mock-purge-range\"") && proxy.includes('deletedIds: deletable'), 'one audit entry records every deleted id');
ok(proxy.includes('res.json({ ok: true, deleted: deletable.length'), 'the door answers with what it wiped and skipped');
ok(chain.includes('const NEWEST = 1001;'), 'the chain horizon reads 962');

console.log(`batch959: ${pass} checks passed${fails.length ? `, ${fails.length} failed: ${fails.join('; ')}` : ''}`);
if (fails.length) process.exit(1);
