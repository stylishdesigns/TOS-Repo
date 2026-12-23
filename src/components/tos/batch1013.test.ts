// BATCH 1013: the assessment calculator and the grading page right after
// submission. The old assessment calculator was a modal whose plus and times
// sat on same-colour keys, so the signs were hard to see; the paper now
// borrows the practice calculator the mock uses, floating above the exam bar
// for calculation subjects only. The grading page rendered the correct answer
// as a plain paragraph, so option text carrying math markup showed as raw
// code; it now renders through the same math-text layer the review page
// uses. The page also sits on the review's dark backdrop, so the white wash
// behind the cards is gone.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

// the chain rides forward
const chain = read('src/components/tos/chainState.test.ts');
ok(chain.includes('const NEWEST = 1048;'), 'the chain horizon records batch 1013');
ok(existsSync('src/components/tos/batch1012.test.ts'), 'batch 1012 is on the chain');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

// the calculator swap
const cbt = read('src/components/student-portal/tabs/CbtTab.tsx');
ok(!cbt.includes('CalculatorModal'), 'the old calculator modal is gone from the assessment');
ok(!cbt.includes('showCalculator'), 'the old calculator toggle is gone');
ok(cbt.includes("import { PracticeCalculator, isCalculationSubject } from './practiceCalculator';"), 'the assessment borrows the practice calculator');
ok(cbt.includes('const assessmentCalc = Boolean(selectedExam?.subjects?.some((s) => isCalculationSubject(s)));'), 'the gate reads the exam subjects like the mock');
ok(cbt.includes('<PracticeCalculator bottomClass="bottom-24" />'), 'the calculator floats above the exam bar like the mock');

// the grading page right after submission
ok(cbt.includes('fixed inset-0 z-50 bg-slate-950 text-slate-100 flex flex-col overflow-y-auto'), 'the grading page sits on the dark backdrop like the review');
ok(!cbt.includes('bg-white text-slate-900 flex flex-col'), 'the white wash is gone');
ok(cbt.includes('tracking-widest text-slate-400 px-1 flex items-center gap-2'), 'the explanations heading reads on the dark backdrop');
ok(cbt.includes('<MathText text={cleanOptionText(q.options[q.correctAnswer])} className="text-xs sm:text-sm text-emerald-300 font-bold pl-6" />'), 'the correct answer renders through the math-text layer like the review');
ok(cbt.split('cleanOptionText(q.options[q.correctAnswer])').length - 1 === 2, 'both the review and the grading page clean the correct answer');

// batch 211's own checks ride the new colours
const b211 = read('src/components/tos/batch211.test.ts');
ok(b211.includes('bg-slate-950 text-slate-100 flex flex-col'), 'batch 211 rides the dark grading page');
ok(b211.includes('tracking-widest text-slate-400 px-1'), 'batch 211 rides the readable heading');

console.log(`batch1013: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
