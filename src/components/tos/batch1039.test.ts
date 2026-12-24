// Batch 1039: every essay question carries exactly 10 marks in total, and the
// AI divides those 10 across the essay's parts when it marks. The user ruled
// this flat total (Tue 22 Dec 2026) after the Civic Education essay came back
// marked on a bigger paper than the header counted: batch 1037 made the
// marker read the question's own stored total, and this batch replaces that
// source with one flat 10 in every reader - the route grader, the local
// fallback, the practice header, summary and marking request, the mock essay
// marker, the mock essay fold, and the marker's own instructions.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1058;'), 'the chain horizon records batch 1039');
ok(existsSync(join(process.cwd(), 'src/components/tos/batch1038.test.ts')), 'batch 1038 sits directly below');
let stale = 0;
for (let n = 1059; n <= 1056; n++) { if (existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, `no batch beyond 1049 exists (found ${stale})`);

// both grading paths mark every essay out of the flat 10
const grader = read('src/utils/essayGrading.ts');
ok(grader.includes('export const ESSAY_TOTAL_MARKS = 10;'), 'the flat 10 lives in one constant');
ok((grader.match(/const maxMarks = ESSAY_TOTAL_MARKS;/g) || []).length === 2, 'route and local graders both mark out of 10');
ok(!grader.includes('storedMarks'), 'no grading path reads the stored totals');
ok(!grader.includes('essayMarksPerQuestion ?? 20'), 'the wrapper fallback totals are gone');
ok(grader.includes('const totalEssayMarks = ESSAY_TOTAL_MARKS * essayQuestions.length;'), 'the route total is 10 per essay');

// the practice screen counts the same flat 10
const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(sp.includes('const essayMarksOfRow = (_sq?: any): number => PRACTICE_ESSAY_MARKS;'), 'practice answers the flat 10 from one helper');
ok(sp.includes('totalEssayMarks: PRACTICE_ESSAY_MARKS * quizQs.length'), 'the practice marking request carries 10 per essay');
ok(!sp.includes('saved <= 50'), 'the stored totals no longer seed the practice marks');

// the mock essay path marks out of 10 and folds 10
const mockRoutes = read('src/server/studentMockRoutes.ts');
ok((mockRoutes.match(/const marks = MOCK_ESSAY_TOTAL;/g) || []).length === 2, 'the mock marker and the mock fold both read 10');
ok(!mockRoutes.includes('Number(k.marks) > 0 ? Number(k.marks) : 20'), 'the mock paper totals no longer decide');

const math = read('src/server/mockEssayMath.ts');
ok(math.includes('return 10;'), 'the mock essay math answers the flat 10');

// the marker's own instructions name the flat 10
const marker = read('src/server/essayMarking.ts');
ok(marker.includes('Every essay here carries 10 marks in total'), 'the marker instructions name the flat 10');

console.log(`batch1039: ${pass} passed${fails.length ? `, ${fails.length} FAILED:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) process.exit(1);
