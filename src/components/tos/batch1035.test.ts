// Batch 1035: the essay answering and marking screens get the four changes
// the user ruled on Tue 22 Dec 2026 after the marking mockup ("go on"):
// (1) the math symbol bar only shows on calculation subjects, the same gate
// the calculator already uses, on practice and on the CBT essay screen;
// (2) marking stops being a silent static chip: a live card with a spinning
// ring, pulsing dots and a three-stage progress bar takes the marks' slot;
// (3) the AI feedback label drops "AI" and the feedback reads as separate
// per-part sections with each part's status, not one joined block.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1043;'), 'the horizon stands at 1037');
ok(!Array.from({ length: 20 }, (_, i) => 1044 + i).some((n) => {
  return existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`));
}), 'no batch number beyond 1041 exists yet');

// 1+2. the symbol bar is gated behind a calc prop in the shared essay component
const eq = read('src/components/common/EssayQuestion.tsx');
ok(eq.includes('calc?: boolean;'), 'EssayQuestion takes a calc prop');
ok(eq.includes('calc = false,'), 'calc defaults off for every existing caller');
ok(eq.includes('{calc && ('), 'the symbol bar renders only when calc is on');
ok(eq.indexOf('{calc && (') < eq.indexOf('<textarea'), 'the gate wraps the bar, not the textarea');
ok(eq.includes('calculation subjects, like the calculator'), 'the gate carries the ruling comment');

// practice attempt passes the question's own subject through the same gate the calculator uses
const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(sp.includes('calc={isCalculationSubject(q.subject)}'), 'practice essays gate the bar by subject');
ok(sp.includes("import { PracticeCalculator, isCalculationSubject } from './practiceCalculator'"), 'the gate rides the calculator import already in the file');

// CBT attempt (assessments and mocks) passes the same gate
const cbt = read('src/components/student-portal/tabs/CbtTab.tsx');
ok(cbt.includes('calc={isCalculationSubject(currentQ.subject)}'), 'the CBT essay screen gates the bar by subject');
ok(cbt.includes('isCalculationSubject'), 'CbtTab imports the calculator gate');

// 3. the marking card: three rotating stages, spinning ring, pulsing dots, progress bar
ok(sp.includes('const MARKING_STAGES'), 'the marking card holds its stage list');
for (const t of ['Grading your essay', 'Collating your marks', 'Preparing your feedback']) {
  ok(sp.includes(`'${t}'`), `the card rotates through "${t}"`);
}
ok(sp.includes('animate-spin'), 'the card carries a spinning ring');
ok(sp.includes("style={{ animationDelay: '150ms' }}"), 'the dots pulse in sequence');
ok(sp.includes("setInterval(() => setStage((s) => (s + 1) % MARKING_STAGES.length), 2600)"), 'the stages rotate on a timer');
ok(sp.includes("transition-all duration-700"), 'the progress bar moves between stages');
ok(sp.includes("{essayMarking ? <EssayMarkingCard /> : null}"), 'the card takes the marks\' slot while marking runs');

// 4. the label reads Explanation and sits under each part's own answer
//    (batch 1040 amended the batch 1035 wording and layout, user ruled)
ok(!sp.includes('AI feedback'), 'the "AI feedback" label is gone');
ok(!sp.includes('>Feedback</p>'), 'the old Feedback label is gone');
ok(sp.includes('>Explanation</span>'), 'the label reads Explanation');
ok(sp.includes("answerTextFor(String(l.key)) || 'Not answered'"), 'each part shows the answer above its explanation');
ok(sp.includes('{Number(l.got)}/{Number(l.max)} marks'), 'each part carries its own marks chip');
ok(sp.includes("Number(l.got) >= Number(l.max) && Number(l.max) > 0 ? 'bg-emerald-100"), 'full parts read green');
ok(sp.includes("Number(l.got) <= 0 ? 'bg-rose-100"), 'zero parts read red');
ok(!sp.includes("slice(0, 2).join(' ')"), 'the joined first-two-leaves blob is gone');
ok(sp.includes("marking ? 'bg-slate-100 text-slate-500 animate-pulse'"), 'the row chip pulses while marking waits');

if (fails.length) {
  console.error(`batch1035: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.error('  FAIL ' + f);
  process.exit(1);
}
console.log(`batch1035: ${pass} checks, all passed`);
