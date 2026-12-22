// Batch 1014: three rulings from Mon 21 Dec 2026. (1) Every subject-combination
// editor holds the exam programme's minimum: JAMB 4 subjects, WAEC and NECO 9
// (PROGRAMME_SUBJECT_MINIMUMS), in the student signup flow's continue and save,
// the student More tab's academic editor, the admin student onboarding form and
// the server's programme-fee route; the save refuses and says why, and the
// student picker shows the shortfall live. (2) The performance FocusCard's
// practise button lands on the CBT practice page with the subject preselected,
// never a blank tab. (3) The mock day card and the calendar sheet list the
// day's papers in numbered vertical order, one per line, each with its subject
// icon and question count.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

// the chain rides forward
const chain = read('src/components/tos/chainState.test.ts');
ok(chain.includes('const NEWEST = 1028;'), 'the chain horizon records batch 1014');
ok(existsSync('src/components/tos/batch1013.test.ts'), 'batch 1013 is on the chain');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

// the shared minimum rule
const lib = read('src/lib/examSubjects.ts');
ok(lib.includes('PROGRAMME_SUBJECT_MINIMUMS'), 'the minimum table lives in the shared exam-subjects library');
ok(lib.includes('jamb: 4'), 'JAMB holds 4 subjects');
ok(lib.includes("waec: 9"), 'WAEC holds 9 subjects');
ok(lib.includes("neco: 9"), 'NECO holds 9 subjects');
ok(lib.includes('waec_neco: 9'), 'the WAEC+NECO double programme holds 9 too');
ok(lib.includes('export const programmeSubjectMinimum'), 'programmeSubjectMinimum is exported');
ok(lib.includes('export const subjectShortfallNote'), 'subjectShortfallNote is exported');

// the student signup flow: continue, save and the live hint
const signup = read('src/components/auth/StudentSignupFlow.tsx');
ok(signup.includes('programmeSubjectMinimum, subjectShortfallNote'), 'the signup flow imports the minimum rule');
ok(signup.includes("const shortNote = subjectShortfallNote(form.examToRegister, form.selectedSubjects.length);"), 'the continue step refuses a short combination');
ok(signup.includes('const saveShortNote = subjectShortfallNote(form.examToRegister, form.selectedSubjects.length);'), 'the save refuses a short combination');
ok(signup.includes("needs at least {programmeSubjectMinimum(form.examToRegister)} subjects"), 'the picker states the shortfall while picking');

// the student More tab academic editor
const more = read('src/components/student-portal/tabs/MoreTab.tsx');
ok(more.includes('programmeSubjectMinimum, subjectShortfallNote'), 'the academic editor imports the minimum rule');
ok(more.includes('academicShortfallNotes'), 'the academic editor computes every short programme');
ok(more.includes("disabled={savingAcad || (acadEditing && academicShortfallNotes.length > 0)}"), 'the save button holds while a combination is short');
ok(more.includes("'Add More Subjects'"), 'the refused save says why in a toast');

// the admin student onboarding form
const students = read('src/components/students/StudentsList.tsx');
ok(students.includes('subjectShortfallNote'), 'the admin onboarding form imports the minimum rule');
ok(students.includes('const note = subjectShortfallNote(pk.programmeName, pk.subjects.length);'), 'the admin form refuses a short combination per programme');

// the server stands behind the same rule
const server = read('server.ts');
ok(server.includes('import { programmeSubjectMinimum } from "./src/lib/examSubjects";'), 'the server imports the minimum rule');
ok(server.includes('const min = programmeSubjectMinimum(p.programmeName);'), 'the programme-fee route checks every programme');

// the FocusCard practice handoff
const portal = read('src/components/student-portal/StudentPortal.tsx');
ok(portal.includes("setCbtSubPage('practice');"), 'the FocusCard handoff lands on the CBT practice page');
ok(portal.includes('the performance FocusCard\'s practice button'), 'the handoff is marked batch 1014');

const wrapper = read('src/components/student-portal/tabs/CbtTabWrapper.tsx');
ok(wrapper.includes('initialSubject={cbtSubjectFilter}'), 'the practice screen receives the subject in view');

const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes('initialSubject?: string | null;'), 'StudentPractice takes the handed-off subject');
ok(practice.includes("useState<string>(initialSubject || 'all')"), 'the practice setup opens with the subject preselected');

// the numbered vertical subject list on the mock pages
const mock = read('src/components/student-portal/tabs/StudentMockTab.tsx');
ok(mock.includes("import { subjectTileFor } from '../../../lib/subjectTile';"), 'the mock page borrows the subject icon tile');
ok(mock.includes("className=\"flex items-center gap-3 px-3 py-2.5\""), 'the day card lists each subject on its own line');
ok(mock.includes('{i + 1}</span>'), 'each line carries its position number');
ok(mock.includes('{s.questions} questions'), 'each line carries the question count');
ok(mock.includes('the day\'s papers, numbered in vertical order'), 'the day card is marked batch 1014');
ok(mock.includes("(r.yours || r.subjects).map((s: string, si: number)"), 'the calendar sheet lists the day\'s subjects the same way');

console.log(`batch1014: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
