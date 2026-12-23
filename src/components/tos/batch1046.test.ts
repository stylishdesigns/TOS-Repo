// Batch 1046: the essay review shows the AI's explanation on the review page
// (the per-part grades ride the stored summary now; the stale state read is
// gone), and a facility name saved in settings lands on the centre document
// live - every portal surface reads that document.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
const lar = read('src/server/landingAdminRoutes.ts');
const sv = read('src/components/settings/SettingsView.tsx');
const ac = read('src/context/AppContext.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

ok(chainState.includes('const NEWEST = 1048;'), 'the chain horizon records batch 1046');
let stale = 0;
for (let n = 1049; n <= 1067; n++) { if (existsSync(join(root, `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, 'no batch number beyond 1046 exists yet');

// Bug 1: the essay grades ride the summary, so the review page shows the
// AI's explanation under each part - not only right after submission.
ok(sp.includes('max: number; grades: Record<string, EssayGrade> } | null'), 'gradeSessionEssays returns the grades');
ok(sp.includes('essayMarksOfRow(sq), 0), grades };'), 'the grades leave gradeSessionEssays');
ok(sp.includes('gradesOverride?: Record<string, EssayGrade> | null'), 'sendSessionSummary carries the grades');
ok(sp.includes('Object.entries(gradesOverride || essayGrades)'), 'the summary reads the passed grades, not the stale state');
ok(sp.includes('sendSessionSummary(essayResult, essayResult?.grades || null)'), 'finishSession threads the grades into the summary');
ok(sp.includes('rec.essayGrades ? rec.essayGrades[qid] : undefined'), 'the review still reads the stored grades');

// Bug 2: a facility name saved in settings lands on the centre document.
ok(lar.includes("app.put('/api/centre/name'"), 'the facility name route exists');
ok(lar.includes(".set({ name }, { merge: true })"), 'the name route writes the centre document');
ok(lar.includes("readCacheDrop('centre-by-slug:');"), 'the name route drops the centre-by-slug cache');
ok(sv.includes("fetch('/api/centre/name'"), 'the settings save sends the name to the server');
ok(sv.includes('const nameError = await saveCentreNameSilent();'), 'the one Save button carries the name');
ok(sv.includes('wanted === current'), 'an unchanged name is not re-sent');
ok(ac.includes('const renameActiveCentre'), 'the context can rename the live centre');
ok(ac.includes('renameActiveCentre,'), 'the context exposes renameActiveCentre');
ok(ac.includes('c.name !== liveName'), 'the centre listener carries a name change live');

console.log(`batch1046: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
