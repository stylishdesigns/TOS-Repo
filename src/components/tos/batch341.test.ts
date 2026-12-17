// Batch 341: the mock draw's MCQ filter. Firestore equality never matches a
// field a row does not carry, and the rebuild-wave rows (Mathematics,
// Physics, Chemistry, Biology, Agricultural Science) store their MCQ shape
// without a type field, so the JAMB daily draw's type query saw zero for
// those subjects and kept refusing every JAMB day. The type filter left the
// query; a missing type now reads as MCQ, the same rule the WAEC/NECO pool
// read applies, and only rows marked essay drop out.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(import.meta.dirname, '..', '..', '..');

let pass = 0; const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

const daily = read('src/server/mockAutomationDaily.ts');
ok(!daily.includes(".where('type', '==', 'mcq')"), 'the hard pool no longer queries on the type field');
ok(daily.includes("String(v.type || 'mcq') !== 'essay'"), 'a missing type reads as MCQ and only essay rows drop out');
ok(daily.includes("String(v.use || 'both') !== 'assessment'"), 'assessment-only rows still stay out');
ok(daily.includes(".where('difficulty', '==', 'hard')"), 'the pool stays hard only');
ok(daily.includes('Batch 341'), 'the change carries its batch note');

// The WAEC/NECO side set the rule both sweeps must agree on.
const cycle = read('src/server/mockAutomationCycle.ts');
ok(cycle.includes("String(v.type || 'mcq')"), 'the cycle pool read already treats a missing type as MCQ');

console.log(`batch341: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch341: checks complete`);
