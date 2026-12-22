// BATCH 1017: assessments follow the registered combination strictly, and
// the academic editor's compulsory preselect can no longer dead-end the
// count. (1) effectiveStudentSubjects: the saved exam-programme combination
// is the truth the editor writes; the legacy flat list is only the fallback
// for records that carry no programmes. Case-insensitive, trimmed,
// deduped. (2) The assessment gates (the CbtTab list and archive, the
// HomeTab card) read that effective set instead of the raw flat list, so a
// subject dropped from the combination stops showing its assessments
// immediately and a subject the combination never held never shows one.
// (3) The academic editor syncs the registry's compulsory subjects into the
// pick when the registry lands (a programme ticked before the registry
// loaded seeded none, so the compulsory chip showed checked while the count
// missed it), the save's cleanup keeps anything the exam registry allows
// under the department being saved, and the cap counts the kept subjects so
// a short combination can always take its last slot. The enroll form gets
// the same compulsory sync.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { effectiveStudentSubjects } from '../../lib/examSubjects';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// 1. the effective subject set
ok(JSON.stringify(effectiveStudentSubjects({ programmes: [{ programmeName: 'WAEC', subjects: ['Biology', 'Chemistry'] }, { programmeName: 'NECO', subjects: ['Chemistry', 'Economics'] }], subjects: ['Biology', 'Chemistry', 'Economics', 'Geography'] })) === JSON.stringify(['Biology', 'Chemistry', 'Economics']), 'programmes union wins, flat extras ignored');
ok(JSON.stringify(effectiveStudentSubjects({ subjects: ['Agricultural Science', 'Physics'] })) === JSON.stringify(['Agricultural Science', 'Physics']), 'no programmes: flat list is the fallback');
ok(JSON.stringify(effectiveStudentSubjects({ programmes: [{ subjects: [] }], subjects: ['Physics'] })) === JSON.stringify(['Physics']), 'programmes with no subjects fall back to the flat list');
ok(JSON.stringify(effectiveStudentSubjects({ programmes: [{ subjects: ['Mathematics', ' mathematics', 'Further Mathematics'] }] })) === JSON.stringify(['Mathematics', 'Further Mathematics']), 'case-insensitive dedupe and trim');
ok(JSON.stringify(effectiveStudentSubjects({ programmes: [{ subjects: [null, '', '  ', 'Economics'] }] })) === JSON.stringify(['Economics']), 'junk entries dropped');
ok(JSON.stringify(effectiveStudentSubjects(null)) === '[]', 'null student: empty set');
ok(JSON.stringify(effectiveStudentSubjects({})) === '[]', 'empty student: empty set');
ok(JSON.stringify(effectiveStudentSubjects({ programmes: 'WAEC', subjects: ['Physics'] })) === JSON.stringify(['Physics']), 'non-array programmes fall back');

// 2. the assessment gates read the effective set
const cbt = src('src/components/student-portal/tabs/CbtTab.tsx');
ok(cbt.includes('const registeredSubjects = effectiveStudentSubjects(student);'), 'cbt: effective set computed');
ok(cbt.split('registeredSubjects.some((rs: string)').length === 3, 'cbt: both list and archive gate on the effective set');
ok(!cbt.includes('(student.subjects || []).includes(sub)'), 'cbt: raw flat-list gate gone');
const home = src('src/components/student-portal/tabs/HomeTab.tsx');
ok(home.includes('const registeredSubjects = effectiveStudentSubjects(student);'), 'home: card reads the effective set');
ok(home.includes('}, [exams, student]);'), 'home: memo tracks the whole student record');
ok(!home.includes('(student.subjects || []).includes(sub)'), 'home: raw flat-list gate gone');

// 3. the academic editor fixes
const mt = src('src/components/student-portal/tabs/MoreTab.tsx');
ok(mt.includes('registryAllowsUnderDraft'), 'editor: registry-allowed subjects survive the cleanup');
ok(mt.includes('const keptCount = keptAcadSubjects(name, x.subjects).length;'), 'editor: cap counts the kept subjects');
ok(mt.split('keptAcadSubjects(p.name, pick.subjects).length').length === 3, 'editor: selected counter reads the kept subjects');
ok(mt.includes('Sync them in whenever the registry lands'), 'editor: compulsory sync comment present');
ok(mt.includes('}, [examRegistrySubjects]);'), 'editor: sync runs when the registry lands');
ok(mt.includes('const missing = compulsoryForExam(x.programmeName).filter'), 'editor: department switch re-adds compulsory');
ok(!mt.includes('if (cap > 0 && x.subjects.length >= cap) return x;'), 'editor: raw-pick cap gone');
const sl = src('src/components/students/StudentsList.tsx');
ok(sl.includes('}, [registryCompulsory]);'), 'enroll form: compulsory sync present');
ok(src('src/components/auth/StudentSignupFlow.tsx').includes('registryCompulsory]);'), 'signup picker already synced (batch 307)');

// chain guard
const chain = src('src/components/tos/chainState.test.ts');
ok(chain.includes('const NEWEST = 1036;'), 'chain NEWEST is 1017');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

console.log(`batch1017: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL:', f)); process.exit(1); }
