import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));

const ok = (cond: unknown, msg: string) => {
  if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; }
};

const root = join(here, '..', '..', '..');
const src = (p: string) => readFileSync(join(root, 'src', p), 'utf8');

// Batch 326: two fixes. (1) The branch-creation grant reached only the TOS
// console: the facility dashboard's AppContext listener read the flag off the
// centres/{id} document, which the catch-all Firestore rule denies to every
// client, so the grant never landed and the Branches section never appeared.
// The grant now also mirrors onto settings/{centreId}__branchCreation
// (publicly readable, never writable by a client) and the dashboard listens
// there; a missing doc still reads as not granted. (2) The TOS mock setup's
// exam-programme switch only ever prepended the new programme's compulsory
// pins, and locked rows carry no remove button, so every programme's pins
// piled up on one list. Switching now rebuilds the list for the programme
// alone. No rules change: enforcement stays server-side everywhere.

// ---- Fix 1: the grant mirror and its live reader ----
const server = src('server/extendedRoutes.ts');
ok(server.includes("adminDb.collection('settings').doc(`${req.params.id}__branchCreation`)"), 'the grant mirrors onto settings/{centreId}__branchCreation');
ok(/branchCreation\) await flagRef\.set\(\{ granted: true \}\)/.test(server), 'a grant writes the mirror doc');
ok(/else await flagRef\.delete\(\)/.test(server), 'a removal deletes the mirror doc so missing still means not granted');
ok(server.includes('await cRef.update({ branchCreation });'), 'the centre record still carries the server-side truth');
ok(server.includes("branchCreation ? 'BRANCH_CREATION_GRANTED' : 'BRANCH_CREATION_REVOKED'"), 'grant and removal are still audited');
ok(!server.includes('match /centres'), 'no client-read rule was added on centres');

const ctx = src('context/AppContext.tsx');
ok(ctx.includes("doc(db, 'settings', `${activeCentreId}__branchCreation`)"), 'the dashboard listener reads the mirrored settings doc');
ok(ctx.includes('(snap.data() as any)?.granted === true'), 'a present mirror doc grants');
ok(ctx.includes('setCentreBranchCreationState(false); return;'), 'a missing mirror doc (or no centre) reads as not granted');
ok(!ctx.includes('setCentreBranchCreationState(!!d?.branchCreation);'), 'the denied centres-doc read is gone');
ok(ctx.includes("doc(db, 'centres', activeCentreId)"), 'the centre-doc listener still serves the brand accent');

// ---- Fix 2: the programme switch rebuilds the subject list ----
const mocks = src('components/tos/TosMocks.tsx');
ok(mocks.includes('const pickExamType = (t: string) => {'), 'the programme switch has its own rebuild step');
ok(mocks.includes('const pins = compulsorySubjectsForExam(exams, t);'), 'the rebuild reads the new programme\u2019s own compulsory pins');
ok(mocks.includes("onClick={() => pickExamType(t)}"), 'the programme chips go through the rebuild');
ok(!mocks.includes("onClick={() => setExamType(t)}"), 'no chip sets the programme without rebuilding the rows');
ok(mocks.includes('if (t === examType) return;'), 're-picking the same programme is a no-op');
ok(mocks.includes("if (!out.some((x) => sameSubject(x, name))) out.push(name);"), 'compulsorySubjectsForExam still scopes to the programme\u2019s own family');
ok(mocks.includes("if (!fam.includes(examKeyOf(e.name))) continue;"), 'the family gate keeps other programmes\u2019 pins out of the computation');

// ---- Chain guard: batch 326 is the newest chain file ----
ok(existsSync('src/components/tos/batch342.test.ts') && !existsSync('src/components/tos/batch343.test.ts'), 'batch342 is the newest chain file');
ok(existsSync('src/components/tos/batch326.test.ts'), 'batch326.test.ts is on the branch');
console.log('batch326: checks complete');
