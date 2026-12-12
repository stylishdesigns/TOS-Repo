// Batch 905 (assessment form trims): the department selector is gone from
// both assessment forms (saves pin 'All', so subject picks govern visibility),
// the format-guide copy buttons keep one steady colour (no hover repaint, and
// the dark sweep no longer whitewashes their icon on its own light chip), and
// the tutor class popup shows study materials only when one is attached.
import { readFileSync, existsSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else fails.push(msg); };

const cbt = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
const sched = readFileSync('src/components/tutor-portal/tabs/ScheduleTab.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');

// 1. Department selector removed from both forms.
ok(!cbt.includes('label="Department"'), 'admin form: no Department select');
ok(!cbt.includes("'All Departments'"), 'admin form: option list gone');
ok(!tutor.includes('label="Department"'), 'tutor form: no Department select');
ok(!tutor.includes("'All Dept'"), 'tutor form: option list gone');

// 2. Saves and edit prefills pin All, so the department gate can no longer
// hide a subject-matched assessment from a student.
ok(cbt.includes("department: 'All',\n        mode:"), 'admin save pins All');
ok(cbt.includes("department: 'All',\n      tutorId:"), 'admin edit prefill pins All');
ok(tutor.includes("department: 'All',\n      mode:"), 'tutor save pins All');
ok(tutor.includes("department: 'All',\n      hasDuration:"), 'tutor edit prefill pins All');

// 3. Format-guide copy buttons: one steady colour, no hover repaint.
const STEADY = 'bg-slate-100 text-slate-600 rounded-md z-10';
ok(cbt.split(STEADY).length - 1 === 2, 'admin copy buttons steady style x2');
ok(tutor.split(STEADY).length - 1 === 2, 'tutor copy buttons steady style x2');
ok(!cbt.includes('hover:bg-orange-500 hover:text-white rounded-md'), 'admin MCQ copy hover repaint gone');
ok(!cbt.includes('hover:bg-blue-600 hover:text-white rounded-md'), 'admin essay copy hover repaint gone');
ok(!tutor.includes('hover:bg-orange-500 hover:text-white rounded-md'), 'tutor MCQ copy hover repaint gone');
ok(!tutor.includes('hover:bg-blue-600 hover:text-white rounded-md'), 'tutor essay copy hover repaint gone');

// 4. Dark sweep: the icon's slate-600 keeps its own dark colour while it sits
// on the light bg-slate-100 chip, same-element compound like batch 141.
const rules = css.match(/\.tos-canvas-dark \.text-[^\s:{]+:not\(/g) || [];
ok(rules.length >= 15, `the sweep has ${rules.length} text rules with exclusion lists (expected >= 15)`);
const missing = rules
  .map((r) => r.replace(/:not\($/, ''))
  .filter((sel) => {
    const cls = sel.split(' ').pop() as string;
    return !css.includes(`:not(.bg-white${cls}, .bg-slate-100${cls}, .bg-w`);
  });
ok(missing.length === 0, `every sweep rule carries the bg-slate-100 compound; missing: ${missing.join(', ')}`);
ok(!css.includes('.tos-student-dark .text-slate-600:not(.bg-slate-100.text-slate-600'), 'student sweep untouched by the compound');

// 5. Tutor class popup: Study Materials, and only when a material is attached.
ok(sched.includes('>Study Materials</span>'), 'popup label renamed to Study Materials');
ok(!sched.includes('Class Materials'), 'old Class Materials wording gone');
ok(sched.includes('{(canAttach || (viewingSession.materials || []).length > 0) && ('), 'popup section gated on attached materials or consent attach');
ok(sched.includes('{(viewingSession.materials || []).length > 0 && <span'), 'label renders only with an attached material');

// 6. Chain guards realigned to 907.
for (const n of ['batch901', 'batch902', 'batch903', 'batch904']) {
  ok(readFileSync(`src/components/tos/${n}.test.ts`, 'utf8').includes("'no batch 907 yet'"), `${n}: ahead-guard moved to 907`);
}
ok(!existsSync('src/components/tos/batch907.test.ts'), 'no batch 907 yet');

console.log(`batch905: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAIL ' + f); process.exit(1); }
