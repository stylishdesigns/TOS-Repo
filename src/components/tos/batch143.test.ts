/**
 * Batch 143: the registry rename door. JAMB's English subject is "Use of
 * English", a different subject from the WAEC/NECO "English Language", so
 * the TOS admin can rename one subject inside an exam's stored list without
 * touching the rest. The Fo repair door does it dry-run first, refuses a
 * rename onto a name the list already carries, and the batch-136 default
 * list now seeds JAMB with USE OF ENGLISH.
 */
import * as fs from 'fs';

let failures = 0;
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`ok   ${name}`);
  else { failures++; console.log(`FAIL ${name}`); }
};
const proxy = fs.readFileSync('src/server/foDbProxy.ts', 'utf8');
const subjects = fs.readFileSync('src/lib/examSubjects.ts', 'utf8');
const b136 = fs.readFileSync('src/components/tos/batch136.test.ts', 'utf8');

check('rename door: the op exists behind the Fo key gate',
  proxy.includes('"/api/internal/fs/exam-rename-subject"'));
check('rename door: dry run is the default and nothing writes without the confirm token',
  proxy.includes('confirm === "RENAME-SUBJECT"') && proxy.includes('dryRun: true'));
check('rename door: it matches case-insensitively and refuses a rename onto an existing name',
  proxy.includes('toUpperCase() === from.toUpperCase()') && proxy.includes('is already on the'));
check('rename door: it keeps the entry position and only writes the subjects field',
  proxy.includes('updated[idx] = { ...updated[idx], name: to }') && proxy.includes('subjects: updated,'));
check('rename door: it caps the name length like every proxy input',
  proxy.includes('to.length > 120'));
check('defaults: the JAMB seed list starts with USE OF ENGLISH',
  subjects.includes("s('USE OF ENGLISH', 'General')"));
check('defaults: WAEC and NECO keep ENGLISH LANGUAGE',
  subjects.includes("const WAEC_DEFAULTS: ExamSubject[] = [\n  s('ENGLISH LANGUAGE', 'General')"));
check('tests: the batch 136 check now expects the renamed JAMB first subject',
  b136.includes("DEFAULT_SUBJECT_LISTS['exam-jamb'][0]?.name === 'USE OF ENGLISH'"));

if (failures) { console.log(`${failures} failing check(s)`); process.exit(1); }
console.log('batch143: all checks passed');
