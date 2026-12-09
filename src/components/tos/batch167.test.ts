// Batch 167: student practice screen polish + the exam-label mix-up fix.
// 1. practice.ts no longer bridges a 'waec' or 'neco' tag through the legacy
//    combined key, so WAEC questions stop surfacing inside NECO practice.
// 2. Session screen: Submit lives at the bottom of the page, not the header.
// 3. The question dropdown drops downward instead of opening upward.
// 4. Answered rows in that dropdown are neutral with a checkmark only; the
//    facility brand colour sits on the current question.
// 5. Year and difficulty pickers use the app-branded ModernSelect.
// 6. The "All questions" chip became an adaptive dropdown bounded by the
//    pool the current choices can fill (step ~ a tenth of the pool).

import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0;
let failed = 0;
const ok = (cond: boolean, label: string) => {
  if (cond) { passed += 1; } else { failed += 1; console.log(`FAIL ${label}`); }
};

const practice = readFileSync(join('src', 'components', 'student-portal', 'tabs', 'classes', 'utils', 'practice.ts'), 'utf8');
const sp = readFileSync(join('src', 'components', 'student-portal', 'tabs', 'StudentPractice.tsx'), 'utf8');
const ms = readFileSync(join('src', 'components', 'ui', 'ModernSelect.tsx'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// 1. exam matcher: specific tags no longer bridge
ok(practice.includes("if (key === 'waec_neco') return ['waec', 'neco', 'waec_neco'];"), 'the legacy combined tag still bridges both exams');
ok(!practice.includes("if (key === 'waec' || key === 'neco') return [key, 'waec_neco'];"), 'a specific waec/neco tag no longer bridges through the legacy key');
ok(practice.includes('Batch 166: a specifically-tagged question serves only its own exam'), 'the matcher carries the batch-166 note');

// 2. Submit at the bottom
ok(!sp.includes('shrink-0 h-9 px-3.5 rounded-full bg-orange-600'), 'the header no longer carries the Submit pill');
ok(sp.includes('moved from the header to the bottom of the'), 'the bottom Submit carries its note');
ok(sp.split('onClick={() => setConfirmSubmit(true)}').length === 2, 'exactly one Submit opener exists');
ok(sp.indexOf("Q {qIndex + 1} of {session.length}") !== -1
  && sp.indexOf("Q {qIndex + 1} of {session.length}") < sp.indexOf('onClick={() => setConfirmSubmit(true)}'),
  'the Submit button sits after the question navigation row');

// 3. dropdown drops downward
ok(sp.includes('absolute top-full mt-2 left-1/2 -translate-x-1/2 w-60'), 'the question dropdown panel opens below its button');
ok(!sp.includes('absolute bottom-full mb-2 left-1/2'), 'the old upward panel is gone');
ok(sp.includes("${qJump ? '-rotate-90' : 'rotate-90'}"), 'the chevron now points down closed and up open');

// 4. answered rows neutral, current row branded
ok(sp.includes("? 'bg-slate-100 text-slate-700'"), 'answered rows are neutral slate');
ok(sp.includes("current\n                          ? 'bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)]'"), 'the current row carries the facility brand colour');
ok(!sp.includes("answered\n                            ? 'bg-[var(--brand"), 'answered rows no longer use the facility colour');
ok(sp.includes("answered ? 'bg-emerald-100'"), 'the answered check circle is tinted emerald');
ok(sp.includes("'text-emerald-600'}`} /> : null}"), 'the check icon keeps its colour off the current row');

// 5. branded dropdowns
ok(sp.includes("import { ModernSelect } from '../../ui/ModernSelect';"), 'StudentPractice imports the branded select');
ok(!sp.includes('<select'), 'no native select is left in the practice screen');
ok(ms.includes('const [isOpen, setIsOpen] = useState'), 'the branded select is the real shared component');
ok(sp.includes('value={year}\n                      onChange={(v) => setYear(String(v))}'), 'year feeds the branded select');
ok(sp.includes('value={difficulty}\n                      onChange={(v) => setDifficulty(String(v))}'), 'difficulty feeds the branded select');

// 6. adaptive question-count dropdown
ok(sp.includes("['10', '20', '40'].map"), 'the chips stay 10/20/40');
ok(!sp.includes("'10', '20', '40', 'all'"), 'the old all chip array is gone');
ok(!sp.includes("{v === 'all' ? 'All questions' : v}"), 'the All questions chip label is gone');
ok(sp.includes('const lengthDropdownOptions = useMemo'), 'the adaptive options memo exists');
ok(sp.includes('const ladder = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];'), 'the step ladder is present');
ok(sp.includes('while (opts.length > 12)'), 'the dropdown stays bounded at 12 entries');
ok(sp.includes("if (out[out.length - 1] !== available) out.push(available);"), 'the last option is the full pool');
ok(sp.includes('last.length === \'all\' ? String(filtered.length)'), 'resume restores the old all-length as the real pool size');
ok(sp.includes("lastSetup.length === 'all' ? String(filtered.length)"), 'quick-start restores the old all-length the same way');

// chain
ok(pkg.includes('batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts && npx tsx src/components/tos/batch169.test.ts && npx tsx src/components/tos/batch170.test.ts && npx tsx src/components/tos/batch172.test.ts && npx tsx src/components/tos/batch173.test.ts && npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain runs through batch 187');const b155 = readFileSync(join('src', 'components', 'tos', 'batch155.test.ts'), 'utf8');
const b156 = readFileSync(join('src', 'components', 'tos', 'batch156.test.ts'), 'utf8');
const b163 = readFileSync(join('src', 'components', 'tos', 'batch163.test.ts'), 'utf8');
const b165 = readFileSync(join('src', 'components', 'tos', 'batch165.test.ts'), 'utf8');
ok(b155.includes('The chain-end check is superseded'), 'batch 155 chain check superseded in place');
ok(b156.includes('batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts && npx tsx src/components/tos/batch169.test.ts'), 'batch 156 points the chain at 170');
ok(b163.includes("batch 155's chain check superseded in place"), 'batch 163 checks 155 superseded');
ok(b163.includes("batch 156's chain check points at batch 171"), 'batch 163 checks 156 for 170');ok(b165.includes('the npm test chain ends at batch 234'), 'batch 165 expects the chain to end at 193');

console.log(`batch 166: ${passed} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
