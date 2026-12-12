// Batch 307: compulsory subjects are pin-able and locked everywhere a
// student picks subjects.
//
// The user asked for two things on Sat 12 Dec: (a) the subject lists live in
// their own console section (shipped with batch 306) and (b) the TOS admin
// can pin some subjects compulsory, and those subjects are then auto-checked
// and locked for every student of that exam, "irrespective of their
// departments", in all three places students pick subjects: self sign-up,
// admin enrolment, and the student's academic settings editor.
//
// The pin lives on the registry subject itself (compulsory flag on
// ExamSubject), rides the existing subject-list PATCH, and reaches the
// student surfaces through /api/public/exam-registry. Compulsory subjects
// show in the picker whatever department the student chose, arrive checked
// when the exam is picked or the programme ticked, and cannot be unticked.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const lib = readFileSync('src/lib/examSubjects.ts', 'utf8');
const reg = readFileSync('src/components/tos/TosExamRegistry.tsx', 'utf8');
const more = readFileSync('src/components/student-portal/tabs/MoreTab.tsx', 'utf8');
const list = readFileSync('src/components/students/StudentsList.tsx', 'utf8');
const signup = readFileSync('src/components/auth/StudentSignupFlow.tsx', 'utf8');

// --- the pin lives on the registry subject ---
ok(lib.includes('compulsory?: boolean;'), 'the compulsory flag is on the ExamSubject interface');
ok(lib.includes('const compulsory = obj.compulsory === true;') && lib.includes('...(compulsory ? { compulsory: true } : {})'), 'normalizeExamSubjects preserves the pin through saves');
ok(lib.includes('export const compulsorySubjectNames = (subjects: unknown): Set<string>'), 'the shared compulsory-name helper exists');

// --- the registry editor pins ---
ok(reg.includes('const draftToggleCompulsory = (ex: TosExamType, idx: number) => {'), 'the pin toggle drafts on the registry row');
ok(reg.includes('aria-label={`Subject ${i + 1} pin compulsory`}'), 'the pin button is reachable');
ok(reg.includes("s.compulsory ? 'Compulsory' : 'Pin'"), 'the pin button shows its state');
ok(reg.includes('{ ...s, compulsory: !s.compulsory }'), 'pinning toggles the flag on the draft subject');

// --- student academic settings (MoreTab) ---
ok(more.includes('compulsory: s?.compulsory === true'), 'the academic editor reads the pin from the registry');
ok(more.includes('const compulsoryForExam = (name: string) =>'), 'the editor resolves an exam\'s compulsory names');
ok(more.includes('return [...prev, { programmeId: \'\', programmeName: name, subjects: compulsoryForExam(name) }];'), 'ticking a programme auto-checks its compulsory subjects');
ok(more.includes('if (x.subjects.includes(sub) && isCompulsorySubject(name, sub)) return x;'), 'a compulsory subject cannot be unticked');
ok(more.includes('departmentAllows(s.departments || s.department, acadActiveDept) || compulsoryForExam(p.name).some((n: string) => n.trim().toUpperCase() === String(s.name || \'\').trim().toUpperCase())'), 'compulsory subjects show whatever department the student chose');
ok(more.includes('if (!isComp) toggleAcadSubject(p.name, sub, cap)'), 'the chip click cannot remove a compulsory subject');
ok(more.includes('>Compulsory</span>'), 'the compulsory chip labels the locked subject');

// --- admin enrolment (StudentsList) ---
ok(list.includes('const registryCompulsory = useMemo(() => {'), 'enrolment loads the pins from the registry');
ok(list.includes('subjects: compulsoryForProgramme(String(p.name || \'\'))'), 'ticking a programme auto-checks its compulsory subjects');
ok(list.includes('if (x.subjects.includes(sub) && isCompulsorySubject(x.programmeName, sub)) return x;'), 'a compulsory subject cannot be unticked');
ok(list.includes('...compulsoryForProgramme(String(p.name || \'\'))]'), 'compulsory names join the picker pool even when the facility list lacks them');
ok(list.includes('checked={!!pick?.subjects.includes(sub) || isComp}') && list.includes('disabled={isComp}'), 'the enrolment checkboxes arrive checked and locked');

// --- self sign-up (StudentSignupFlow) ---
ok(signup.includes("fetch('/api/public/exam-registry')"), 'sign-up loads the registry pins');
ok(signup.includes('Array.from(new Set([...deptNames, ...compulsoryForExam(form.examToRegister)])).sort()'), 'compulsory names join the picker whatever the department');
ok(signup.includes('if (isCompulsorySubject(form.examToRegister, s)) return;'), 'a compulsory subject cannot be unticked');
ok(signup.includes('selectedSubjects: compulsoryForExam(String(v || \'\'))'), 'picking an exam auto-checks its compulsory subjects');
ok(signup.includes('const isComp = isCompulsorySubject(form.examToRegister, s);') && signup.includes('disabled={isComp}'), 'the sign-up buttons arrive checked and locked');
ok(signup.includes("setVal('examToRegister')(v); setForm((f) => ({ ...f, selectedSubjects: compulsoryForExam(String(v || '')) }));"), 'picking an exam no longer clears the subject picks');
ok(signup.includes('}, [form.examToRegister, form.department, registryCompulsory]);'), 'the picks re-gain the compulsory names when the exam or department changes');

// --- batch 306 stays intact ---
ok(reg.includes('const targetsForExam = (ex: TosExamType): string[] => {'), 'the combined-card save resolver is untouched');

// 6. No batch number beyond 307 exists yet.
ok(existsSync('src/components/tos/batch307.test.ts') && !existsSync('src/components/tos/batch308.test.ts'), 'batch307 is the newest chain file');
ok(!Array.from({ length: 24 }, (_, i) => 308 + i).some((n) => {
  const files = [n, n + 1, n + 2, n + 3, n + 4, n + 5].map((m) => `src/components/tos/batch${m}.test.ts`);
  return files.some((f) => existsSync(f));
}), 'no batch number beyond 307 exists yet');

console.log(`batch307: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL: ' + f)); process.exit(1); }
