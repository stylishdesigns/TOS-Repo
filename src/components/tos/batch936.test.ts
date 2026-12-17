// Batch 936: the exam-fee settings cleanup + the mock page's not-your-subject
// ruling. (1) the two exam-fee text blocks read bigger, in the app's own
// font; (2) a removed (archived) exam programme shows NOWHERE again, the
// exam programme fee settings included; (3) the facility settings exam
// programme pick is a dropdown with check marks, closed by default;
// (4) the automation word never reaches a student's mock title;
// (5) a day whose subjects are not the student's answers with guidance:
// their subject is not part of today's subject combination, check the
// calendar, and no Start button at all.
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0; const failed: string[] = [];
const ok = (cond: unknown, name: string) => { assert.ok(cond, name); passed += 1; };

const smr = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const release = readFileSync(join(root, 'src/server/mockRelease.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const fin = readFileSync(join(root, 'src/components/finance/FinanceManager.tsx'), 'utf8');
const feesTab = readFileSync(join(root, 'src/components/programmes/ExamProgrammesFeesTab.tsx'), 'utf8');
const settings = readFileSync(join(root, 'src/components/settings/SettingsView.tsx'), 'utf8');
const attendance = readFileSync(join(root, 'src/components/academics/AttendanceTracker.tsx'), 'utf8');
const timetable = readFileSync(join(root, 'src/components/academics/TimetableManager.tsx'), 'utf8');
const announce = readFileSync(join(root, 'src/components/communications/AnnouncementsManager.tsx'), 'utf8');
const cbt = readFileSync(join(root, 'src/components/academics/CBTManager.tsx'), 'utf8');

// 1. the automation word never reaches a student
ok(smr.includes('export function studentMockTitle'), 'the title scrubber exists');
ok(smr.includes("return String(t || '').replace(/^\\s*automated\\s+/i, '');"), 'it strips the automation word');
ok(smr.includes('title: studentMockTitle(todayMock.title),'), 'the today card title is scrubbed');
ok(smr.includes('title: studentMockTitle(m.title),'), 'the week strip titles are scrubbed');
ok(smr.includes("mockTitle: studentMockTitle(mock.title || 'Mock')"), 'the attempt title is scrubbed at start');
ok(smr.includes("title: studentMockTitle(attempt.mockTitle || 'Mock')"), 'the review screen title is scrubbed');
ok(smr.includes("title: studentMockTitle(md.title || f.attempt.mockTitle || '')"), 'the past list titles are scrubbed');
ok(smr.includes("mockTitle: studentMockTitle(board.mockTitle || mock.title || 'Mock')"), 'the leaderboard board titles are scrubbed');
ok(release.includes("mockTitle: String(mock.title || '').replace(/^\\s*automated\\s+/i, '')"), 'the leaderboard message title is scrubbed');
ok(!/title: todayMock\.title,/.test(smr), 'no bare unscrubbed title on the today card');

// 2. the not-your-subject ruling
ok(smr.includes('export function dayMockSubjects'), 'the full-day subject helper exists');
ok(smr.includes('export function registeredMockSubjects'), 'the registered-subject helper exists');
ok(!smr.includes('return open.length > 0 ? open : all;'), 'the old full-list fallback is gone');
ok(smr.includes('return all.filter((s) => registered.includes(normSubject(s)));'), 'an empty intersection IS the answer');
ok(smr.includes("Your subject is not part of today's subject combination. Check the calendar for when your next paper comes up."), 'the start route answers with guidance instead of starting');
ok(smr.includes('subjects: daySubjects,'), 'calendar rows carry the full day combination');
ok(smr.includes('yours: daySubjects.filter'), 'calendar rows mark the student\'s own subjects');
ok(tab.includes("Your subject is not part of today's subject combination"), 'the card says what is wrong');
ok(tab.includes('Check the calendar to see the other subjects writing today and when your next paper comes up.'), 'the card tells them where their next paper is');
ok(tab.includes('onClick={() => setTimOpen(true)}'), 'the guidance opens the full timetable');
ok(/status\.mock && \(status\.mock\?\.selectableSubjects \|\| \[\]\)\.length === 0 \? \(/.test(tab), 'the guidance is its own card state');
// the start button only lives on the branch past the guidance guard
ok(tab.indexOf("Your subject is not part of today's subject combination") < tab.indexOf('Start the mock'), 'the guidance card comes before any start button');

// 3. the full timetable shows every subject writing, theirs checked
ok(tab.includes('Next two weeks · every subject writing'), 'the sheet says every subject writes');
ok(tab.includes('The checked ones are the subjects you registered for.'), 'the legend explains the check');
ok(tab.includes('const mine = (r.yours || []).some((y) => y.toLowerCase() === sub.toLowerCase());'), 'the chips mark the student\'s own subjects');
ok(tab.includes('None of your subjects that day'), 'the calendar day card is quiet when nothing is theirs');
ok(tab.includes("yours?: string[]"), 'the row type carries yours');

// 4. the empty paper never crashes the exam screen
ok(tab.includes('const paperOk = Array.isArray(paper?.questions) && paper.questions.length > 0;'), 'the exam screen checks the paper');
ok(tab.includes('The paper did not load'), 'an empty paper answers instead of crashing');
ok(tab.includes('paper.questions[order[pq.index]] ?'), 'the per-question strip reads safely');

// 5. the exam-fee settings text reads bigger, in the app's own font
ok(!fin.includes('font-mono'), 'the bad monospace face is gone from the fee settings');
ok(fin.includes('text-sm text-blue-700 leading-relaxed'), 'the account details copy reads 14px');
ok(fin.includes('text-sm text-amber-800 leading-relaxed'), 'the cash guide copy reads 14px');
ok(fin.includes('text-[15px] font-bold text-slate-900'), 'the Automatic reminders copy reads bigger');
ok(fin.includes('text-[15px] font-medium text-slate-800 leading-relaxed'), 'the reminders intro reads bigger');
ok(!fin.includes('text-[10px] font-black text-slate-900 mb-1'), 'the tiny sample name is gone');

// 6. removed programmes show nowhere again
ok(feesTab.includes('const liveProgrammes = (programmes as any[]).filter'), 'the fee settings list live programmes only');
ok(feesTab.includes("liveProgrammes.map((prog) => {"), 'the fee metrics skip archived programmes');
ok(fin.includes("programmes.filter((p: any) => !['Archived', 'archived', 'Inactive', 'inactive'].includes(String((p as any).status || ''))).map((p: any)"), 'the approved-fee tab skips archived programmes');
ok(attendance.includes("!['Archived', 'archived', 'Inactive', 'inactive'].includes"), 'the attendance filter skips archived programmes');
ok(timetable.split("!['Archived', 'archived', 'Inactive', 'inactive'].includes").length >= 3, 'the timetable filter and form picker skip archived programmes');
ok(announce.includes("!['Archived', 'archived', 'Inactive', 'inactive'].includes"), 'the announcements audience skips archived programmes');
ok(cbt.includes("!['Archived', 'archived', 'Inactive', 'inactive'].includes"), 'the CBT setup picker skips archived programmes');

// 7. the exam programme pick is a dropdown, closed by default
ok(settings.includes('const [examPickerOpen, setExamPickerOpen] = useState(false);'), 'the dropdown starts closed');
ok(settings.includes("onClick={() => setExamPickerOpen((v) => !v)}"), 'the admin opens it with a tap');
ok(settings.includes('<ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${examPickerOpen ? \'rotate-180\' : \'\'}`} />'), 'the chevron turns when it opens');
ok(settings.includes('w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0'), 'every programme row carries a check mark');
ok(settings.includes('Select exam programmes'), 'the closed state has a label');
ok(settings.includes('Tap the box to open the list, then tick the exam programmes this facility runs.'), 'the helper copy matches the dropdown');
ok(!settings.includes('accent-orange-600"\n                    />'), 'the old plain checkboxes are gone from the exam programme pick');

// 8. chain tail
ok(!existsSync(join(root, 'src/components/tos/batch945.test.ts')), 'no batch 945 yet');
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905', 'batch906', 'batch907', 'batch908', 'batch909', 'batch910', 'batch911']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 945 yet'"), `${n}: ahead-guard moved to 937`);
}

console.log(`ok batch936: ${passed} passed`);
process.exit(0);
