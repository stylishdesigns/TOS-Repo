// Batch 338: the mock draw's subject match. The registry names subjects in
// caps ('USE OF ENGLISH', 'BIOLOGY') while the bank's practice rows store the
// Title Case display name ('Use of English', 'Biology'), and Firestore
// equality is case-sensitive. The first real generator run (Thu 17 Dec 2026,
// 00:11 WAT) found 0 available for USE OF ENGLISH and refused to build any
// day. The pool now matches on the canonical subjectKey (mapKey of the
// registry name, lowercase with spaces) and only falls back to the
// display-name match when no keyed row exists, so a legacy row without a
// subject key still answers.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(import.meta.dirname, '..', '..', '..');

let pass = 0; const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

// 1. The draw matches the canonical key, not the display caps.
const daily = read('src/server/mockAutomationDaily.ts');
// Batch 1028: the pool read itself moved to the shared practice-bank module.
const pool = read('src/server/practiceBankPool.ts');
ok(pool.includes("import { mapKey } from './questionBankLibrary';"), 'the pool maps the registry name to its canonical key');
ok(pool.includes("await poolRowsByField('subjectKey', mapKey(subject), examKeys, difficulty)"), 'the first match is the canonical subject key');
ok(pool.includes("keyed.length > 0 ? keyed : await poolRowsByField('subject', subject, examKeys, difficulty)"), 'the display-name match only answers when no keyed row exists');

// 2. The key normaliser is the bank's own: lowercase, spaces kept, trimmed.
const lib = read('src/server/questionBankLibrary.ts');
ok(lib.includes("String(raw ?? '').replace(/\\s+/g, ' ').trim().toLowerCase()"), 'normKey lowercases, collapses spaces and trims');
ok(lib.includes('export function mapKey'), 'mapKey is the bank normaliser');

// 3. The pool keeps its hard-only rules. Realigned in batch 341: the type
// filter left the query (the rebuild-wave rows carry no type field) and a
// missing type now reads as MCQ, the rule the WAEC/NECO pool read applies.
ok(pool.includes(".where('kind', '==', 'practice')"), 'practice only');
ok(!pool.includes(".where('type', '==', 'mcq')"), 'no type query filter (batch 341)');
ok(pool.includes("String(v.type || 'mcq') !== 'essay'"), 'a missing type reads as MCQ; only essay rows drop out');
ok(pool.includes(".where('status', '==', 'published')"), 'published only');
ok(pool.includes(".where('difficulty', '==', difficulty)"), 'the pool filters by difficulty, defaulting to hard');
ok(pool.includes("!== 'assessment'"), 'assessment-only rows stay out');
ok(pool.includes('const QB_SCAN_CAP = 2000'), 'the windowed-read ceiling holds');

// 4. The English paper keeps its ten reading-text questions.
ok(read('src/lib/mockAutomationDaily.ts').includes("{ key: 'readingText', want: 10 }"), 'the daily generator keeps its ten reading-text questions');

// 5. Chain guard.
ok(!daily.includes('batch342'), 'no batch 344 yet in the draw');

console.log(`batch338: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch338: checks complete`);
