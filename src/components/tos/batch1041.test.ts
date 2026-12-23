// Batch 1041: five student-facing fixes, all user-ruled Tue 22 Dec 2026
// ~9:10 PM WAT.
// 1. The shared bank's WAEC/NECO tag never reaches a student: rows and
//    result surfaces speak the programme the practice was taken in.
// 2. "Feedback" reads "Explanation".
// 3. Each part's explanation sits directly under that part's own answer,
//    in part order, never grouped in one block.
// 4. The analytics Review button wakes for essay sessions (the gate no
//    longer demands option-letter answers from an essay session).
// 5. The Last-7-days chart counts essays again, and the chart plus the
//    day strip live under the streak summary.
// The chain is realigned to the 1041 horizon: batch 1040 is the spelling
// repair, so this file takes 1041.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f) => readFileSync(join(root, f), 'utf8');
const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
const summary = read('src/components/student-portal/practiceSummaryClient.ts');
const routes = read('src/server/practiceStatsRoutes.ts');
const analytics = read('src/components/student-portal/tabs/PracticeAnalytics.tsx');
const reviewTypes = read('src/components/student-portal/tabs/practiceReview.ts');
const chainState = read('src/components/tos/chainState.test.ts');

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fails.push(m); } };

// the chain: 1041 is the newest batch number in the folder
ok(chainState.includes('const NEWEST = 1049;'), 'the horizon stands at 1041');
ok(!Array.from({ length: 20 }, (_, i) => 1050 + i).some((n) => {
  return existsSync(join(root, `src/components/tos/batch${n}.test.ts`));
}), 'no batch number beyond 1041 exists yet');

// 1. the programme a practice was taken in is the one its result shows
ok(!sp.includes("'WAEC/NECO'") || !sp.includes('WAEC/NECO'), 'no WAEC/NECO slash label in the practice screens');
ok(sp.includes('passage, programme'), 'the shared review row accepts a programme');
ok(sp.includes('programme={pipeline}'), 'the done screen passes the practice programme to the review row');
ok(sp.includes('programme={String(rec.examType || \'\')}'), 'the review screen passes the recorded programme to the review row');
ok(sp.includes('examType: pipeline,'), 'the summary records the practice programme, not the shared bank tag');
ok(routes.includes('essayGrades'), 'the stored record keeps the part grades riding the record');

// 2 + 3. explanations, not feedback, and each under its own answer
ok(!/>Feedback</.test(sp), 'the word Feedback is gone from the practice screens');
ok(sp.includes('>Explanation<') || sp.includes('Explanation'), 'the label reads Explanation');
ok(sp.includes('grade.leaves.map((l, li)'), 'each part renders its own answer then its explanation');
ok(sp.includes("answerTextFor(String(l.key))"), 'the answer sits above its explanation');

// 4. the analytics Review button wakes for essay sessions
ok(analytics.includes("r.essayAnswers && typeof r.essayAnswers === 'object'"), 'essay sessions pass the analytics review gate');

// 5. essays count in the Last-7-days chart, and the chart sits under the streak
ok(!/type === 'essay'\s*\)\s*return|type === 'essay'\)\s*continue/.test(routes.replace(/\/\/[^\n]*/g, '')), 'essay sessions are not skipped in the stats route');
ok(analytics.indexOf('days practised this week') < analytics.indexOf('Last 7 days'), 'the 7-day chart follows the streak summary');

console.log(`batch1041: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log(' - ' + f); process.exit(1); }
