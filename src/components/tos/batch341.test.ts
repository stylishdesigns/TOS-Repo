// Batch 341: practice shows all the questions, the approved reading text
// included. The user's Fri 18 Dec 2026 revision moves the random-10 draw to
// mocks only: student practice serves the reading-text topic in full (154
// questions) and the mixed pool carries no reading cap. Mocks keep their ten
// reading-text questions per paper and the assessment picker keeps its draw.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(import.meta.dirname, '..', '..', '..');
let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass += 1; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(!practice.includes("from '../../../lib/qbReadingDraw'"), 'practice no longer reads the draw helper');
ok(!practice.includes('readingTextActive'), 'the reading-text draw path is gone from practice');
ok(!practice.includes('readingCap'), 'the mixed pool carries no reading cap');
ok(!practice.includes('drawReadingText'), 'no practice path draws a random 10');
ok(!practice.includes('READING_TEXT_DRAW'), 'the draw constant is gone from practice');
ok(practice.includes('drawSessionPick<BankQuestion>(poolAll, requested'), 'every topic rides the one session draw');
ok(practice.includes('allTopicsServeMax(filtered as BankQuestion[])'), 'the pool itself bounds the length dropdown');
ok(practice.includes('practice serves the whole bank'), 'the ruling note rides the draw');
ok(practice.includes('const passageSplits = useMemo(() => buildPassageSplits(session as BankQuestion[]), [session]);'), 'passages still pin in practice');
ok(practice.includes('Batch 341: the pool itself bounds the length'), 'the dropdown note carries its batch');

// Mocks are untouched: the daily generator keeps its ten reading-text
// questions per paper.
const daily = read('src/lib/mockAutomationDaily.ts');
ok(daily.includes("{ key: 'readingText', want: 10 }"), 'the daily generator keeps its ten reading-text questions');

// The assessment picker (tutor and admin) keeps its random 10 through the
// bank loader.
const loader = read('src/lib/bankLoader.ts');
ok(loader.includes('...drawReadingText(reading)'), 'the assessment picker keeps its random 10');
ok(loader.includes('isReadingTextTopic(row.topic)'), 'the assessment cap still finds reading-text rows');

// The shared draw helper keeps the atomic passage blocks batch 340 gave it.
const lib = read('src/lib/qbPassages.ts');
ok(lib.includes('export function splitPassageGroup'), 'passage groups still split atomically');
ok(lib.includes('export function drawSessionPick'), 'the session draw helper is still there');

// Chain horizon.
ok(!practice.includes('batch345'), 'no batch 344 yet');
ok(!lib.includes('batch345'), 'no batch 344 yet');

console.log(`batch341: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  for (const f of fails) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
console.log('batch341: checks complete');
