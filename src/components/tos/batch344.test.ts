// Batch 344: the practice room's serving rules, per the user's Fri 18 Dec
// evening ruling. (1) All-topics sessions below the 40-question cutoff never
// carry the passage family: comprehension, cloze passage and reading text
// stay out of the draw, which fills from the other topics only; at 40 and
// above they return. (2) A passage topic picked on its own serves its whole
// bank with no length cut: every cloze passage, every comprehension passage,
// the whole reading-text pool, passages riding whole. (3) The reading-text
// strip's title is read from the whole bank's reading-text rows, so a run
// with no naming question still shows the book's name.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

import { ALL_TOPICS_PASSAGE_MIN, drawSessionPick, isPassageFamilyRow, passageFamilyTopicOf, readingTextPoolTitleOf, readingTextRunsOf } from '../../lib/qbPassages';

const root = join(import.meta.dirname, '..', '..', '..');
let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass += 1; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

// The family helper recognises the three topics by name and nothing else.
ok(passageFamilyTopicOf('comprehension') === 'comprehension', 'comprehension rides the family');
ok(passageFamilyTopicOf('Cloze Passage') === 'cloze passage', 'cloze passage rides the family');
ok(passageFamilyTopicOf('Reading Text') === 'reading text', 'reading text rides the family');
ok(passageFamilyTopicOf('Antonyms') === '' && passageFamilyTopicOf('Sentence Completion') === '', 'plain topics stay outside the family');
ok(isPassageFamilyRow({ topic: 'reading text' }) && !isPassageFamilyRow({ topic: 'Synonyms' }) && !isPassageFamilyRow(null), 'rows and nulls classify safely');
ok(ALL_TOPICS_PASSAGE_MIN === 40, 'the all-topics passage cutoff is 40');

// The pool title reads the whole bank, not the served run: the naming
// questions are a handful of the bank's rows, so a short run can hold none.
const bankRows = [
  { topic: 'Reading Text', text: 'How many chapters are in the novel as studied?' },
  { topic: 'Reading Text', text: 'What does the title _Wounds to Wings_ suggest?' },
  { topic: 'Antonyms', text: 'Choose the word opposite in meaning.' },
];
ok(readingTextPoolTitleOf(bankRows) === 'Wounds to Wings', 'the pool title comes from the bank, not the run');
ok(readingTextPoolTitleOf([{ topic: 'Reading Text', text: 'Who needed eye surgery?' }]) === 'Reading text', 'an unnamed pool keeps the plain label');
const runOnly = [
  { id: 'a', text: 'plain stem one', topic: 'Reading Text' },
  { id: 'b', text: 'plain stem two', topic: 'Reading Text' },
];
ok(readingTextRunsOf(runOnly, 'Wounds to Wings').get('a')?.title === 'Wounds to Wings', 'a naming pool overrides the run title');
ok(readingTextRunsOf(runOnly).get('a')?.title === 'Reading text', 'an unnamed pool keeps the plain label');

// The draw: the slimmed all-topics pool holds the plain topics only, and at
// the cutoff the passage family returns with its blocks whole.
const mk = (n: number, topic: string) => Array.from({ length: n }, (_, i) => ({ id: `${topic}-${i}`, text: `stem ${i} of ${topic}`, subject: 'Use of English', topic }));
const pool = [...mk(40, 'Antonyms'), ...mk(40, 'Synonyms'), ...mk(20, 'comprehension'), ...mk(20, 'cloze passage'), ...mk(20, 'reading text')];
const slimPool = pool.filter((sq) => !isPassageFamilyRow(sq));
ok(slimPool.length === 80, 'the slimmed all-topics pool holds the plain topics only');
ok(drawSessionPick(slimPool, 30).length === 30, 'a below-cutoff session still serves its length');
ok(drawSessionPick(pool, 40).some((q) => isPassageFamilyRow(q)), 'at the cutoff the passage family returns');

// The practice room wires the rules.
const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes("const passageTopicPick = topic !== 'all' && passageFamilyTopicOf(topic) !== '';"), 'the passage-topic pick is recognised');
ok(practice.includes("picked = drawSessionPick<BankQuestion>(poolAll, requested, { stemGroupOf });") && practice.includes('count the student picks trims whole passages'), 'a passage topic trims whole passages to the picked count, whole bank by default');
ok(practice.includes('requested >= ALL_TOPICS_PASSAGE_MIN'), 'the all-topics cutoff gates the draw');
ok(practice.includes('!isPassageFamilyRow(sq)'), 'the draw slims the passage family out');
ok(practice.includes('readingTextPoolTitleOf(questions)'), 'the run title reads the whole bank');
ok(!practice.includes('runs its whole bank: all'), 'the ready screen shows the count selector for passage topics again');

// Batch 343's fixes stay in place.
ok(practice.includes('inline-flex h-12 items-center justify-center px-8 rounded-2xl bg-orange-600'), 'the session submit still hugs its own text');
ok(practice.includes('absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-60'), 'the question dropdown still opens upward');
ok(!practice.includes("from '../../../lib/qbReadingDraw'"), 'practice still reads no draw helper');

// Chain horizon.
ok(!existsSync(join(root, 'src/components/tos/batch345.test.ts')), 'no batch 345 yet');
ok(!practice.includes('batch345'), 'no batch 345 yet in practice');
ok(!read('src/lib/qbPassages.ts').includes('batch345'), 'no batch 345 yet in the lib');

console.log(`batch344: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  for (const f of fails) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
console.log('batch344: checks complete');
