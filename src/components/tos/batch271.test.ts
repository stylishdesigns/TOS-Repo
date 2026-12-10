// Batch 271: the essay-mode programme dropdown went empty again on live
// data. Batch 266's fix reads essay support from the registry entry the
// programme's NAME resolves to, but the public registry serves only id,
// name, subject counts and the subject list; it carries no questionType at
// all. So for every registry-matched programme the qt check stayed undecided
// and the code fell through to the programme's STORED category, which for
// this facility's NECO cohort is still the stale "JAMB". NECO got dropped
// exactly like before and the dropdown rendered empty (verified live on
// preview-9: MCQ mode lists JAMB and NECO, Essay mode lists nothing). The
// fallback now decides by the RESOLVED registry name: a programme that
// resolved to NECO or WAEC does essay, one that resolved to JAMB does not.
// The stored category stays the fallback only when nothing matched.
import { readFileSync } from 'fs';
import { programmeSupportsEssay } from '../../lib/examRegistryClient';

let pass = 0, fail = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else { fail++; fails.push(msg); } };

const reg = [
  { id: 'exam-neco', name: 'NECO', minSubjects: 8, maxSubjects: 9, subjects: [{ name: 'ENGLISH LANGUAGE', department: 'General' }] },
  { id: 'exam-waec', name: 'WAEC', minSubjects: 8, maxSubjects: 9, subjects: [{ name: 'ENGLISH LANGUAGE', department: 'General' }] },
  { id: 'exam-jamb', name: 'JAMB', minSubjects: 4, maxSubjects: 4, subjects: [{ name: 'USE OF ENGLISH', department: 'General' }] },
];

// ---- 1. the live-data case the facility hit: NECO programme still carrying
// the stale JAMB category, registry entry has no questionType
ok(programmeSupportsEssay(reg, { name: 'NECO', category: 'JAMB' }) === true, 'NECO programme with a stale JAMB category does essay (the live regression)');
ok(programmeSupportsEssay(reg, { name: 'WAEC', category: 'JAMB' }) === true, 'WAEC programme with a stale JAMB category does essay');
ok(programmeSupportsEssay(reg, { name: 'JAMB', category: 'JAMB' }) === false, 'JAMB stays MCQ-only');
ok(programmeSupportsEssay(reg, { name: 'JAMB', category: 'NECO' }) === false, 'JAMB programme with a stale NECO category stays MCQ-only');

// ---- 2. a registry entry that DOES carry questionType still decides
ok(programmeSupportsEssay([{ id: 'exam-neco', name: 'NECO', questionType: 'mcq', subjects: [] }], { name: 'NECO', category: 'NECO' }) === false, 'an mcq-typed registry entry stays MCQ-only');
ok(programmeSupportsEssay([{ id: 'exam-neco', name: 'NECO', questionType: 'essay', subjects: [] }], { name: 'NECO', category: 'NECO' }) === true, 'an essay-typed registry entry does essay');

// ---- 3. no registry match at all keeps the stored-category fallback
ok(programmeSupportsEssay(reg, { name: 'SOMETHING ELSE', category: 'WAEC' }) === true, 'an unmatched programme with a WAEC category does essay');
ok(programmeSupportsEssay(reg, { name: 'SOMETHING ELSE', category: 'JAMB' }) === false, 'an unmatched programme with a JAMB category stays MCQ-only');
ok(programmeSupportsEssay(reg, null) === false, 'a missing programme never does essay');

// ---- 4. the fallback reads the resolved registry name, not the stale category
const er = readFileSync('src/lib/examRegistryClient.ts', 'utf8');
ok(er.includes('const resolved = String((entry as any)?.name || \'\').trim().toUpperCase();'), 'the resolved registry name decides when no questionType exists');
ok(/const resolved[\s\S]*?MCQ_ONLY_CATEGORY_FALLBACK\.includes\(resolved\)/.test(er), 'the resolved name is checked against the MCQ-only list');
ok(/const category = String\(p\.category \|\| ''\)\.trim\(\)\.toUpperCase\(\);\s*\n\s*return !MCQ_ONLY_CATEGORY_FALLBACK\.includes\(category\);\s*\n\}/.test(er), 'the stored category stays the fallback only after the entry branch');

// ---- 5. guard: no newer batch in the guarded files
let newer = 0;
for (const d of [er, readFileSync('src/components/academics/CBTManager.tsx', 'utf8'), readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8'), readFileSync('src/components/common/BankQuestionPicker.tsx', 'utf8')]) {
  if (/Batch\s*28[2-9]|Batch\s*29[0-9]|Batch\s*3[0-9][0-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 282+ refs');

console.log(`batch271: ${pass} passed, ${fail} failed`);
if (fail) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
