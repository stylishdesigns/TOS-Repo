// Batch 1074: qb-bulk-remove gains a second, distinct confirm token,
// "REMOVE-MOCK-DRAFTS", opening a narrow lane for the never-published mock
// drafts the Fo bulk insert created by mistake (the UTME 2020 maths rows
// carry kind mock, no door edits the kind field, so they could never leave
// the mock bank). The lane takes given ids only, refuses every document
// that is not a kind-mock DRAFT (published mocks stay untouchable and
// practice rows keep needing BULK-REMOVE), hard-deletes instead of
// soft-removing so the mock bank carries no removed pile, recounts the
// mock stream, and the practice path is unchanged.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');

ok(proxy.includes('const mockLane = body.mockLane === true;'), 'the lane opens only on mockLane:true');
ok(proxy.includes('(mockLane && body.confirm === "REMOVE-MOCK-DRAFTS")'), 'the lane commits only on confirm REMOVE-MOCK-DRAFTS');
ok(proxy.includes('const recountKind = mockLane ? "mock" : "practice";'), 'the recount follows the stream the call targeted');
ok(proxy.includes('if (mockLane) {'), 'the lane classifies its ids separately from the practice path');
ok(/if \(mockLane\) \{[\s\S]{0,300}?kind !== "mock" \|\| status !== "draft"/.test(proxy), 'the lane refuses anything that is not a kind-mock draft, published mocks included');
ok(proxy.includes('if (kind !== "practice") { wrongKind.push({ id, kind }); continue; }'), 'the practice path still refuses non-practice kinds');
ok(proxy.includes('batch.delete(adminDb.collection("qbQuestions").doc(r.id))'), 'mock drafts are hard-deleted, not soft-removed');
ok(proxy.includes('status: "removed", removedAt: now, removedByUid: "fo-db-proxy", updatedAt: now'), 'practice removes still write the console removed state');
ok(proxy.includes('confirm:"REMOVE-MOCK-DRAFTS"'), 'the dry-run note names the mock token');
ok((proxy.match(/app\.post\("\/api\/internal\/fs\/qb-bulk-remove"/g) || []).length === 1, 'the door stays registered exactly once');

console.log(`batch1074: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
