// batch 409: the bulk insert door can append into a subject that already
// holds questions. skipMode:"none" is an opt-in plan mode: the default
// "practice" still skips seeded subjects, "any" still also skips mock-only
// subjects, and the door parses all three values. The WAEC/NECO shared pool
// needs this because every one of its subjects already carries practice
// questions, so a one-topic top-up could not land through the door before.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { planBulkPairs, validateBulkItems } from '../../lib/qbBulk';

const pass: string[] = [];
const fails: string[] = [];
const ok = (cond: boolean, label: string) => {
  if (cond) pass.push(label); else fails.push(label);
};

const existing = { 'waec_neco||government': { practice: 40, any: 40, mock: 0 } };
const items: any[] = [1, 2, 3].map((n) => ({
  examType: 'waec_neco', subject: 'Government', topic: 'Separation of Powers',
  text: `Question ${n} on the separation of powers.`, klass: '', type: 'mcq',
  difficulty: 'easy', year: 2026,
  options: [
    { key: 'A', text: 'one' }, { key: 'B', text: 'two' },
    { key: 'C', text: 'three' }, { key: 'D', text: 'four' },
  ],
  correct: 'A', explanation: 'Because the doctrine divides the organs.', imageLink: '', markingGuide: '', marks: null,
}));

const guarded = planBulkPairs(items, existing, 'practice');
ok(guarded.pairs[0].skipped === true && guarded.pairs[0].skipReason.includes('40 practice'), 'skipMode practice still skips a seeded subject');
const anyMode = planBulkPairs(items, existing, 'any');
ok(anyMode.pairs[0].skipped === true, 'skipMode any still skips a seeded subject');
const noneMode = planBulkPairs(items, existing, 'none');
ok(noneMode.pairs[0].skipped === false && noneMode.pairs[0].wouldInsert === 3, 'skipMode none appends into a seeded subject');
const emptyPair = planBulkPairs(items, {}, 'none');
ok(emptyPair.pairs[0].skipped === false, 'skipMode none keeps an empty subject open');
const mockOnly = { 'jamb||physics': { practice: 0, any: 6, mock: 6 } };
const mockGuard = planBulkPairs(items, mockOnly, 'practice');
ok(mockGuard.pairs[0].skipped === false, 'a mock-only subject stays open for practice by default');
const validation = validateBulkItems(items, 'practice');
ok(validation.valid.length === 3 && validation.errors.length === 0, 'practice validation is unchanged for append payloads');

const route = readFileSync('src/server/foDbProxy.ts', 'utf8');
ok(route.includes('skipModeRaw === "none"') && route.includes('"practice" | "any" | "none"'), 'the door parses skipMode none');
const lib = readFileSync('src/lib/qbBulk.ts', 'utf8');
ok(lib.includes("BulkSkipMode = 'practice' | 'any' | 'none'"), 'the plan mode type carries none');
ok(lib.includes("skipMode === 'none' ? false"), 'the none mode never blocks');
ok(!/Batch\s*33[89]|Batch\s*34[1-9]|Batch\s*3[5-9][0-9]|Batch\s*409|Batch\s*4[1-9][0-9]/.test(lib + route), 'the guarded horizon wording stays out of the touched sources');
ok(route.includes('if (key === "waec_neco") continue;'), 'the legacy waec_neco shared-pool tag passes the registry gate');

// chain: batch409 is the newest file, nothing beyond it exists
ok(existsSync('src/components/tos/batch409.test.ts'), 'batch409 exists');
ok(!Array.from({ length: 24 }, (_, i) => 410 + i).some((n) => existsSync(join('src/components/tos', `batch${n}.test.ts`))), 'no batch number beyond 409 exists yet');

if (fails.length) {
  console.error(`batch409: ${pass.length} passed, ${fails.length} failed`);
  for (const f of fails) console.error(` - ${f}`);
  process.exit(1);
}
console.log(`batch409: ${pass.length} passed - all checks pass`);
