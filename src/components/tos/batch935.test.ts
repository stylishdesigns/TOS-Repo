import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0; const failed: string[] = [];
const ok = (cond: unknown, name: string) => { assert.ok(cond, name); passed += 1; };

const cycleSrc = readFileSync(join(root, 'src/server/mockAutomationCycle.ts'), 'utf8');
const dailySrc = readFileSync(join(root, 'src/server/mockAutomationDaily.ts'), 'utf8');
const mr = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');
const smr = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const splash = readFileSync(join(root, 'src/components/student-portal/ExamCountdownSplash.tsx'), 'utf8');
const fr = readFileSync(join(root, 'src/lib/feeReminders.ts'), 'utf8');
const tosMocks = readFileSync(join(root, 'src/components/tos/TosMocks.tsx'), 'utf8');

// 1. no "Automated" wording in anything a student is served
ok(cycleSrc.includes("title: programme === 'waec' ? 'WAEC mock' : 'NECO mock'"), 'the WAEC/NECO cycle drafts carry clean titles');
ok(dailySrc.includes("title: 'JAMB mock'"), 'the daily JAMB draft carries a clean title');
ok(!cycleSrc.includes("'Automated"), 'the cycle file no longer writes Automated titles');
ok(!dailySrc.includes("'Automated"), 'the daily file no longer writes Automated titles');
ok(smr.includes('subjects: visibleMockSubjects(m, ctx.programmes, key)'), 'calendar rows keep the registered-subject scoping');

// 2. the registered-subject cap is 9, and it stays settings-driven
ok(mr.includes('export const SUBJECTS_MAX = 9;'), 'the platform subject cap is 9');
ok(mr.includes('subjectCount: 9,'), 'the WAEC/NECO default subject count is 9');
ok(mr.includes("'List 1 to 9 subjects for the series rotation.'"), 'the series message matches the cap');
ok(mr.includes("'WAEC/NECO subject count'"), 'the save validation still guards the setting');

// 3. no subject picking anywhere on the student mock page, JAMB included
ok(!tab.includes('Pick your subjects'), 'the picker card is gone');
ok(!tab.includes('needsPick'), 'no needsPick gate anywhere');
ok(!tab.includes('const [picks'), 'no pick state anywhere');
ok(!tab.includes('body.selectedSubjects'), 'Start sends no selection');
ok(!tab.includes('status.week'), 'the day-circle strip is gone from the today card');
ok(tab.includes("selectables.map((s: any) => s.subject).join(' · ')"), 'the card lists the registered subjects read-only');
ok(tab.includes('disabled={starting || (pqSeconds > 0 && !mockMode)}'), 'Start waits only on the style pick when the clock needs one');
ok(smr.includes('      } else {\n        selected = selectables;'), 'the start route takes every registered subject when no selection is sent');

// 4. the full timetable view
ok(tab.includes('View full timetable'), 'the calendar sheet offers the full timetable');
ok(tab.includes('const FortnightTimetable'), 'the full timetable sheet exists (named clear of the retired run-timetable popup)');
ok(tab.includes('end.setUTCDate(end.getUTCDate() + 13)'), 'the sheet covers two weeks from today');
ok(tab.includes('/api/student/mock/calendar-days?start=${today}&end='), 'the sheet reads the same registered-scoped calendar route');
ok(tab.includes("next two weeks · your subjects".toUpperCase()) || tab.includes('Next two weeks · your subjects'), 'the sheet titles the fortnight');
ok(tab.includes('>No mock</p>'), 'quiet days say no mock instead of disappearing');

// 5. the exam countdown splash
ok(splash.includes('aria-label="Close"'), 'the splash has a labelled X button');
ok(splash.includes('e.stopPropagation(); close();'), 'the X closes through the same dismissal path');
ok(splash.includes('pt-12 text-center'), 'the facility name sits lower');
ok(splash.includes('text-sm font-black uppercase tracking-[0.2em]'), 'the facility name reads bigger');

// 6. the Monday fee reminder is on by default
ok(fr.includes('weeklyMonday: true,'), 'the Monday reminder default is ON');
ok(fr.includes('weeklyMonday: v.weeklyMonday !== false,'), 'older saved settings without the flag default to ON');

// 7. the question-count settings the user asked about are untouched and admin-editable
ok(tosMocks.includes('MCQ questions per subject'), 'the MCQ-per-subject field is in the admin mock settings');
ok(tosMocks.includes('Essay questions per subject'), 'the essay-per-subject field is in the admin mock settings');

// 8. chain tail
ok(!existsSync(join(root, 'src/components/tos/batch936.test.ts')), 'no batch 936 yet');
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905', 'batch906', 'batch907', 'batch908', 'batch909', 'batch910', 'batch911']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 936 yet'"), `${n}: ahead-guard moved to 936`);
}

console.log(`ok batch935: ${passed} passed`);
process.exit(0);
