// Batch 911: the student attempt side of the mock redesign. "Subjects per
// mock" now caps how many subjects a student SELECTS when starting an
// attempt, and the student's registered subject combination (academic
// details, per programme) decides which of the mock's subjects show to
// them. The paper and the marking key follow the selection, so a subject
// the student did not take never counts against their score. The per-
// programme "Subjects per mock" setting now persists for WAEC/NECO too,
// and it no longer caps how many subjects a mock itself may take.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const smr = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const mr = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');

// 1. the helpers exist and carry the combination rule
ok(readFileSync(join(root, 'src/server/mockEssayMath.ts'), 'utf8').includes('export function normSubject'), 'normSubject helper exported (batch 319 moved it to the Firebase-free essay math module)');
ok(smr.includes('export function visibleMockSubjects'), 'visibleMockSubjects helper exported');
ok(smr.includes('export function mockSubjectCap'), 'mockSubjectCap helper exported');
ok(smr.includes('export function selectedQuestionCount'), 'selectedQuestionCount helper exported');
ok(smr.includes('registered.includes(normSubject(s))'), 'the combination filter matches registered subjects case-insensitively');
ok(smr.includes('return all.filter((s) => registered.includes(normSubject(s)));'), 'batch 936: an empty intersection IS the answer, the guidance state replaces the fallback');
ok(!smr.includes('return open.length > 0 ? open : all;'), 'the old full-list fallback is gone');
ok(smr.includes('if (registered.length === 0) return all;'), 'no registered subjects means the full subject list');
ok(smr.includes('mock.dates.length > 1'), 'a multi-day mock serves only the day in question');

// 2. requireStudent carries the student's programmes
ok(smr.includes("programmes: Array<{ programmeId?: string"), 'StudentContext carries the registered programmes');
ok(smr.includes('Array.isArray(stuData.programmes) ? stuData.programmes : []'), 'requireStudent reads the programmes off the student record');

// 3. status exposes the pick list and the cap
ok(smr.includes('selectableSubjects: selectables'), 'status carries the selectable subjects');
ok(smr.includes('subjectCap,') || smr.includes('subjectCap: subjectCap'), 'status carries the subject cap');

// 4. start validates the selection against the visible set and the cap
ok(smr.includes('is not open to you in this mock.'), 'start refuses a subject outside the visible set');
ok(smr.includes('Pick at least one subject to start.'), 'start refuses an empty selection');
ok(smr.includes('in this mock.`)'), 'start enforces the cap in its refusal message');
ok(smr.includes('selectedSubjects: selected,'), 'the attempt stores what the student picked');
ok(smr.includes('selected.length === selectables.length ? Number(mock.questionCount || 0) : selectedQuestionCount(mock, selected)'), 'the attempt question count follows the selection');

// 5. the paper and the marking key follow the selection
ok(smr.includes('picked.includes(normSubject(q?.subject))'), 'the paper serves only the picked subjects');
ok(smr.includes('questionCount: questions.length,'), 'the served paper reports its own count');
ok(smr.includes('const scopedKey = picked ? keyItems.filter'), 'the marking key is scoped to the picked subjects');
ok(smr.split('markWithKey(').length >= 2, 'marking still runs through markWithKey');

// 6. mockRoutes: the cap is per programme and persists for WAEC/NECO
ok(mr.includes('export const SUBJECTS_MAX'), 'SUBJECTS_MAX is exported for the attempt cap');
ok(mr.includes('waecNeco: { durationMinutes: number; scoreScale: number; subjectCount: number; perQuestionSeconds: number; schedule: MockSchedule }'), 'MockSettings declares the WAEC/NECO subject cap');
ok(mr.includes('subjectCount: 9,'), 'the WAEC/NECO default subject cap is 9');
ok(mr.includes("'WAEC/NECO subject count'"), 'the settings save validates the WAEC/NECO subject cap');
ok(mr.includes('?? DEFAULT_SETTINGS.waecNeco.subjectCount'), 'older stored settings keep working (legacy ride-along)');
ok(!mr.includes("examType === 'jamb' ? settings.jamb.subjectCount : SUBJECTS_MAX"), 'the mock creation cap no longer reads the student selection setting');
ok(mr.includes('const maxSubjects = SUBJECTS_MAX;'), 'a mock may take up to the platform subject cap');
ok(mr.includes('governs the student'), 'the creation comment records the new meaning of the setting');

// 7. batch 935: the student app shows the registered subjects read-only and starts straight up
ok(!tab.includes('Pick your subjects'), 'no subject picking card: registered subjects only, JAMB included');
ok(!tab.includes('needsPick'), 'no needsPick gate anywhere on the mock page');
ok(!tab.includes('body.selectedSubjects'), 'Start sends no selection; the server takes the registered set');
ok(!tab.includes('status.week'), 'the day-circle strip is gone from the today card');
ok(tab.includes("selectables.map((s: any) => s.subject).join(' · ')"), 'the card lists the registered subjects read-only');
ok(tab.includes('View full timetable'), 'the calendar opens the full fortnight timetable');
ok(tab.includes('const FortnightTimetable'), 'the full timetable sheet exists');
ok(tab.includes("end.setUTCDate(end.getUTCDate() + 13)"), 'the timetable covers two weeks from today');

// 8. chain tail
ok(!existsSync(join(root, 'src/components/tos/batch940.test.ts')), 'no batch 940 yet');
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905', 'batch906', 'batch907', 'batch908', 'batch909', 'batch910', 'batch911']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 940 yet'"), `${n}: ahead-guard moved to 925`);
}

if (failures.length) {
  console.error(`batch911: ${passed} passed, ${failures.length} failed\nFAIL:\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`batch911: ${passed} passed, 0 failed`);
