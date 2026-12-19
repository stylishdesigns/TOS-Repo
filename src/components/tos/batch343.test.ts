// Batch 343: the practice room's three fixes. (1) The approved reading text
// pins its title the way a passage panel pins its passage: the session's
// reading-text questions group into consecutive runs, the text's title is
// read from the bank's own questions (never hard-coded), and the strip stays
// on screen while the run's questions are up. (2) The bottom Submit button
// hugs its own text instead of stretching the full width, so the floating
// calculator on calculation subjects stays clear. (3) The floating question
// dropdown opens upward instead of downward.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

import { readingTextRunsOf, readingTextTitleOf } from '../../lib/qbPassages';

const root = join(import.meta.dirname, '..', '..', '..');
let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass += 1; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

// The title helper reads the pool's own questions. A pool that names an
// approved text shows that name everywhere; an unnamed pool keeps the plain
// topic label.
ok(readingTextTitleOf(['_Wounds to Wings_ is prescribed for which JAMB paper?']) === 'Wounds to Wings', 'a naming question yields the text title');
ok(readingTextTitleOf(['Who needed eye surgery in Chapter 11?']) === 'Reading text', 'an unnamed pool keeps the plain topic label');
ok(readingTextTitleOf(['the life changer question']) === 'The Life Changer', 'the other approved text is known too');

// Runs: consecutive reading-text questions form one batch; scattered singles
// are runs of one; other topics never join a run.
const rows = [
  { id: 'a', text: 'x', topic: 'Antonyms' },
  { id: 'b', text: 'About _Wounds to Wings_', topic: 'Reading Text' },
  { id: 'c', text: 'z', topic: 'Reading Text' },
  { id: 'd', text: 'w', topic: 'Synonyms' },
  { id: 'e', text: 'v', topic: 'Reading Text' },
];
const runs = readingTextRunsOf(rows);
ok(runs.get('b')?.first === 2 && runs.get('b')?.last === 3, 'a two-question run spans questions 2 to 3');
ok(runs.get('c') === runs.get('b'), 'both members share one run');
ok(runs.get('e')?.first === 5 && runs.get('e')?.last === 5, 'a scattered single is a run of one');
ok(runs.get('e')?.title === 'Wounds to Wings', 'the run title comes from the pool, not the run');
ok(runs.get('a') === undefined && runs.get('d') === undefined, 'other topics carry no run');

// The practice room wires the three fixes.
const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes('readingTextRunsOf(session as BankQuestion[], readingTextPoolTitleOf(questions))'), 'the session feeds the run grouping with the bank title');
ok(practice.includes('const readingInfo = readingRuns.get(q.id);'), 'the current question looks up its run');
ok(practice.includes(') : readingInfo ? ('), 'the reading-text title pins in the passage panel slot');
ok(practice.includes('comes from this text.'), 'a single-question run says where it comes from');
ok(practice.includes('from this text. It stays on screen while you work through them.'), 'a run states its range and the pin promise');
ok(practice.includes('>Reading text</span>'), 'the strip labels the topic');
ok(!practice.includes('w-full h-14 rounded-2xl bg-orange-600"'), 'no full-width session submit remains');
ok(practice.includes('inline-flex h-12 items-center justify-center px-8 rounded-2xl bg-orange-600'), 'the session submit hugs its own text');
ok(practice.includes('absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-60'), 'the question dropdown opens upward');
ok(!practice.includes('absolute top-full mt-2 left-1/2'), 'the downward panel position is gone');

// Batch 341's contract still holds: practice imports nothing from the draw
// helper and carries no reading cap.
ok(!practice.includes("from '../../../lib/qbReadingDraw'"), 'practice still reads no draw helper');

// Chain horizon.
ok(!existsSync(join(root, 'src/components/tos/batch345.test.ts')), 'no batch 344 yet');
ok(!practice.includes('batch345'), 'no batch 344 yet in practice');
ok(!read('src/lib/qbPassages.ts').includes('batch345'), 'no batch 344 yet in the lib');

console.log(`batch343: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  for (const f of fails) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
console.log('batch343: checks complete');
