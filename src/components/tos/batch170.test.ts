// Batch 170: worked solution breakdown in review, floating calculator for
// calculation subjects during practice, superscript power formatting
// everywhere maths text is shown, analytics refetches on every visit (the
// batch-169 keep-mounted change had frozen it on stale numbers), the day
// strip and streak return above the subject graph, and the Recent practice
// list is gone.
import { readFileSync } from 'fs';
import { calcEvaluate, isCalculationSubject } from '../student-portal/tabs/practiceCalculator';

let passed = 0;
let failed = 0;
function ok(cond: boolean, msg: string) {
  if (cond) { passed += 1; console.log(`ok   ${msg}`); }
  else { failed += 1; console.log(`FAIL ${msg}`); }
}

const mathText = readFileSync('src/components/student-portal/tabs/MathText.tsx', 'utf8');
const calc = readFileSync('src/components/student-portal/tabs/practiceCalculator.tsx', 'utf8');
const practice = readFileSync('src/components/student-portal/tabs/StudentPractice.tsx', 'utf8');
const analytics = readFileSync('src/components/student-portal/tabs/PracticeAnalytics.tsx', 'utf8');
const wrapper = readFileSync('src/components/student-portal/tabs/CbtTabWrapper.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');
const b169 = readFileSync('src/components/tos/batch169.test.ts', 'utf8');
const b168 = readFileSync('src/components/tos/batch168.test.ts', 'utf8');

// ---- 1. Powers render as superscripts (MathText) ----
ok(mathText.includes("\\^\\(([^()]{1,12})\\)"), 'MathText handles bracketed exponents like x^(n-1)');
ok(mathText.includes("\\^([-+]?[0-9a-zA-Z]{1,6})"), 'MathText handles bare exponents like x^5 and x^-3');
ok(mathText.includes('<sup'), 'MathText renders exponents as <sup>');
ok(mathText.includes("as?: 'p' | 'span'"), 'MathText renders as a paragraph or inline span');
ok(practice.includes("import { MathText } from './MathText';"), 'practice imports MathText');
ok(practice.includes('<MathText text={q.text} className="text-sm font-bold text-slate-900 leading-relaxed whitespace-pre-wrap" />'), 'session question text renders powers');
ok(practice.includes('<MathText as="span" text={q.options[key] || \'\'} />'), 'session option text renders powers');
ok(practice.includes('<MathText text={q.explanation} className="text-xs text-slate-600 leading-relaxed font-medium whitespace-pre-wrap" />'), 'instant-feedback explanation renders powers');
ok(practice.includes('<MathText text={sq.text} className="text-sm font-bold text-slate-900 leading-snug whitespace-pre-wrap" />'), 'review row question renders powers');
ok(practice.includes("text={given ? `Your answer: ${given}. ${sq.options[given] || ''}` : 'Your answer: Not answered'}"), 'review row your-answer renders powers');
ok(practice.includes("text={`Correct answer: ${sq.correct}. ${sq.options[sq.correct] || ''}`}"), 'review row correct-answer renders powers');

// ---- 2. Worked solution breakdown in review ----
ok(practice.includes('>Solution</p>'), 'review rows carry a labelled Solution block');
ok(practice.includes('<MathText text={sq.explanation} className="text-xs text-slate-600 leading-relaxed font-medium whitespace-pre-wrap" />'), 'the Solution block shows the worked explanation');

// ---- 3. Floating calculator for calculation subjects ----
ok(calc.includes('/math|account|physic|chem|econom|commerce|book.?keep|further/i'), 'calculation subjects matched: maths, accounts, sciences, economics, commerce');
ok(isCalculationSubject('Mathematics') && isCalculationSubject('Further Mathematics') && isCalculationSubject('Physics') && isCalculationSubject('Chemistry'), 'maths and the sciences get the calculator');
ok(isCalculationSubject('Economics') && isCalculationSubject('Principles of Accounts') && isCalculationSubject('Financial Accounting') && isCalculationSubject('Commerce') && isCalculationSubject('Book Keeping'), 'money and business subjects get the calculator');
ok(!isCalculationSubject('Biology') && !isCalculationSubject('English Language') && !isCalculationSubject('Government') && !isCalculationSubject('Use of English'), 'non-calculation subjects stay calculator-free');
ok(!calc.includes('eval('), 'the calculator never uses eval()');
ok(calc.includes('Math.pow'), 'powers evaluate through Math.pow');
ok(calcEvaluate('2+3*4') === 14, 'precedence: 2+3*4 = 14');
ok(calcEvaluate('(2+3)*4') === 20, 'brackets: (2+3)*4 = 20');
ok(calcEvaluate('2^10') === 1024, 'powers: 2^10 = 1024');
ok(calcEvaluate('10/4') === 2.5, 'division: 10/4 = 2.5');
ok(Math.abs((calcEvaluate('2^0.5') as number) - Math.SQRT2) < 1e-9, 'decimal powers: 2^0.5 = sqrt(2)');
ok(calcEvaluate('2(3+4)') === 14, 'implicit multiplication: 2(3+4) = 14');
ok(calcEvaluate('-5+3') === -2, 'negative numbers work');
ok(calcEvaluate('5/0') === null, 'dividing by zero is refused, not crashed');
ok(calcEvaluate('2+') === null, 'a dangling operator is refused');
ok(calc.includes('data-testid="practice-calculator-button"'), 'a floating calculator button exists');
ok(calc.includes('fixed right-4 bottom-6 z-40'), 'the button sits at the bottom right of the screen');
ok(calc.includes('absolute bottom-16 right-0 w-64'), 'the panel opens above the button, clear of the submit button');
ok(calc.includes('= {preview}'), 'the display previews the result before = is pressed');
ok(practice.includes("import { PracticeCalculator, isCalculationSubject } from './practiceCalculator';"), 'practice wires in the calculator');
ok(practice.includes('session.every((sq) => isCalculationSubject(sq.subject))'), 'the calculator only appears when every question is a calculation subject');
ok(practice.includes('{sessionCalc ? <PracticeCalculator /> : null}'), 'the calculator renders inside the session screen');

// ---- 4. Analytics refetches on every visit (fresh practices show up) ----
ok(analytics.includes('active?: boolean;'), 'analytics accepts an active flag');
ok(analytics.includes('if (active === undefined || active) void load();'), 'the summary refetches every time the student opens Analytics');
ok(wrapper.includes("active={practiceView === 'analytics'}"), 'the wrapper passes the live Analytics state down');
ok(analytics.includes('flushPendingPracticeSummaries'), 'the load still flushes pending session summaries first');

// ---- 5. Day strip back, graph below it, Recent practice list gone ----
ok(analytics.includes('data-testid="practice-week"'), 'the Last 7 days day strip is back');
ok(analytics.includes('view.weekStrip.map'), 'the strip still walks the seven days');
ok(analytics.includes("'Practise today to start a streak.'"), 'the streak line is back');
ok(analytics.includes('data-testid="practice-subject-graph"'), 'the per-subject graph still exists');
ok(analytics.includes('Last 7 days by subject'), 'the graph carries its own heading below the day strip');
ok(analytics.includes('Grey means that subject has not been practised this week.'), 'the grey-note legend survives the move');
ok(analytics.indexOf('data-testid="practice-week"') < analytics.indexOf('data-testid="practice-subject-graph"'), 'the graph sits below the day streak');
ok(!analytics.includes('Recent practice</h4>'), 'the Recent practice list heading is gone');
ok(!analytics.includes('data-testid="practice-recent"'), 'the Recent practice card is gone');
ok(!analytics.includes('shortWeekday'), 'the list-only weekday helper is gone');
ok(analytics.includes("const list = (summary?.recent || []) as any[];"), 'Review still resolves past sessions from the recent store');

// ---- 6. Chain: the npm test chain now ends at batch 179 ----
ok(pkg.includes('batch169.test.ts && npx tsx src/components/tos/batch170.test.ts && npx tsx src/components/tos/batch172.test.ts && npx tsx src/components/tos/batch173.test.ts && npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
ok(b169.includes('ends at batch 234') && b169.includes('batch170.test.ts'), 'batch 169 points the chain at 170');
ok(b168.includes('The chain-end check is superseded'), 'batch 168 chain check superseded in place');

console.log(`batch170: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
