// Batch 331: the answer-spread repair. The seeded bank and the first
// generated imports landed the correct answer on one letter far too often
// (Physics: 396 of 400 on A; Mathematics: 355 of 480 on A), so the option
// letter itself gave the answer away. Two repairs ship from the Library
// screen: a shuffle that re-homes each question's correct option text under
// a fresh letter (deterministic per question, nothing else on the question
// changes, self-referencing and duplicate-text questions left alone), and a
// legacy-subject purge for entries that carry a different capitalisation
// than the registry name ('CHEMISTRY' beside 'Chemistry'), which the
// per-topic clear never reached. Both are dry-run first and confirm-gated.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { shuffleMcqOptions, hasSelfRefOption, hasDuplicateOptionTexts, mulberry32, hashSeed } from '../../utils/optionShuffle';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');

// 1. The pure shuffle keeps the question intact and re-homes the answer.
const base = [
  { key: 'A', text: 'Paris' }, { key: 'B', text: 'Lagos' },
  { key: 'C', text: 'Cairo' }, { key: 'D', text: 'Rome' },
];
const first = shuffleMcqOptions(base, 'A', mulberry32(hashSeed('q1')));
ok(!!first, 'the shuffle returns a plan for a well-formed question');
if (first) {
  ok(first.options.map((o) => o.text).sort().join('|') === 'Cairo|Lagos|Paris|Rome', 'the four option texts survive the shuffle unchanged');
  ok(first.options.find((o) => o.key === first.correct)?.text === 'Paris', 'the correct letter now points at the original correct text');
  ok(first.options.every((o, i) => o.key === base[i].key), 'the option keys keep their A-D order');
  const again = shuffleMcqOptions(base, 'A', mulberry32(hashSeed('q1')));
  ok(!!again && again.correct === first.correct && again.options.map((o) => o.text).join('|') === first.options.map((o) => o.text).join('|'), 'the shuffle is deterministic per question');
}
const counts: Record<string, number> = {};
for (let i = 0; i < 400; i++) {
  const r = shuffleMcqOptions(base, 'A', mulberry32(hashSeed('spread' + i)));
  if (r) counts[r.correct] = (counts[r.correct] || 0) + 1;
}
ok(Object.keys(counts).length === 4, 'across 400 seeds the answer lands on all four letters');
ok(Math.max(...Object.values(counts)) <= 160, 'no single letter takes more than 40% of 400 shuffles');

// 2. The skip guards leave the questions that cannot move.
ok(hasSelfRefOption([{ key: 'A', text: '2' }, { key: 'B', text: 'none of these' }]), 'self-referencing options are detected');
ok(!hasSelfRefOption(base), 'plain options pass the self-reference check');
ok(hasDuplicateOptionTexts([{ key: 'A', text: 'x' }, { key: 'B', text: 'x' }, { key: 'C', text: 'y' }, { key: 'D', text: 'z' }]), 'duplicate option texts are detected');
ok(shuffleMcqOptions([{ key: 'A', text: '1' }, { key: 'B', text: '2' }, { key: 'C', text: 'all of the above' }, { key: 'D', text: '4' }], 'C', mulberry32(1)) === null, 'a question with "all of the above" is left alone');
ok(shuffleMcqOptions(base.slice(0, 3), 'A', mulberry32(1)) === null, 'a question without four options is left alone');

// 3. The server routes are confirm-gated and mirror the house patterns.
const lib = readFileSync(join(root, 'src/server/questionBankLibrary.ts'), 'utf8');
ok(lib.includes("app.post('/api/tos/questionbank/shuffle-options'"), 'the shuffle route exists');
ok(lib.includes("app.post('/api/tos/questionbank/purge-subject'"), 'the purge route exists');
ok(lib.includes("'SHUFFLE-OPTIONS'") && lib.includes("'PURGE-SUBJECT'"), 'both routes are confirm-gated');
ok(lib.includes("String(d.status || '') === 'removed'") && lib.includes('return;'), 'removed questions are skipped, never shuffled twice');
ok(lib.includes("enrichFields({ kind, examType: d.examType"), 'shuffled questions are re-hashed so duplicate checks stay honest');
ok(lib.includes("status: 'removed', prevStatus: prev, removedAt: now, removedByUid: caller.uid, updatedAt: now"), 'the purge soft-removes with the same restore window as any removal');
ok(lib.includes('acc.flush(batch, kind)'), 'counter ops ride the purge batches');
ok(lib.includes("batch.update(u.ref, u.next)"), 'the shuffle writes only the option fields it changed');

// 4. The Library screen carries the two repair forms, dry run first.
const screen = readFileSync(join(root, 'src/components/tos/TosQuestionLibrary.tsx'), 'utf8');
ok(screen.includes('shuffle-options') && screen.includes('purge-subject'), 'the Library screen calls both routes');
ok(screen.includes('Dry run shuffle') && screen.includes('Shuffle for real'), 'the shuffle form offers dry run then the real run');
ok(screen.includes('Dry run purge') && screen.includes('Retire for real'), 'the purge form offers dry run then the real run');
ok(screen.includes('whitespace-pre-wrap'), 'the result block keeps its line breaks');

// 5. The util module is pure and standalone.
const util = readFileSync(join(root, 'src/utils/optionShuffle.ts'), 'utf8');
ok(!/\nimport /.test(util), 'the option-shuffle helper imports nothing');

// 6. Chain guard.
ok(!existsSync(join(root, 'src/components/tos/batch341.test.ts')), 'no batch 341 yet');

console.log(`batch331: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch331: checks complete`);
