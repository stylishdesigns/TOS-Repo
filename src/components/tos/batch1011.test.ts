// BATCH 1011: the performance section answers when it is empty, and a
// department switch can no longer carry the previous department's subjects
// into the saved combination. The empty tab used to render nothing at all,
// so a student who had not sat any assessment looked like a loading failure;
// it now says why it is empty. Three carry-over doors closed: the streamed
// student record no longer re-seeds a live edit (which silently undid
// batch 939's department reset and brought the old subjects back), a save
// drops every pick the saved department does not allow (and a department
// change refuses to save until at least one subject is picked for the new
// one), and the facility's add-student form resets its picks on a
// department change the same way the student's own editor does.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

// the chain rides forward
const chain = read('src/components/tos/chainState.test.ts');
ok(chain.includes('const NEWEST = 1025;'), 'the chain horizon records batch 1011');
ok(existsSync('src/components/tos/batch1010.test.ts'), 'batch 1010 is on the chain');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

// the empty performance section answers instead of going blank
const perf = read('src/components/student-portal/tabs/PerformanceTab.tsx');
ok(!perf.includes('studentResults.length === 0 ? null : ('), 'the empty performance section no longer renders null');
ok(perf.includes('No performance yet'), 'the empty state carries its own heading');
ok(perf.includes('Take your first assessment and your performance will show here.'), 'the empty state tells the student what fills it');
ok(perf.includes('BATCH 1011'), 'the empty state names the batch');

// a streamed student update cannot clobber an edit in progress
const more = read('src/components/student-portal/tabs/MoreTab.tsx');
ok(more.includes('BATCH 1011: a live student update no longer clobbers an edit in progress'), 'the re-seed guard names the clobber it stops');
ok(more.includes('if (acadEditing) return;'), 'the seed effect stands down while the editor is live');
ok(/useEffect\(\(\) => \{\n    if \(acadEditing\) return;\n    setAcadDeptDraft/.test(more), 'the guard sits inside the seeding effect');
ok(/\[student\.id, student\.department, student\.programmeName, student\.programmes, student\.subjects, centreProgrammeNames, acadEditing\]/.test(more), 'the seeding effect watches the editing flag');

// the save drops whatever the department does not allow, and a department
// change refuses to save until the new subjects are picked
ok(more.includes('BATCH 1011: the combination a save writes can no longer carry a previous'), 'the save rule is named where it is written');
ok(more.includes('const sanitizeAcadPicks'), 'the save sanitizes every programme pick');
ok(more.includes('isCompulsorySubject(programmeName, s) || allowedUnderAcadDept(s) || registryAllowsUnderDraft(programmeName, s)'), 'compulsory subjects survive the sweep, department outsiders do not');
ok(more.includes("body: { department: acadDeptDraft, programmes: cleaned }"), 'the save posts the cleaned picks, not the raw draft');
ok(more.includes("title: 'Pick Your New Subjects'"), 'a department change with no new subjects refuses to save with a clear error');
ok(more.includes('You changed your department. Pick the subjects for it, then save.'), 'the refusal tells the student what to do');
ok(more.includes('selectableCentreSubjects.length > 0'), 'a department with no registered subjects cannot trap the save');
ok(more.includes('const cleaned = sanitizedAcadPicks;'), 'the save reads the same sanitized set the dirty check sees');
ok(more.includes('JSON.stringify(sanitizedAcadPicks) !== acadPicksJson'), 'a legacy carry-over lights the Save button on its own');
ok(more.includes('setAcadPicksBase(JSON.stringify(cleaned));'), 'the dirty pair syncs after a save so the button settles');

// the registered-subjects picker cannot write another department's subjects back
ok(more.includes('BATCH 1011: a saved subject can no longer ride in from another'), 'the subjects picker save names its sweep');
ok(/const cleanedSubjects = Array\.from\(draftSubjects as Set<string>\)[\s\S]*?departmentAllows\(found\.departments \|\| found\.department, student\.department \|\| ''\)/.test(more), 'the picker save keeps only department-allowed subjects');
ok(more.includes('`${cleanedSubjects.length} subject'), 'the picker toast counts what actually saved');

// the facility's add-student form follows the same department rule
const list = read('src/components/students/StudentsList.tsx');
ok(!list.includes("subjects: f.subjects.filter((sub) => subjectsFor(val).includes(sub))"), 'the dead flat-subject filter is gone');
ok(list.includes('BATCH 1011: switching department resets the subject picks'), 'the admin form names the reset');
ok(list.includes('setProgrammePicks((prev) => prev.map((x) => ({ ...x, subjects: x.subjects.filter((s) => isCompulsorySubject(x.programmeName, s)) })));'), 'the admin form resets each pick to the compulsory set on a department change');

console.log(`batch1011: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => `  FAIL: ${f}`).join('\n')); process.exit(1); }
