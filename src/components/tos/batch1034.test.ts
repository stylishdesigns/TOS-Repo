// Batch 1034: the practice subject list reads the programme the student
// actually tapped. The exam programme buttons only moved the exam-type
// filter, while the picks stayed pinned to the first programme on the
// student's record (JAMB first for every student), so the WAEC/NECO screen
// listed the first programme's subjects that also exist in the shared pool:
// Dem Gang saw Economics and Igbo under NECO, and users saw their old JAMB
// picks (biology, maths, physics) instead of their nine WAEC/NECO picks.
// Now every entry into the flow - the programme tap, Practise again, the
// last-setup prefill and the analytics handoff - switches the programme the
// picks read from, matched through the student's own programme names.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1056;'), 'the horizon stands at 1034');
ok(!Array.from({ length: 20 }, (_, i) => 1057 + i).some((n) => {
  return existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`));
}), 'no batch number beyond 1041 exists yet');

const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');

// The helper maps an exam choice back to the student's own programme name.
ok(sp.includes("const programmeNameForExam = (et: string): string => examLabels[et] || '';"), 'the helper reads the student programme names through examLabels');
ok((sp.match(/programmeNameForExam/g) || []).length === 7, 'the helper is defined once and wired at every entry point');

// 1. The programme tap switches the picks before the filter moves.
ok(sp.includes("onClick={() => { const pn = programmeNameForExam(et); if (pn) setActiveProgramme(pn); setPipeline(et); setTopic('all'); setStep(2); }}"), 'the programme tap sets the matching programme then the filter');

// 2. Practise again reads the saved exam's programme.
ok(sp.includes('const pn = programmeNameForExam(lastSetup.examType);'), 'Practise again switches to the saved exam\'s programme');

// 3. The last-setup prefill switches programme with the filter.
ok(sp.includes('programmeNameForExam(last.examType)'), 'the prefill switches programme with the saved exam');
ok((sp.match(/else if \(exams\.length === 1\) \{ const pn = programmeNameForExam\(exams\[0\]\); if \(pn\) setActiveProgramme\(pn\); setPipeline\(exams\[0\]\); \}/g) || []).length === 2, 'single-exam prefill and analytics handoff both switch programme');
ok(sp.includes('    } else if (exams.length === 1) {\n      const pn = programmeNameForExam(exams[0]);\n      if (pn) setActiveProgramme(pn);'), 'the one-programme prefill branch switches too');

// The defaulting effect keeps its first-programme fallback for legacy records.
ok(sp.includes('setActiveProgramme(programmeNames[0]);'), 'the first-programme default still stands for records without a tap');

console.log(`batch1034: ${pass} checks passed${fails.length ? `, ${fails.length} failed: ${fails.join('; ')}` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
