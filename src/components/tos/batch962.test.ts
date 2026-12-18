// BATCH 962: the count dropdown returns for the passage topics. The user
// asked Fri 18 Dec 2026 ("yes I want it back") after batch 344 had made the
// selector step aside: a passage topic (comprehension, cloze passage,
// reading text) opens at its whole bank and a picked number trims whole
// passages, never splitting one, so the whole-bank ruling stands as the
// default and the choice comes back. The dropdown only offers counts whole
// passages fill exactly, and the batch 960 year/difficulty reset is
// untouched.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { drawSessionPick, passageKeyOf, passageServeStepOf } from '../../lib/qbPassages';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const root = process.cwd();

// The passage-size helper: the greatest common passage size of a pool.
const mkPassage = (topic: string, year: number, size: number) => Array.from({ length: size }, (_, i) => ({ id: `${topic}-${year}-${i}`, text: `stem ${i} of ${topic}`, subject: 'Use of English', topic, year }));
const comp = [...mkPassage('comprehension', 2020, 5), ...mkPassage('comprehension', 2021, 5), ...mkPassage('comprehension', 2022, 5), ...mkPassage('comprehension', 2023, 5)];
const cloze = [...mkPassage('cloze passage', 2020, 10), ...mkPassage('cloze passage', 2021, 10)];
ok(passageServeStepOf(comp) === 5, 'a comprehension pool steps by five');
ok(passageServeStepOf(cloze) === 10, 'a cloze pool steps by ten');
ok(passageServeStepOf([...comp, ...cloze]) === 5, 'a mixed pool steps by the common size');
ok(passageServeStepOf([]) === 0, 'an empty pool steps by zero');
ok(passageServeStepOf(mkPassage('Algebra', 2020, 5)) === 0, 'a non-Use-of-English pool steps by zero');

// The draw stays atomic: whole passages in, never split across the cut.
const groupsOf = (rows: { id: string; subject: string; topic: string; year: number }[]) => new Set(rows.map((q) => passageKeyOf(q))).size;
const complete = (rows: { id: string; subject: string; topic: string; year: number }[], size: number) => {
  const counts = new Map<string, number>();
  for (const q of rows) counts.set(passageKeyOf(q), (counts.get(passageKeyOf(q)) || 0) + 1);
  return Array.from(counts.values()).every((n) => n === size);
};
ok(drawSessionPick(comp, 20).length === 20, 'the whole bank still serves whole');
ok(groupsOf(drawSessionPick(comp, 20)) === 4 && complete(drawSessionPick(comp, 20), 5), 'the whole bank keeps every passage whole');
ok(drawSessionPick(comp, 10).length === 10 && groupsOf(drawSessionPick(comp, 10)) === 2 && complete(drawSessionPick(comp, 10), 5), 'a picked count trims whole passages');
ok(drawSessionPick(cloze, 20).length === 20 && groupsOf(drawSessionPick(cloze, 20)) === 2 && complete(drawSessionPick(cloze, 20), 10), 'a cloze count rides whole blocks');

// The practice room wires the rules.
const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
const lib = read('src/lib/qbPassages.ts');
ok(practice.includes('passageServeStepOf'), 'practice reads the passage step helper');
ok(lib.includes('export function passageServeStepOf'), 'the lib exports the passage step helper');
ok(practice.includes('n % passageStep === 0'), 'the dropdown offers only counts whole passages fill');
ok(practice.includes('Number(v) % passageStep !== 0'), 'the chips disable counts passages cannot fill');
ok(practice.includes('!lengthPickedRef.current && length !== String(serveMax)'), 'a passage topic opens at its whole bank');
ok(practice.includes('lengthTopicRef.current !== topic'), 'switching topics clears the pick');
ok((practice.match(/lengthPickedRef\.current = true;/g) || []).length >= 2, 'the restored setups keep their pick');
ok(practice.includes('picked = drawSessionPick<BankQuestion>(poolAll, requested, { stemGroupOf });'), 'the draw serves the picked count');
ok(practice.includes('count the student picks trims whole passages'), 'the draw comment carries the rule');
ok(!practice.includes('runs its whole bank: all'), 'the step-aside paragraph is gone');

// Chain horizon.
ok(!existsSync(join(root, 'src/components/tos/batch963.test.ts')), 'no batch 963 yet');
ok(!practice.includes('batch963'), 'no batch 963 yet in practice');
ok(!lib.includes('batch963'), 'no batch 963 yet in the lib');

console.log(`batch962: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  for (const f of fails) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
console.log('batch962: checks complete');
