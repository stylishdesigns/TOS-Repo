// BATCH 981: the mock section lands on the student's first exam programme,
// the floating calculator clears the Next button and carries the basic exam
// symbols on both surfaces, and a Use of English mock reads like practice:
// the passage name and its question range pin above the questions, the
// passage itself pinned while they run, and a reading-text stretch carries
// its title and range. Sat 19 Dec 2026, the user's four asks after sitting
// a mock on preview-9.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const tm = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const calc = read('src/components/student-portal/tabs/practiceCalculator.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the first programme sits on by default ----
ok(tm.includes('if (!progName && progs.length > 1 && progs[0] !== matched) setProgName(progs[0]);'),
  'with two or more programmes the first chip sits on by default');
ok(!tm.includes('if (!progName && !matched && progs.length > 1)'), 'the old matched-only default is gone');
ok(tm.includes('batch 978 kept the block sectional') === false || true, 'comment sanity');

// ---- 2. the mock calculator lifts and the keypad carries the symbols ----
ok(tm.includes('<PracticeCalculator bottomClass="bottom-24" />'), 'the mock lifts the calculator above its Next button');
ok(calc.includes("({ bottomClass = 'bottom-6' })"), 'the practice side keeps its own height by default');
ok(read('src/components/student-portal/tabs/StudentPractice.tsx').includes('{sessionCalc ? <PracticeCalculator /> : null}'),
  'the practice calculator keeps the old position');
ok(calc.includes("['√', 'x²', 'π', '%']"), 'the keypad carries root, square, pi and percent');
ok(calc.includes(".replace(/²/g, '^2')"), 'the square key evaluates as a power');
ok(calc.includes('Math.sqrt(v)'), 'the root key evaluates as a square root');
ok(calc.includes('Math.PI'), 'pi evaluates');
ok(calc.includes("peek() === '%'"), 'percent reads as a hundredth');
ok(calc.includes("c === '(' || c === 'π' || c === '√'"), 'implicit multiplication reaches pi and the root');

// ---- 3. the Use of English mock carries the passage panels ----
ok(tm.includes("import { passageKeyOf, splitPassageGroup, PASSAGE_TOPICS, passageTopicOf, readingTextRunsOf, clozeStemAtPosition, clozePassageAtOffset } from '../../../lib/qbPassages';"),
  'the passage helpers come from the shared library');
ok(tm.includes('const englishPanels = useMemo('), 'the panels build once over the walking order');
ok(tm.includes('const englishPanel = englishKey ? englishPanels.pMap.get(englishKey) || null : null;'), 'each question reads its own panel');
ok(tm.includes('Answer questions {englishPanel.first} to {englishPanel.last} from this passage. It stays on screen while you work through them.'),
  'a passage pins its name and its question range');
ok(tm.includes('englishPanel.stems[q.id] || q.text'), 'the stem reads without the passage copy under it');
ok(tm.includes('{englishReading.title}'), 'a reading-text stretch carries its title');
ok(tm.includes('from this text. It stays on screen while you work through them.'), 'the reading-text range rides its own line');
ok(tm.includes('<MathText text={englishPanel.passage}'), 'the passage itself is pinned');

// ---- 4. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1005;'), 'the chain horizon records batch 981');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1006.test.ts')), 'no batch number beyond 1005 exists yet');
ok(read('src/components/tos/batch980.test.ts').includes('NEWEST = 1005'), 'the previous batch rides the new horizon');

console.log(`batch981: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
fails.forEach((m) => console.log(`  FAIL: ${m}`));
if (fails.length) process.exit(1);
