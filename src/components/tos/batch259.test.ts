// Batch 259: the assessment composers (tutor AssessmentTab and the admin
// CBTManager) now load the exam registry from the public registry endpoint,
// which answers for facility admins and tutors; the authed /api/tos/exam-types
// 403s for those accounts and left every programme's subject list empty on the
// live bench. The subject matcher accepts both registry id shapes (the public
// ids carry an "exam-" prefix), matching id or name.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; let fail = 0;
const R: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) { pass++; } else { fail++; R.push(name); } };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const root = 'src';
const er = src(`${root}/lib/examRegistryClient.ts`);
const at = src(`${root}/components/tutor-portal/tabs/AssessmentTab.tsx`);
const cbt = src(`${root}/components/academics/CBTManager.tsx`);
const sm = src(`${root}/components/academics/SubjectsManager.tsx`);
const sl = src(`${root}/components/students/StudentsList.tsx`);
const ex = src(`${root}/lib/examSubjects.ts`);

// examRegistryClient: public endpoint first, authed fallback kept
ok('er: public registry endpoint', er.includes("fetch('/api/public/exam-registry')"));
ok('er: authed endpoint kept as fallback', er.includes("fetch('/api/tos/exam-types')"));
ok('er: empty public read falls back', er.includes('list.length > 0 ? list : authed()'));
ok('er: network failure falls back', er.includes('.catch(authed)'));
ok('er: parses the exams shape', er.includes('Array.isArray(data?.exams) ? data.exams'));

// registrySubjectsForExam: match id OR name, exam- prefix stripped
ok('er: candidates from id and name', er.includes('[doc?.id, doc?.name]'));
ok('er: exam- prefix stripped', er.includes(".replace(/^exam-/, '')"));
ok('er: any candidate may match', er.includes('cands.some((c) => keys.includes(c))'));

// Batch 255 contracts still intact in the composers
ok('at: batch 255 comment intact', at.includes('Batch 255'));
ok('cbt: batch 255 comment intact', cbt.includes('Batch 255'));
ok('cbt: registry-driven subject list', cbt.includes('registrySubjectNames'));

// guard: no newer batch in the guarded files
let newer = 0;
for (const d of [at, cbt, sm, sl, ex]) {
  if (/Batch\s*259/.test(d)) newer++;
}
ok('no batch 259 refs', newer === 0);

console.log(`batch 259: ${pass} passed, ${fail} failed`);
if (fail) { console.log(R.join('\n')); process.exit(1); }
