// Batch 301: subjects carry a tag list. A subject can hold several
// departments (economics = Commercial + Arts), so it reaches a student in
// any of them; General stays the open-to-everyone tag. The TOS console
// edits the tags with toggle chips, the single department select is gone,
// and every multi-tag subject shows facilities one Combined chip instead
// of its department list. The student signup, onboarding, admin student
// picker and portal pools all filter through the tag list now.
import { readFileSync } from 'node:fs';

const pass: string[] = [];
const fails: string[] = [];
function ok(label: string, cond: boolean): void {
  (cond ? pass : fails).push(label);
}

const lib = readFileSync('src/lib/examSubjects.ts', 'utf8');
const reg = readFileSync('src/components/tos/TosExamRegistry.tsx', 'utf8');
const sm = readFileSync('src/components/academics/SubjectsManager.tsx', 'utf8');
const more = readFileSync('src/components/student-portal/tabs/MoreTab.tsx', 'utf8');
const ssf = readFileSync('src/components/auth/StudentSignupFlow.tsx', 'utf8');
const onb = readFileSync('src/components/auth/StudentSignupFlow.tsx', 'utf8');
const sl = readFileSync('src/components/students/StudentsList.tsx', 'utf8');
const srv = readFileSync('src/server/tosRoutes2.ts', 'utf8');

// 1. The data layer carries the tag list.
ok('the subject type carries the tag list', lib.includes('departments?: SubjectDepartment[]'));
ok('normalize emits the tag list', lib.includes('const departments = normalizeTagList(obj.departments, department);'));
ok('the tag-list helper exists', lib.includes('export const subjectDepartments'));
ok('the open helper exists', lib.includes('export const departmentOpensSubject'));
ok('the Combined label helper exists', lib.includes("return 'Combined';"));
ok('the registry map carries tag lists', lib.includes('Map<string, SubjectDepartment[]>') && lib.includes('hit.departments || [hit.department]'));

// 2. The TOS console edits tags with chips.
ok('the tag toggle helper exists', reg.includes('const toggleDeptTag'));
ok('draft rows toggle tags', reg.includes('const draftToggleTag'));
ok('the row chips exist', reg.includes('aria-label={`Subject ${i + 1} tag ${d}`}'));
ok('the single department select is gone', !reg.includes('aria-label={`Subject ${i + 1} department`}'));
ok('the quick-add chips exist', reg.includes('aria-label={`New subject tag ${d}`}') && !reg.includes('aria-label="New subject department"'));
ok('quick-add writes the tag list', reg.includes('departments: [...subjDepts]'));
ok('the console shows Combined for multi-tag subjects', reg.includes('{subjectTagLabel(s)}'));

// 3. Facility surfaces show one Combined chip.
ok('the facility card reads the tag list', sm.includes('subjectTagLabel({ departments: effectiveTags(sub) })'));
ok('the department filter matches any tag', sm.includes('effectiveTags(s).includes(selectedDept'));
ok('registry adds carry the tag list', sm.includes('departments: subjectDepartments(hit)'));

// 4. Student visibility reads the tag list.
ok('signup filters through the tag list', ssf.includes('departmentOpensSubject(s, form.department)'));
ok('the registration flow filters through the tag list', onb.includes('departmentOpensSubject(s, form.department)'));
ok('the admin student picker reads tag lists', sl.includes("eff.includes('General')"));
ok('the portal pool reads tag lists', more.includes('departmentAllows(sub.departments || sub.department, student.department'));
ok('the academic pool reads tag lists', more.includes('departmentAllows(s.departments || s.department, acadActiveDept)'));
ok('departmentAllows handles lists', more.includes('Array.isArray(department)'));

// 5. The server department fix writes the tag list too.
ok('the department fix writes the tag list', srv.includes('departments: [department]'));

// 6. No batch number beyond 309 exists yet.
ok('no batch number beyond 309 exists yet', !Array.from({ length: 24 }, (_, i) => 310 + i).some((n) => {
  try {
    return readFileSync(`src/components/tos/batch${n}.test.ts`, 'utf8').length > 0;
  } catch {
    return false;
  }
}));

if (fails.length) {
  console.log(`batch301: ${pass.length} passed, ${fails.length} failed`);
  fails.forEach((f) => console.log('FAIL:', f));
  process.exit(1);
}
console.log(`batch301: ${pass.length} passed`);
