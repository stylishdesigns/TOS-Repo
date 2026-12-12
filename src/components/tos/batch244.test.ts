// Batch 244: the department a subject belongs to decides what a student
// sees when picking. In the academic-details editor the department pick
// leads (its card sits above the exam-programmes cards) and every
// programme's chip list shows only General subjects plus the chosen
// department's; subjects from other departments never show. The old one-page
// onboarding form (deleted in batch 906) had picked the department before
// the exam; the three-step registration flow that replaced it puts the exam
// type first and filters its subject list by the chosen department, and the
// legacy popup for facilities without programmes keeps the department rule.
// USE OF ENGLISH is JAMB's General English, so it shows under every
// department.

import { readFileSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const more = read('src/components/student-portal/tabs/MoreTab.tsx');
const onboard = read('src/components/auth/StudentSignupFlow.tsx');
const examSubjects = read('src/lib/examSubjects.ts');

// ---- 1. the department rule lives in one shared helper
ok(more.includes('const departmentAllows = (department: unknown, activeDept: string): boolean => {'), 'the department rule is one shared helper');
ok(more.includes("list.some((d) => ['general', 'other'].includes(d.toLowerCase()))"), 'General subjects and subjects with no department on file stay open to every department');
ok(more.includes('return !!active && list.some((d) => d.toLowerCase() === active);'), 'a department-specific subject shows only under its own department');

// ---- 2. the active department is the live editor draft
ok(more.includes("const acadActiveDept = String((acadEditing ? acadDeptDraft : student.department) || '').trim();"), 'the active department is the editor draft while editing, the saved one otherwise');

// ---- 3. the department pick leads the editor
ok(more.indexOf('{/* Batch 244: the department pick leads the editor.') >= 0, 'the department card comment exists');
ok(
  more.indexOf('{/* Batch 244: the department pick leads the editor.') <
  more.indexOf('{/* Batch 175: the exam-programmes card leads the editor.'),
  'the department card sits above the exam-programmes cards in the editor'
);
// batch 245: the hint text under the department card is gone (the user asked)
ok(!more.includes('Pick your department first.'), 'batch 245: the department card no longer carries the hint text');

// ---- 4. the programme chip lists follow the department
ok(
  more.includes(".filter((s) => departmentAllows(s.departments || s.department, acadActiveDept) || compulsoryForExam(p.name).some((n: string) => n.trim().toUpperCase() === String(s.name || '').trim().toUpperCase()))"),
  'batch 245: each programme\u2019s chip list filters through the department rule on the registry department'
);
ok(more.includes('General subjects always show; the rest follow your department.'), 'the pick hint says the rule');

// ---- 5. the grid department select stays only for facilities without programmes
ok(more.includes('{acadEditing && centreProgrammeObjs.length === 0 ? ('), 'the grid department select is the no-programmes path');
ok(more.includes("{acadDeptDraft || '\\u2014'}"), 'a programme facility in edit mode mirrors the draft value in the grid');

// ---- 6. the legacy popup follows the same rule
ok(more.includes('(sub) => departmentAllows(sub.departments || sub.department, student.department || \'\')'), 'the legacy popup filters through the department rule');

// ---- 7. the registration flow puts the exam type first and filters by it
ok(onboard.indexOf('>Exam type<') < onboard.indexOf('>Department<'), 'the registration flow puts the exam type before the department');
ok(onboard.includes('departmentOpensSubject(s, form.department)'), 'the registration subject list filters General plus the chosen department');
ok(onboard.includes('...f, selectedSubjects: [] }'), 'changing the department resets the subject picks');

// ---- 8. USE OF ENGLISH is JAMB's General English
ok(examSubjects.includes("s('USE OF ENGLISH', 'General')"), 'the registry seeds USE OF ENGLISH as a General subject');
ok(examSubjects.includes("'General', 'Science', 'Commercial', 'Arts'"), 'the department set is General, Science, Commercial, Arts');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch 244: ${passed} passed, 0 failed`);
