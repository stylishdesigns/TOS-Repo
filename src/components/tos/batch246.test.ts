// Batch 246: Mathematics is a General subject, not a Science one. The exam
// registry tagged it Science in every programme, so a student who was not in
// Science could not find Mathematics when picking (General subjects are the
// only ones open to every department). The seeds change everywhere
// (FURTHER MATHEMATICS stays Science), and a new console pass moves the
// stored registry lists in one scan: the subject-department fix route reads
// every examType, reports the flip each list would make, and only an
// execute call writes, from the TOS console.

import { readFileSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const seeds = read('src/lib/examSubjects.ts');
const routes = read('src/server/tosRoutes2.ts');
const ui = read('src/components/tos/TosExamRegistry.tsx');

// ---- 1. the seeds carry Mathematics as General everywhere
ok(!seeds.includes("s('MATHEMATICS', 'Science')"), 'no seed list still tags Mathematics Science');
ok(seeds.includes("s('MATHEMATICS', 'General')"), 'the seeds tag Mathematics General');
ok(seeds.split("s('MATHEMATICS', 'General')").length - 1 >= 6, 'every launch exam list carries the General tag');
ok(seeds.includes("s('FURTHER MATHEMATICS', 'Science')"), 'Further Mathematics stays Science');

// ---- 2. the fix route: dry-run first, one pass over the registry
ok(routes.includes("app.post('/api/tos/exam-types/fix-subject-department'"), 'the fix route exists');
ok(routes.includes("String((req.body || {}).mode || 'dry_run') === 'execute' ? 'execute' : 'dry_run'"), 'the fix route defaults to dry-run');
ok(routes.includes('adminDb.collection(\'examTypes\')'), 'the fix route reads the exam registry');
ok(routes.includes("if (!(SUBJECT_DEPARTMENTS as readonly string[]).includes(department))"), 'the fix route validates the department');
ok(routes.includes('normalizeExamSubjects(next)'), 'the fix route re-normalises each list it rewrites');
ok(routes.includes("flips.push(name + ': ' + before + ' -> ' + department)"), 'the fix route reports every flip');
ok(routes.includes("batch.set(op.ref, { subjects: op.subjects, updatedAt: now }"), 'only the execute pass writes');

// ---- 3. the console card: scan then apply, pre-filled with Mathematics
ok(ui.includes("'/api/tos/exam-types/fix-subject-department'"), 'the console card calls the fix route');
ok(ui.includes("useState('MATHEMATICS')"), 'the subject input starts at Mathematics');
ok(ui.includes("useState('General')"), 'the department picker starts at General');
ok(ui.includes("runDeptFix('dry_run')"), 'the card scans first');
ok(ui.includes("deptFixScan.mode === 'dry_run' && deptFixScan.examsChanged > 0 && ("), 'Apply shows only when the scan found flips');
ok(ui.includes("if (mode === 'execute') load();"), 'a saved pass reloads the registry lists');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch 246: ${passed} passed, 0 failed`);
