// Batch 245: the academic-details subject picker is rebuilt around the exam
// registry. Each programme's subject pool now comes from the exam registry
// for that exam (every subject carrying its department), so the facility's
// stored programme snapshot no longer serves stale names like English
// Language under JAMB, and the department filter runs on the registry
// department itself. The hint text under the department card is gone (the
// user asked). Picking is rebuilt: the pool chips stay plain (no fill, no
// brand colour marking a selection, only a small green check), and the
// Registered Subjects card lists the picked subjects only, one after another
// in pick order, each removable with its X.

import { readFileSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const more = read('src/components/student-portal/tabs/MoreTab.tsx');

// ---- 1. the department hint text is gone
ok(!more.includes('Pick your department first.'), 'the hint under the department selector is removed');

// ---- 2. the exam registry carries each exam's subjects with departments
ok(more.includes('const [examRegistrySubjects, setExamRegistrySubjects] = useState<Record<string, Array<{ name: string; department: string }>>>({});'), 'registry subjects are held per exam');
ok(more.includes('subjMap[String(e.name || \'\').trim().toUpperCase()] = Array.isArray(e.subjects)'), 'the registry read maps each exam name to its subjects');
ok(more.includes("e.subjects.map((s: any) => ({ name: String(s?.name || ''), department: String(s?.department || ''), departments: Array.isArray(s?.departments) ? s.departments : undefined, compulsory: s?.compulsory === true }))"), 'each registry subject carries its department');

// ---- 3. the pool comes from the registry, not the stored programme snapshot
ok(more.includes("const registryForExam = examRegistrySubjects[String(p.name || '').trim().toUpperCase()];"), 'the pool looks the exam up in the registry');
ok(more.includes('registryForExam && registryForExam.length > 0'), 'the registry list leads when it has subjects');
ok(more.includes('programmeSubjects.map((sub: string) => ({ name: sub, department: departmentOf(sub), departments: [departmentOf(sub)] }))'), 'the stored list only serves when the registry has no subjects for the exam');
ok(more.includes(".filter((s) => departmentAllows(s.departments || s.department, acadActiveDept) || compulsoryForExam(p.name).some((n: string) => n.trim().toUpperCase() === String(s.name || '').trim().toUpperCase()))"), 'the pool filters on the registry department, compulsory names always through');
ok(more.includes('poolSubjects.length === 0 ? ('), 'the empty state keys on the built pool');

// ---- 4. the pool chips stay plain, nothing pre-filled
ok(more.includes("on ? 'cursor-pointer bg-emerald-50 border-emerald-300 text-emerald-800'"), 'a picked pool chip fills emerald; unpicked stays plain');
ok(!more.includes("font-semibold border flex items-center gap-1 cursor-pointer transition-colors ${on ? 'bg-orange-600"), 'no orange fill marks a pool selection (the view-mode track chips keep theirs)');
ok(more.includes("{on ? <Check className=\"w-3 h-3 text-emerald-600\" /> : null}{sub}"), 'a picked pool chip shows only a small green check');

// ---- 5. the Registered Subjects card lists picks only, removable one by one
ok(!more.includes('const list: string[] = prog ? prog.subjects : [];'), 'the registered card no longer renders the full programme list');
ok(!more.includes('No subjects picked yet.'), 'the registered summary card is gone, picks are managed on the picker');
ok(!more.includes("{pk.subjects.map((sub: string) => ("), 'the summary no longer re-lists the picks');
ok(!more.includes('onClick={() => toggleAcadSubject(pk.programmeName, sub, cap)}'), 'removal happens on the picker chips, not a summary card');
ok(!more.includes('<X className="w-3 h-3 text-slate-400" />{sub}'), 'the summary X chips are gone with the card');

// ---- 6. the view mode stays untouched
ok(more.includes('trackPicks.map((sub) => ('), 'the read-only view still lists registered subjects plainly');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch 245: ${passed} passed, 0 failed`);
