// Batch 1033: the performance tab's period control carried "This Term", whose
// filter was really a rolling 90-day window rather than any term, so the user
// asked for it to read "This Month"; and the student homepage assessment card
// always fetched the first assessment set, so once a student had taken it the
// card kept pointing at something they could never take again. The control now
// reads "This Month" and filters to results recorded since the 1st of the
// current month, and the home card builds a taken set from the student's
// results (their exam id) and fetches only assessments the student has not
// done: a live not-done one wins, then the next one to start, then the most
// recent finished one still not taken.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1033;'), 'the horizon stands at 1033');
ok(!Array.from({ length: 20 }, (_, i) => 1034 + i).some((n) => {
  return existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`));
}), 'no batch number beyond 1033 exists yet');

// 1. The period control reads This Month, not This Term.
const pc = read('src/components/student-portal/tabs/performance/PeriodControl.tsx');
ok(pc.includes("{ id: 'month', label: 'This Month' },"), 'the segmented control offers This Month');
ok(!pc.includes('This Term') && !pc.includes("'term'"), 'This Term is gone from the control');

// 2. The period type and the filter are month-based.
const perf = read('src/components/student-portal/tabs/performance/utils/performance.ts');
ok(perf.includes("export type Period = 'last8' | 'month' | 'all';"), 'the Period type carries month');
ok(!/['"]term['"]/.test(perf), 'no term member survives in the period utils');
ok(perf.includes("if (period === 'month') {"), 'the filter branches on month');
ok(perf.includes('new Date(now.getFullYear(), now.getMonth(), 1).getTime()'), 'the cutoff is the 1st of the current month');
ok(perf.includes('const inMonth = results.filter((r) => new Date(r.date).getTime() >= monthCutoff);'), 'results inside the month are kept');
ok(perf.includes('return inMonth.length > 0 ? inMonth : results.slice(0, 8);'), 'an empty month falls back to the recent results');

// 3. The tab comment names the new control.
const pt = read('src/components/student-portal/tabs/PerformanceTab.tsx');
ok(pt.includes('Last 8 | This Month | All Time'), 'the tab comment reads the new control');

// 4. The home assessment card never fetches a taken assessment.
const home = read('src/components/student-portal/tabs/HomeTab.tsx');
ok(home.includes('const takenExamIds = React.useMemo(() => {'), 'the card builds a taken set');
ok(home.includes('(r.studentId === uid || r.studentId === student.id) && r.examId'), 'the taken set reads this student\'s results by exam id');
ok(home.includes('const notDone = myExams.filter((ex: any) => !takenExamIds.has(String(ex.id)));'), 'the pool drops every taken assessment');
ok(home.includes('const live = notDone.filter((ex: any) => nowMs >= startOf(ex) && nowMs < endOf(ex))'), 'the live pick reads not-done exams only');
ok(home.includes('const upcoming = notDone.filter((ex: any) => startOf(ex) > nowMs)'), 'the upcoming pick reads not-done exams only');
ok(home.includes('const past = notDone.filter((ex: any) => endOf(ex) <= nowMs)'), 'the past pick reads not-done exams only');
ok(home.includes('}, [myExams, takenExamIds, currentTime]);'), 'the card recomputes when the taken set moves');
ok(!home.includes('myExams.filter((ex: any) => nowMs >= startOf(ex)'), 'the old first-assessment live pick is gone');
ok(home.includes('BATCH 1033: the card never'), 'the card comment names the new rule');

console.log(`batch1033: ${pass} checks passed${fails.length ? `, ${fails.length} failed: ${fails.join('; ')}` : ''}`);
if (fails.length) process.exit(1);
