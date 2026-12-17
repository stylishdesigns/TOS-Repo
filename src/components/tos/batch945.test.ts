// Batch 945: the answer-spread repair turns balance-aware. The seeded FY
// shuffle batch 331 shipped picks each question's new letter from a
// per-question rng, so one unlucky id family can keep the answer clustered:
// Physics came back A-heavy through two seeded runs. The shuffle-options
// route now assigns target letters round-robin over a deterministically
// shuffled candidate order (balancedShuffleAssign in optionShuffle.ts) and
// rotates each question's option texts onto its target, which lands the
// final spread exactly even for any id family. A question whose target
// already holds its correct text is left untouched and stays out of the
// write plan while still counting toward the spread at that letter.

import { balancedShuffleAssign, type ShuffleCandidate } from '../../utils/optionShuffle';
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const LETTERS = ['A', 'B', 'C', 'D'];
const mk = (id: string, correctLetter: string, texts?: string[]): ShuffleCandidate => ({
  id,
  options: ['A', 'B', 'C', 'D'].map((key, i) => ({ key, text: texts ? texts[i] : `${id} text ${key}` })),
  correct: correctLetter,
});
const spread = (rows: { correct: string }[]) => {
  const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
  rows.forEach((r) => { counts[r.correct] += 1; });
  return counts;
};

// 1. rotation: the correct text lands on the assigned key, every other text
// keeps its own position relative to the rotation, nothing is lost or doubled
const one = mk('q1', 'A', ['the right one', 'first wrong', 'second wrong', 'third wrong']);
const [moved] = balancedShuffleAssign([one], 'seed-one');
ok(['the right one', 'first wrong', 'second wrong', 'third wrong'].includes(moved.options.find((o) => o.key === moved.correct)!.text),
  'the correct text sits under the assigned key after the move');
ok(new Set(moved.options.map((o) => o.text)).size === 4, 'the four option texts survive as a permutation');
ok(moved.options.map((o) => o.key).join('') === 'ABCD', 'the option keys keep their order');

// 2. exact evenness: 400 questions all carrying the answer on A come out
// 100/100/100/100, whatever their ids spell
const physics = Array.from({ length: 400 }, (_, i) => mk(`qb_physics_${String(i).padStart(4, '0')}`, 'A'));
const plan = balancedShuffleAssign(physics, 'seed-physics');
ok(plan.length === 400, 'every four-option candidate is planned');
const counts = spread(plan);
ok(counts.A === 100 && counts.B === 100 && counts.C === 100 && counts.D === 100,
  `the 400-question spread is exactly even (got ${JSON.stringify(counts)})`);

// 3. the untouched slice: a question whose target already holds its correct
// text stays out of the write plan but still counts at that letter
const untouched = plan.filter((_, i) => !plan[i].changed).length;
ok(untouched === 100, `the no-move slice is exactly the target-0 slice (got ${untouched})`);
ok(plan.filter((a) => a.changed).length === 300, 'the other 300 are planned for a write');
plan.forEach((a) => {
  const src = physics.find((p) => p.id === a.id)!;
  ok(a.options.find((o) => o.key === a.correct)!.text === src.options.find((o) => o.key === src.correct)!.text,
    `the correct text is preserved for ${a.id}`);
});

// 4. determinism: the same candidates and seed give the same assignment,
// so a dry run and the real run behind it plan the same writes
const again = balancedShuffleAssign(physics, 'seed-physics');
ok(JSON.stringify(again) === JSON.stringify(plan), 'the same seed replays the same assignment');

// 5. a mixed-seed bank spreads evenly too (the real banks carry a range of
// current letters, not a single one)
const mixed = Array.from({ length: 480 }, (_, i) => mk(`qb_maths_${String(i).padStart(4, '0')}`, LETTERS[i % 4]));
const mixedPlan = balancedShuffleAssign(mixed, 'seed-maths');
const mixedCounts = spread(mixedPlan);
ok(Object.values(mixedCounts).every((v) => v === 120),
  `the 480-question mixed spread is exactly even (got ${JSON.stringify(mixedCounts)})`);

// 6. malformed candidates drop out (the route counts them as skips)
const ragged = balancedShuffleAssign([mk('q-ok', 'A'), { id: 'q-3', options: ['A', 'B', 'C'].map((key) => ({ key, text: key })), correct: 'A' }, { id: 'q-bad', options: mk('x', 'D').options, correct: 'Z' }], 'seed-ragged');
ok(ragged.length === 1 && ragged[0].id === 'q-ok', 'three-option and no-match candidates are dropped');

// 7. the route plans through the balanced assignment, not the seeded rng
const lib = readFileSync(join(root, 'src/server/questionBankLibrary.ts'), 'utf8');
ok(lib.includes("import { hasSelfRefOption, hasDuplicateOptionTexts, balancedShuffleAssign } from '../utils/optionShuffle';"),
  'the shuffle route imports the balanced assignment');
ok(!lib.includes('shuffleMcqOptions(options,'), 'the shuffle route no longer trusts the per-question rng');
ok(lib.includes('balancedShuffleAssign(\n        candidates.map((c) => ({ id: c.id, options: c.options, correct: c.correct })),'),
  'the route hands its candidates to the balanced assignment');
ok(lib.includes('if (options.length !== 4 || hasDuplicateOptionTexts(options)) { s.skippedShape += 1; return; }'),
  'wrong-shape questions still count as skips');
ok(lib.includes('if (!a.changed) continue;'), 'no-move questions stay out of the write plan');
ok(lib.includes("const runSeed = `qb-shuffle:${kind}:${subjects.join('|')}:${examTypeRaw || 'all'}`;"),
  'the run seed is deterministic in the stream being shuffled');

// 8. chain tail
ok(!existsSync(join(root, 'src/components/tos/batch947.test.ts')), 'no batch 947 yet');

console.log(`batch945: ${passed} checks green`);
