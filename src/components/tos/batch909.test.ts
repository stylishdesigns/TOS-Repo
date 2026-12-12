// Batch 909: housekeeping batch - the two older test files whose stale
// assertions were failing the chain get realigned to the source as it
// stands. batch127's academic-details close reset now checks the drafts
// reseed (batch 308 moved subject picks to the exam-programmes picker, so
// setAcadOpenProgramme left the flow with the dropdown); batch153's chat
// gate checks match the current START defaults (assessmentThresholdPercent
// 40, assessmentMinSubjects 1, the batch 159 group-gate decision) and the
// gate helper that reads them, plus the ChatManager copy whose % moved
// into the dropdown's option labels; batch184/224 expect the renamed home
// rating pile (unratedFinishedPile, batch 908) and batch48 reads the
// proposal free cap case-insensitively ('Up to 5 students').

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const b127 = read('src/components/tos/batch127.test.ts');
const more = read('src/components/student-portal/tabs/MoreTab.tsx');
const b153 = read('src/components/tos/batch153.test.ts');
const server = read('src/server/chatRoutes.ts');
const manager = read('src/components/communications/ChatManager.tsx');

// 1. batch127 realigned to the current academic-details close reset
ok(b127.includes("setAcadDeptDraft(student.department || '');"), 'batch127 asserts the close-reset drafts reseed');
ok(!b127.includes('setAcadOpenProgramme'), 'batch127 no longer references the removed open-programme reset');
ok(more.includes('setAcadEditing(false);') && more.includes("setAcadDeptDraft(student.department || '');"), 'MoreTab still discards the edit session on close');
ok(!more.includes('setAcadOpenProgramme'), 'setAcadOpenProgramme is gone from MoreTab, matching batch 308');

// 2. batch153 realigned to the current chat gate
ok(b153.includes("assessmentThresholdPercent: 40,") && b153.includes("assessmentMinSubjects: 1,"), 'batch153 expects the 40%/1-subject START defaults');
ok(server.includes('assessmentThresholdPercent: 40,') && server.includes('assessmentMinSubjects: 1,'), 'chatRoutes START carries 40/1');
ok(b153.includes('const t = clampInt(centreChat.assessmentThresholdPercent, 0, 100, 40);'), 'batch153 expects the current facility gate clamp');
ok(server.includes('const t = clampInt(centreChat.assessmentThresholdPercent, 0, 100, 40);') && server.includes('const m = clampInt(centreChat.assessmentMinSubjects, 0, 10, 1);'), 'the gate helper reads the assessment pair as asserted');
ok(b153.includes("manager.includes('assessment average for new groups on facility default')"), 'batch153 matches the current copy without the % prefix');
ok(manager.includes('assessment average for new groups on facility default') && manager.includes('Subjects a student must be assessed in'), 'ChatManager still speaks of assessments');

// 2b. batch184/224/48 realigned: batch 908 renamed the home rating pile
// (unratedFinishedToday -> unratedFinishedPile) and batch 48's proposal
// free-cap line is capitalised in the source now, so that check reads it
// case-insensitively.
const b184 = read('src/components/tos/batch184.test.ts');
const b224 = read('src/components/tos/batch224.test.ts');
const b48 = read('src/components/tos/batch48.test.ts');
ok(b184.includes("home.includes('{unratedFinishedPile.length > 0 && (')"), 'batch184 renders the renamed pile under the attendance check');
ok(b224.includes('/const unratedFinishedPile = React\\.useMemo/'), 'batch224 expects the renamed pile memo');
ok(!b184.includes('unratedFinishedToday.length') && !b224.includes('unratedFinishedToday =') && !b224.includes('/const unratedFinishedToday'), 'no renamed-name assertions are left in 184/224 (history notes may still name the old name)');
ok(b48.includes("page.toLowerCase().includes('up to 5 students')"), 'batch48 reads the free cap case-insensitively');

// 3. chain guards realigned to 910
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905', 'batch906', 'batch907', 'batch908']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 910 yet'"), `${n}: ahead-guard moved to 910`);
}
ok(!existsSync(join(root, 'src/components/tos/batch910.test.ts')), 'no batch 910 yet');

console.log(`batch909: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log(`  FAIL: ${f}`)); process.exit(1); }
