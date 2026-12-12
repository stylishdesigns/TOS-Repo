// Batch 407: the mock creation page works the MCQ part and the essay part
// separately. Once the subjects are picked (each with its exam day), two
// editor cards carry one count per subject each, both sharing the same exam
// day. The server stores mcq and essay per subject, gates the essay part to
// exams that take essays, and the readiness check says plainly that only the
// MCQ part builds into the paper until the essay pipeline ships.
import fs from 'fs';
import { existsSync } from 'fs';
import { join } from 'path';

const pass: string[] = [];
const fails: string[] = [];
const check = (cond: boolean, label: string) => {
  if (cond) pass.push(label); else fails.push(label);
};

const tm = fs.readFileSync('src/components/tos/TosMocks.tsx', 'utf8');
const routes = fs.readFileSync('src/server/mockRoutes.ts', 'utf8');

// --- frontend: two editors, one exam day ---
check(tm.includes('>MCQ questions<'), 'the MCQ editor card exists');
check(tm.includes('>Essay questions<'), 'the essay editor card exists');
check(tm.includes('aria-label="MCQ count"'), 'the MCQ count selector carries its own label');
check(tm.includes('aria-label="Essay count"'), 'the essay count selector carries its own label');
check(tm.includes('Essay and MCQ share the same exam day set above.'), 'the essay card says both types share the exam day');
check(!tm.includes('aria-label="Number of questions"'), 'the per-row questions selector is gone');
check(tm.includes("examQType !== 'mcq' && ("), 'the essay card shows only for exams that take essays');
check(tm.includes("examQType !== 'theory' && ("), 'the MCQ card shows only for exams that take MCQs');
check(tm.includes('Pick the subjects above first.'), 'the cards point back to the subject rows when empty');
check(tm.includes('Every subject needs at least one MCQ or essay question.'), 'a subject must carry at least one count');
check(tm.includes('MCQ question counts must be whole numbers from 0 to'), 'the MCQ count range is validated');
check(tm.includes('Essay question counts must be whole numbers from 0 to'), 'the essay count range is validated');
check(tm.includes('mcq: r.count, essay: r.essay'), 'the payload sends mcq and essay separately');
check(tm.includes('essay: String(s.essay ?? 0)'), 'editing a draft prefills its essay count');

// --- server: persistence and gates ---
check(routes.includes('essay: number;'), 'the stored subject carries an essay count');
check(routes.includes("(item as any)?.mcq) ? (item as any).mcq : Number((item as any)?.count)"), 'legacy callers map count to the MCQ part');
check(routes.includes("(item as any)?.essay) ? (item as any).essay : 0"), 'essay defaults to zero when absent');
check(routes.includes('needs at least one MCQ or essay question.'), 'the server refuses a subject with no questions at all');
check(routes.includes('takes MCQ questions only. Set the essay count to zero.'), 'an MCQ-only exam refuses essay counts');
check(routes.includes('{ subject, count: mcq, essay }'), 'the stored spec carries both counts');
check(routes.includes('questionSource, dates, exam.questionType'), 'the create route passes the exam\'s question type');
check(routes.includes("String(mock.examQuestionType || 'both')"), 'the edit route passes the stored question type');
check(routes.includes('total += mcq + essay;'), 'the total cap counts both parts');
check(routes.includes("code: 'essay-pending'"), 'readiness flags an essay part waiting for the pipeline');
check(routes.includes('Only the MCQ part builds into the paper until the essay pipeline ships.'), 'the readiness warning says what ships today');

// --- chain guards ---
check(existsSync('src/components/tos/batch406.test.ts') && existsSync('src/components/tos/batch407.test.ts'), 'batch407 is the newest chain file');
check(!Array.from({ length: 24 }, (_, i) => 408 + i).some((n) => existsSync(join('src/components/tos', `batch${n}.test.ts`))), 'no batch number beyond 407 exists yet');

if (fails.length) {
  console.error(`batch407: ${pass.length} passed, ${fails.length} failed`);
  for (const f of fails) console.error(` - ${f}`);
  process.exit(1);
}
console.log(`batch407: ${pass.length} passed - all checks pass`);
