// Batch 405: multi-day mocks and Immediate results, with the settings and
// the mock form made uniform across every programme.
//
//  - A mock can span several dates: the admin picks the days first, then
//    every subject attaches to one of those days. Scheduling freezes one
//    day at a time (each day its own paper, key and release time) and links
//    the days by a group id; cancelling or voiding the mock reaches every
//    day at once, and every day the mock covers is reserved against other
//    mocks (no overlap anywhere in the chain).
//  - Results release is either Fixed time (the morning after, at the fixed
//    time) or Immediate: each student's own result lands the moment they
//    finish, straight into the day's leaderboard. The release-day choice
//    and the series builder's compulsory subjects leave the settings; the
//    one uniform settings block now covers every programme the same way.
//  - The mock form speaks dropdowns end to end: mock dates on the branded
//    multi-date picker, questions per subject on a 1-to-100 dropdown, the
//    exam day on a dropdown of the mock's own dates. The question source
//    left the form (new mocks always draw at random when scheduled), the
//    single-paper restriction is gone, and the branded clock keeps its
//    minute dropdown padded even before anything is picked.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const fails: string[] = [];
const pass: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) pass.push(name); else fails.push(name); };
const read = (p: string) => readFileSync(join('src', p), 'utf8');

const tm = read('components/tos/TosMocks.tsx');
const routes = read('server/mockRoutes.ts');
const smr = read('server/studentMockRoutes.ts');
const mdp = read('components/ui/BrandMultiDatePicker.tsx');
const clock = read('components/ui/BrandClockField.tsx');

// The branded multi-date picker.
ok('the multi-date picker exists', mdp.includes('export const BrandMultiDatePicker'));
ok('the picker picks days with Done and Cancel', mdp.includes('const toggle = (date: string)') && mdp.includes('> Done') && mdp.includes('> Cancel'));
ok('a picked day is removed by tapping it again', mdp.includes('prev.includes(date) ? prev.filter((x) => x !== date)') && mdp.includes('bg-orange-500 text-white'));
ok('the picker sorts the days it holds', mdp.includes('.sort((a, b) => a.localeCompare(b))'));
ok('the form uses the picker for mock dates', tm.includes('BrandRangeDatePicker values={dates}') && tm.includes('<Field label="Mock dates">'));

// The mock form: dropdowns end to end.
ok('MCQ and essay counts are 1-to-100 dropdowns', tm.includes("Array.from({ length: QUESTIONS_MAX }, (_, n) => n + 1)") && tm.includes('QUESTIONS_MAX = 100') && tm.includes('aria-label="MCQ count"') && tm.includes('aria-label="Essay count"'));
ok('the exam day is a dropdown of the mock\u2019s own dates', tm.includes('aria-label="Exam day"') && tm.includes('{dates.map((d) => <option key={d} value={d}>{dateLabel(d)}</option>)}'));
ok('no free-text count input stays in the subject rows', !tm.includes('placeholder="Count"'));
ok('every subject row names its day in the payload', tm.includes('subjects: cleaned.map((r) => ({ subject: r.subject, count: r.count, mcq: r.count, essay: r.essay, date: r.date }))'));
ok('the submit checks every day carries a subject', tm.includes('Every day the mock runs needs at least one subject.'));
ok('the submit checks every subject names a real day', tm.includes('Every subject needs an exam day from the mock'));
ok('the question source left the form', !tm.includes('"Question source"') && !tm.includes('setSource(') && !tm.includes('Hand-pick from the Library'));
ok('the single-paper restriction is gone', !tm.includes('This exam runs one paper on one date') && !tm.includes('setRows(rows.slice(0, 1))'));
ok('every programme can add subjects and days now', !tm.includes('{isJamb && (\n            <button type="button" onClick={() => setRows('));

// Multi-day mocks on the server.
ok('parseMockDates exists and sorts the days', routes.includes('export function parseMockDates') && routes.includes('.sort((a, b) => a.localeCompare(b))'));
ok('the date list is bounded', routes.includes('MOCK_DATES_MAX = 31') && routes.includes('A mock can span at most'));
ok('assertMockDatesFree exists', routes.includes('export async function assertMockDatesFree'));
ok('create reserves every day the mock covers', routes.includes('await assertMockDatesFree(dates, \'\', title, exam.name);'));
ok('edit re-reserves the days', routes.includes('await assertMockDatesFree(dates, id, mock.title, String(mock.examType'));
ok('subjects carry their own day', routes.includes('spec.date = d;'));
ok('a day with no subject is refused on the server too', routes.includes('No subject is set for ${d}.'));
ok('scheduling freezes one day at a time', routes.includes('const childId = legacyShape ? `mock-${d}` : `mock-${d}-${mockKey}`;'));
ok('each frozen day carries the paper and the key', routes.includes('batch.set(adminDb.collection(MOCK_PAPERS).doc(childId)') && routes.includes('batch.set(adminDb.collection(MOCK_KEYS).doc(childId)'));
ok('multi-day mocks link their days by group id', routes.includes("groupId: dates.length > 1 ? String(mock.id || '') : null"));
ok('a draft whose first date moved leaves no stale doc', routes.includes("if (String(mock.id || '') !== (legacyShape ? `mock-${dates[0]}` : `mock-${dates[0]}-${mockKey}`)) batch.delete(adminDb.collection(MOCKS).doc(String(mock.id || '')));"));
ok('cancel and void reach every day of the mock', (routes.match(/mockChildIdsOf\(mock\)/g) || []).length >= 2);
ok('the overlap message names the clashing day', routes.includes('already has a ${label}'));
ok('edit updates the mock\u2019s own day and dates', routes.includes('date: dates[0],\n          dates,'));

// Immediate results.
ok('an Immediate programme releases each attempt at submit', smr.includes('async function releaseAttemptLive') && smr.includes("sched.resultsMode === 'unfixed'"));
ok('the immediate release takes the score into the leaderboard at once', smr.includes('rankCorrect: higher + 1') && smr.includes('tx.set(boardRef'));
ok('the immediate stamp rides the submit transaction', smr.includes('tx.update(a.ref, { releasesAt:'));
ok('an immediate result counts as unseen before the mock\u2019s own status flips', smr.includes('y.rankCorrect != null ||'));
ok('a failed immediate release never fails the submit', smr.includes('[student-mock] immediate release failed:'));

// Settings: uniform, and the removed fields stay removed.
ok('the release-day choice left the settings', !tm.includes('Results release day') && !tm.includes("releaseDay('jamb.schedule.resultsNextDay')"));
ok('results release the morning after, forced on the server', routes.includes('resultsNextDay: true,') && !routes.includes("results next day must be yes or no."));
ok('the series card left the settings', !tm.includes('Series and results') && !tm.includes('Compulsory subjects for the series builder'));
ok('the fallback results card left the settings', !tm.includes('Fallback results release at') && !tm.includes('Tally storage'));
ok('both programmes keep the honest limits note', tm.includes('Every subject a mock takes is picked when the mock is created, with its own question count and exam day.'));

// The detail and tab surfaces speak the new shape.
ok('a multi-day detail shows the day span', tm.includes('more day'));
ok('the detail names the day it belongs to', tm.includes('One day of the multi-day mock'));
ok('per-subject days show in the detail line', tm.includes('dateLabel(String(s.date || mock.date))'));
ok('editing a draft seeds its days and rows', tm.includes('dates: Array.isArray(mock.dates) && mock.dates.length ? mock.dates : [mock.date],'));
ok('the calendar hint explains the new rules', tm.includes('Two mocks may never overlap on a day.'));

// The branded clock keeps its minute dropdown padded.
ok('the minute dropdown is padded even unpicked', clock.includes("String(m).padStart(2, '0') : ''"));
ok('the clock dropdowns never fall back to browser styling', clock.includes("const sel = selectClassName || 'bg-slate-800"));

ok('batch408 is the newest chain file', existsSync('src/components/tos/batch408.test.ts'));

if (fails.length) {
  console.error(`batch405: ${pass.length} passed, ${fails.length} failed`);
  fails.forEach((f) => console.error(`FAIL ${f}`));
  process.exit(1);
}
console.log(`batch405: ${pass.length} passed - all checks pass`);
