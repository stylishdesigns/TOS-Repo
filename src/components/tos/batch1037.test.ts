// Batch 1037: an essay's marks come from ONE source - the question's own
// stored total. The user's test run (Tue 22 Dec 2026, the single Civic
// Education essay in practice) caught the marker marking against a bigger
// paper than the question holds: the AI split (a)(b)(c) near 6.5 each
// (a ~20-mark paper, the fallback total the marking layer assumes when the
// question's own marks never reach it) while the header counted a fixed
// "10 marks per essay", so a real 13 read "13 of 10". Both ends now read the
// question's stored marks: the grader prefers q.marks, and the practice
// header, summary line and folded max count the same source.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1038;'), 'the horizon stands at 1037');
ok(!Array.from({ length: 20 }, (_, i) => 1039 + i).some((n) => {
  return existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`));
}), 'no batch number beyond 1038 exists yet');

// the grader reads the question's own marks before any wrapper total
const grader = read('src/utils/essayGrading.ts');
ok((grader.match(/storedMarks/g) || []).length >= 6, 'both grading paths read the stored marks');
ok((grader.match(/storedMarks > 0/g) || []).length === 2, 'route and local graders both prefer q.marks');
ok(grader.includes("the essay's OWN stored marks outrank"), 'the ruling comment sits on the route path');

// the practice screen counts the same source the marker reads
const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(sp.includes('const essayMarksOfRow'), 'practice reads an essay\'s worth from one helper');
ok(!/essayMaxAll = essayRowsAll\.length \* PRACTICE_ESSAY_MARKS/.test(sp), 'the header no longer multiplies the flat 10');
ok(sp.includes('essayMaxAll = essayRowsAll.reduce((sum, sq) => sum + essayMarksOfRow(sq), 0)'), 'the header sums the stored marks');
ok(sp.includes('essayMarksOfRow(essayRowsAll[0])'), 'the summary line shows the real per-essay marks');
ok(!sp.includes('max: PRACTICE_ESSAY_MARKS }'), 'the folded max is no longer the flat constant');
ok(sp.includes("essayRows.reduce((sum, sq) => sum + essayMarksOfRow(sq), 0) }"), 'the folded max sums the stored marks');
ok(sp.includes('sum + essayMarksOfRow(sq), 0),'), 'the marking request total sums the stored marks');

if (fails.length) {
  console.log(`batch1037: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exitCode = 1;
} else {
  console.log(`batch1037: ${pass} checks, all passed`);
}
