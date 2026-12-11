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
ok(more.includes("e.subjects.map((s: any) => ({ name: String(s?.name || ''), department: String(s?.department || ''), departments: Array.isArray(s?.departments) ? s.departments : undefined }))"), 'each registry subject carries its department');

// ---- 3. the pool comes from the registry, not the stored programme snapshot
ok(more.includes("const registryForExam = examRegistrySubjects[String(p.name || '').trim().toUpperCase()];"), 'the pool looks the exam up in the registry');
ok(more.includes('registryForExam && registryForExam.length > 0'), 'the registry list leads when it has subjects');
ok(more.includes('programmeSubjects.map((sub: string) => ({ name: sub, department: departmentOf(sub), departments: [departmentOf(sub)] }))'), 'the stored list only serves when the registry has no subjects for the exam');
ok(more.includes('.filter((s) => departmentAllows(s.departments || s.department, acadActiveDept))'), 'the pool filters on the registry department');
ok(more.includes('poolSubjects.length === 0 ? ('), 'the empty state keys on the built pool');

// ---- 4. the pool chips stay plain, nothing pre-filled
ok(more.includes('className="px-2 py-1 rounded-full text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition-colors bg-white border-slate-200 text-slate-700 hover:border-slate-400"'), 'pool chips render plain in both states');
ok(!more.includes("font-semibold border flex items-center gap-1 cursor-pointer transition-colors ${on ? 'bg-orange-600"), 'no orange fill marks a pool selection (the view-mode track chips keep theirs)');
ok(more.includes("{on ? <Check className=\"w-3 h-3 text-emerald-600\" /> : null}{sub}"), 'a picked pool chip shows only a small green check');

// ---- 5. the Registered Subjects card lists picks only, removable one by one
ok(!more.includes('const list: string[] = prog ? prog.subjects : [];'), 'the registered card no longer renders the full programme list');
ok(more.includes('No subjects picked yet.'), 'an empty pick list says so plainly');
ok(more.includes("{pk.subjects.map((sub: string) => ("), 'the card lists the picked subjects only');
ok(more.includes('onClick={() => toggleAcadSubject(pk.programmeName, sub, cap)}'), 'each picked chip is removable from the card');
ok(more.includes('<X className="w-3 h-3 text-slate-400" />{sub}'), 'each picked chip carries its X');

// ---- 6. the view mode stays untouched
ok(more.includes('trackPicks.map((sub) => ('), 'the read-only view still lists registered subjects plainly');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch 245: ${passed} passed, 0 failed`);
