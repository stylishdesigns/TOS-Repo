// BATCH 985: the mock result quotes what the student sat, never the whole
// paper. The attempt stored the full paper's question count whenever the
// student picked every subject they could pick, so the today card, the day
// cards and the review header all read "of 1,020" for a paper the student
// sat as 180. Three fixes: the start stores the picked subjects' own total,
// every result block reads it from the picked subjects when the attempt
// carries them (old attempts heal on read, no migration write), and the
// review header falls back to the review list's own length.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// The sum rule the result now quotes: each picked subject's own count plus
// its essays. On the JAMB paper's shape (Use of English 60, then 40s), the
// student's four picks sit 180, never the paper's 1,020.
const paper: any = {
  subjects: [
    { subject: 'USE OF ENGLISH', count: 60, essay: 0 },
    { subject: 'MATHEMATICS', count: 40, essay: 0 },
    { subject: 'PHYSICS', count: 40, essay: 0 },
    { subject: 'CHEMISTRY', count: 40, essay: 0 },
    { subject: 'BIOLOGY', count: 40, essay: 0 },
    { subject: 'AGRICULTURAL SCIENCE', count: 40, essay: 0 },
    { subject: 'GEOGRAPHY', count: 40, essay: 0 },
    { subject: 'ECONOMICS', count: 40, essay: 0 },
  ],
};
const pickedSum = (mock: any, selected: string[]) => {
  const set = new Set(selected.map((s) => s.toUpperCase()));
  let total = 0;
  for (const s of Array.isArray(mock?.subjects) ? mock.subjects : []) {
    if (set.has(String(s?.subject || '').toUpperCase())) total += Number(s?.count || 0) + Number(s?.essay || 0);
  }
  return total;
};
ok(pickedSum(paper, ['USE OF ENGLISH', 'MATHEMATICS', 'ECONOMICS', 'COMMERCE']) === 140, 'three subjects on this shape count their own total');
ok(pickedSum(paper, ['USE OF ENGLISH', 'MATHEMATICS', 'PHYSICS', 'CHEMISTRY']) === 180, `the four-subject paper the user sat counts 180 (got ${pickedSum(paper, ['USE OF ENGLISH', 'MATHEMATICS', 'PHYSICS', 'CHEMISTRY'])})`);
ok(pickedSum(paper, paper.subjects.map((s: any) => s.subject)) === 340, 'every subject counts the whole paper');
ok(pickedSum({ subjects: [{ subject: 'HAUSA', count: 20, essay: 5 }] }, ['HAUSA']) === 25, 'an essay subject counts its questions and its essays');
ok(pickedSum(paper, ['COMMERCE']) === 0, 'a subject the paper does not carry adds nothing');

const routes = read('src/server/studentMockRoutes.ts');
ok(routes.includes('questionCount: selectedQuestionCount(mock, selected),'), 'the start stores the picked subjects own total');
ok(!routes.includes('selected.length === selectables.length ? Number(mock.questionCount || 0)'), 'the whole-paper fast path is gone');
ok(routes.includes('questionCount: review.length > 0 ? review.length : Number(attempt.weightMarks || attempt.questionCount || 0),'), 'the review header falls back to the review list length');
ok(routes.includes('selectedQuestionCount(md, f.attempt.selectedSubjects)'), 'the day cards read the picked subjects total');
ok(routes.includes('selectedQuestionCount(m, a.selectedSubjects)'), 'the past-day result reads the picked subjects total');
ok(routes.includes('selectedQuestionCount(todayMock, attempt.selectedSubjects)'), 'the today card reads the picked subjects total');
ok(routes.split('selectedQuestionCount(md, f.attempt.selectedSubjects)').length - 1 === 1, 'each result block carries its own override, none duplicated');

if (fails.length) {
  console.log(`FAIL ${pass} ok / ${fails.length} bad`);
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log(`OK batch985: ${pass} checks`);
