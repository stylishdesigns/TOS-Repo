// BATCH 1008: the mock automation's bank scans stop refusing big banks. The
// cycle pass drew its WAEC/NECO pool map from one single read and threw 413
// ("trim or split it") the moment the bank outgrew the fixed ceiling, and the
// per-subject MCQ draw carried the same 2,000-question refusal, so a grown
// bank could block the whole cycle. Both scans now walk the bank in windows
// of 1,000 with cursor pages until the pool is exhausted: every read stays
// small, no fixed ceiling can trip, and the draw's 409 shortfall check still
// tells the truth when a subject genuinely has too few published questions.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const cyc = readFileSync('src/server/mockAutomationCycle.ts', 'utf8');
ok(cyc.includes('export async function scanAllDocs(q: Query): Promise<QueryDocumentSnapshot[]>'), 'the windowed scanner is exported');
ok(cyc.includes('page = q.limit(1000)'), 'each page reads at most 1,000 documents');
ok(cyc.includes('page = page.startAfter(cursor)'), 'the walk resumes from the last document of the previous page');
ok(cyc.includes('if (snap.empty) break;'), 'an empty page ends the walk');
ok(cyc.includes('if (snap.size < 1000) break;'), 'a short page ends the walk');
ok(cyc.includes('cursor = snap.docs[snap.docs.length - 1];'), 'the cursor advances to the last document read');
ok(!cyc.includes('QB_SCAN_CAP'), 'the fixed 2,000-question scan ceiling is gone from the cycle pass');
ok(!cyc.includes('grown past the pool scan ceiling'), 'the trim-or-split refusal is gone from the pools scan');
ok(!cyc.includes('trim the bank.'), 'the per-subject trim refusal is gone from the draw');
ok(cyc.includes("const docs = await scanAllDocs(adminDb.collection(QB_QUESTIONS).where('examType', '==', 'waec_neco'));"), 'the pools scan walks the bank in pages');
ok(cyc.includes('const docs = await scanAllDocs(adminDb.collection(QB_QUESTIONS)'), 'the MCQ draw walks the subject pool in pages');
ok(cyc.includes("throw httpError(409, `Not enough published practice questions for \"${subject}\""), 'the shortfall refusal still tells the truth');
ok(cyc.includes('a page at a time so the bank may grow past any fixed read size'), 'the pools comment names the new walk');
ok(cyc.includes('the draw pulls the shared practice bank'), 'the draw comment names the shared practice bank (batch 1028)');
ok(cyc.includes("import type { Query, QueryDocumentSnapshot } from 'firebase-admin/firestore';"), 'the scanner carries its firestore types');

const routes = readFileSync('src/server/mockRoutes.ts', 'utf8');
ok(routes.includes('cyc.pickCycleMockMcq(subject, count, examKeys, dayKey)'), 'the shared freeze still rides the cycle draw');

console.log(`batch1008: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => `  FAIL: ${f}`).join('\n')); process.exit(1); }
