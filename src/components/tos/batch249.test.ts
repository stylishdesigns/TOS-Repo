// Batch 249: exam programme pickers beside Subject and Topic in both
// assessment composers, source-aware bank preview, Exam Programmes under
// Facility Identity, and WAEC & NECO as one shared registry card + one chip.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; let fail = 0;
const R: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) { pass++; } else { fail++; R.push(name); } };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const root = 'src';
const at = src(`${root}/components/tutor-portal/tabs/AssessmentTab.tsx`);
const cbt = src(`${root}/components/academics/CBTManager.tsx`);
const lib = src(`${root}/components/tos/TosQuestionLibrary.tsx`);
const reg = src(`${root}/components/tos/TosExamRegistry.tsx`);
const set = src(`${root}/components/settings/SettingsView.tsx`);
const cli = src(`${root}/lib/examRegistryClient.ts`);

// examRegistryClient
ok('client: WAEC/NECO one pool', cli.includes("key === 'WAEC & NECO'") && cli.includes("'waec', 'neco', 'waec_neco'"));
ok('client: BECE no bank', cli.includes("if (key === 'BECE') return [];"));
ok('client: JAMB only jamb', cli.includes('JAMB') && !/JAMB[\s\S]{0,120}'waec'/.test(cli));
ok('client: match helper exists', cli.includes('export function bankQuestionMatchesExam'));
ok('client: registry subjects', cli.includes('export function registrySubjectsForExam'));
ok('client: collapse chips', cli.includes('export function collapseWaecNecoChips'));
ok('client: merged chip name', cli.includes("'WAEC & NECO'"));
ok('client: fetches registry', cli.includes('/api/tos/exam-types'));

// AssessmentTab (tutor composer)
ok('at: client import', at.includes("from '../../../lib/examRegistryClient'"));
ok('at: bank filter by programme', at.includes('bankQuestionMatchesExam(q.examType, examKeysForProgramme(programmeName))'));
ok('at: row picker label once', (at.match(/Exam Programme<\/label/g) || []).length === 1);
ok('at: preview source-aware', at.includes("'Question Bank Preview'"));
ok('at: registry subjects feed picker', at.includes('registrySubjectsForExam'));
ok('at: loadExamRegistry', at.includes('loadExamRegistry'));

// CBTManager (admin composer)
ok('cbt: client import', cbt.includes("from '../../lib/examRegistryClient'"));
ok('cbt: bank filter by programme', cbt.includes('bankQuestionMatchesExam(q.examType, examKeysForProgramme(programmeName))'));
ok('cbt: row picker label once', (cbt.match(/Exam Programme<\/label/g) || []).length === 1);
ok('cbt: preview source-aware', cbt.includes("'Question Bank Preview'"));
ok('cbt: registry subjects feed picker', cbt.includes('registrySubjectsForExam'));
ok('cbt: loadExamRegistry', cbt.includes('loadExamRegistry'));

// TosQuestionLibrary: one chip for WAEC & NECO, gate cards collapsed too
ok('lib: client import', lib.includes("from '../../lib/examRegistryClient'"));
ok('lib: chips collapsed', lib.includes('collapseWaecNecoChips(exams as any).map'));
ok('lib: gate collapsed', (lib.match(/collapseWaecNecoChips\(exams as any\)/g) || []).length >= 2);
ok('lib: merged chip key', lib.includes("'waec_neco'"));
ok('lib: chip pick uses chipKey', lib.includes('pickExam(chipKey)'));

// TosExamRegistry: one combined card writing both registry docs
ok('reg: client import', reg.includes("from '../../lib/examRegistryClient'"));
ok('reg: rows collapsed', reg.includes('collapseWaecNecoChips'));
// Batch 306: the saves resolve the docs' real ids through targetsForExam;
// the bare waec/neco ids they used to PATCH were never real doc ids, so
// every combined-card save died with 404 "That exam is not registered."
ok('reg: save hits both docs', (reg.match(/const targets = targetsForExam\(ex\);/g) || []).length >= 2 && !reg.includes("['waec', 'neco'] : [ex.id]"));
ok('reg: merged card, no remove', reg.includes("=== 'WAEC & NECO' ? ("));

// SettingsView: Exam Programmes under Facility Identity
ok('set: client import', set.includes("from '../../lib/examRegistryClient'"));
ok('set: block label', set.includes('Exam Programmes'));
ok('set: save function', set.includes('const saveExamProgrammes'));
ok('set: wired into one save', set.includes('const progError = await saveExamProgrammes();'));
ok('set: the pair rows count a legacy merged programme as existing', set.includes("isExamPair && n === 'WAEC & NECO'"));
ok('set: adds registry subjects', set.includes('registrySubjectsForExam(regDocs, r.name)'));
ok('set: archives dropped', set.includes("{ status: 'Archived' }"));
ok('set: one save covers all', set.includes('accentError || policyError || progError'));

// the user's live bug: no top-of-form programme picker left in either composer
ok('at: no legacy top picker', !at.includes('Exam Programme</label>\n                      </div>'));
ok('cbt: pickers in the subject row', /Exam Programme<\/label>/.test(cbt));

// no batch 250 yet
let newer = 0;
for (const d of [at, cbt, lib, reg, set, cli]) {
  if (/Batch\s*250/.test(d)) newer++;
}
ok('no batch 250 refs', newer === 0);

console.log(`batch 249: ${pass} passed, ${fail} failed`);
if (fail) { console.log(R.join('\n')); process.exit(1); }
