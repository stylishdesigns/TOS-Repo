// BATCH 978: the mock exam mirrors the practice session's calculator and
// subject-scoped question sheet, and Use of English keeps its sectional
// order. The user asked Sat 19 Dec 2026: a floating calculator whenever the
// paper's subject combination carries a calculation subject (JAMB
// especially, WAEC/NECO the same, none when it does not), the question-number
// sheet lists only the subject on screen, and the 60-question Use of English
// block reads comprehension passages, then cloze passages, then the reading
// text before every other topic in that block.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const tm = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the floating calculator rides the exam screen ----
ok(tm.includes("import { PracticeCalculator, isCalculationSubject } from './practiceCalculator';"), 'the practice calculator is imported');
ok(tm.includes('const mockCalc = paper.questions.some((q: any) => isCalculationSubject(q?.subject));'), 'the gate reads the whole subject combination');
ok(tm.includes('{mockCalc ? <PracticeCalculator bottomClass="bottom-24" /> : null}'), 'the calculator renders on the exam screen');
ok(!tm.includes('mockCalcOnView'), 'the gate never narrows to the subject in view');

// ---- 2. the question sheet lists only the subject on screen ----
ok(tm.includes('const gridBlock = blocks.find((b) => idx >= b.start && idx <= b.end);'), 'the sheet finds the current subject block');
ok(tm.includes('{gridRange.map((i: number) => {'), 'the sheet walks only the block range');
ok(tm.includes('{gridSubject}</h3>'), 'the sheet titles the subject in view');
ok(!tm.includes('{paper.questions.map((_: Json, i: number) => {'), 'the whole-paper sheet walk is gone');
ok(!tm.includes('>All questions</h3>'), 'the All questions title is gone');

// ---- 3. Use of English keeps its sectional order ----
ok(tm.includes('if (/use of english/i.test(subject)) {'), 'the English block is found by name');
ok(tm.includes('out.push(...buckets[0], ...buckets[1], ...buckets[2], ...rest);'), 'comprehension, cloze, reading text, then the rest');
ok(tm.includes('/cloze/i.test(hay)'), 'cloze is its own bucket');
ok(tm.includes('/reading text|the life changer|wounds to wings|approved text/i.test(hay)'), 'the reading text keeps its keyword set');
ok(tm.includes('else if (/comprehension/i.test(hay)) buckets[0].push(qi);'), 'comprehension is its own bucket');

// ---- 4. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1057;'), 'the chain horizon records batch 978');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');
ok(read('src/components/tos/batch976.test.ts').includes('NEWEST = 1057'), 'the previous batch rides the new horizon');

console.log(`batch978: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
fails.forEach((m) => console.log(`  FAIL: ${m}`));
if (fails.length) process.exit(1);
