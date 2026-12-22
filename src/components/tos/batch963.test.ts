// BATCH 963: the practice finish screen loses its wrong-answer jump and the
// count picker holds a real pick. The user asked Fri 18 Dec 2026: remove the
// "Review wrong answers" button shown when a practice ends, and fix the
// passage topics whose count was stuck at the whole bank. Batch 962 brought
// the dropdown back but never marked a chip or dropdown choice as a pick, so
// the whole-bank default clamped every pick straight back ("I could not
// select 10. I could not select 20."). Now the chips and the dropdown mark
// lengthPickedRef before the count lands, an unpicked topic still opens at
// its whole bank, and the done screen always shows the full review (wrong
// rows sorted first) with no wrong-only filter beside the header; the
// analytics review screen keeps its own.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { drawSessionPick } from '../../lib/qbPassages.ts';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const root = process.cwd();

const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');

// A picked count holds: the chips and the dropdown mark the pick first.
ok(practice.includes('onClick={() => { lengthPickedRef.current = true; setLength(v); }}'), 'the chips mark a real pick');
ok(practice.includes('onChange={(v) => { lengthPickedRef.current = true; setLength(String(v)); }}'), 'the dropdown marks a real pick');
ok((practice.match(/lengthPickedRef\.current = true;/g) || []).length === 4, 'exactly four pick marks: quick start, prefill, chips, dropdown');
ok(practice.includes('!lengthPickedRef.current && length !== String(serveMax)'), 'an unpicked topic still opens at its whole bank');
ok(practice.includes('lengthTopicRef.current !== topic'), 'switching topics still clears the pick');

// The draw itself is untouched: whole passages across any cut.
const mkPassage = (topic: string, year: number, size: number) => Array.from({ length: size }, (_, i) => ({ id: `${topic}-${year}-${i}`, text: `stem ${i} of ${topic}`, subject: 'Use of English', topic, year }));
const comp = [...mkPassage('comprehension', 2020, 5), ...mkPassage('comprehension', 2021, 5)];
const drawn = drawSessionPick(comp, 10);
ok(drawn.length === 10 && new Set(drawn.map((q) => q.year)).size === 2, 'a picked count still trims whole passages');

// The finish screen: no review-wrong-answers button, no wrong-only filter.
ok(!practice.includes('Review wrong answers'), 'the review wrong answers button is gone');
ok((practice.match(/Wrong only/g) || []).length === 1, 'the wrong-only filter survives only on the analytics review screen');
ok(practice.includes('const visibleRows = reviewRows;'), 'the done screen always shows the full review');
ok(practice.includes('id="practice-review"'), 'the review header keeps its anchor');
ok(practice.includes('Practise again') && practice.includes('Choose another topic'), 'the finish actions stay');

// Chain horizon.
ok(read('src/components/tos/chainState.test.ts').includes('const NEWEST = 1039;'), 'the chain horizon records batch 963');
ok(!existsSync(join(root, 'src/components/tos/batch964.test.ts')), 'no batch 964 yet');
ok(!practice.includes('batch964'), 'no batch 964 yet in practice');

console.log(`batch963: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  for (const f of fails) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
console.log('batch963: checks complete');
