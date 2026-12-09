// Batch 263: the subject directory reads the programme's NAME against the
// registry before its category (the QA facility's NECO programme still carries
// category JAMB, which drew the JAMB subject list — Use of English, no English
// Language — whenever NECO was picked), dedupes same-named facility subjects
// (a stray second Use of English printed the subject twice), renders the
// question preview in every acquisition mode (it used to sit inside the
// paste/AI-only wrapper, so bank fetches had nothing to preview), keys the
// Regenerate label to real AI provenance, and removes the stray helper comment
// that rendered as text under the acquisition mode toggle.
import { readFileSync } from 'fs';
import { join } from 'path';
import { programmeRegistryExamName, registrySubjectsForExam } from '../../lib/examRegistryClient';

let pass = 0; let fail = 0;
const R: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) { pass++; } else { fail++; R.push(name); } };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const root = 'src';
const er = src(`${root}/lib/examRegistryClient.ts`);
const at = src(`${root}/components/tutor-portal/tabs/AssessmentTab.tsx`);
const cbt = src(`${root}/components/academics/CBTManager.tsx`);
const sv = src(`${root}/components/settings/SettingsView.tsx`);

// runtime: the name wins over a stale category
const fixture = [
  { id: 'exam-jamb', name: 'JAMB', subjects: ['USE OF ENGLISH', 'MATHEMATICS'] },
  { id: 'exam-neco', name: 'NECO', subjects: ['ENGLISH LANGUAGE', 'MATHEMATICS'] },
];
ok('rt: NECO programme named NECO resolves by name, not its JAMB category', programmeRegistryExamName(fixture, { name: 'NECO', category: 'JAMB' }) === 'NECO');
ok('rt: NECO registry carries English Language', registrySubjectsForExam(fixture, 'NECO').includes('ENGLISH LANGUAGE'));
ok('rt: NECO registry does not carry Use of English', !registrySubjectsForExam(fixture, 'NECO').includes('USE OF ENGLISH'));
ok('rt: unknown name falls back to the category', programmeRegistryExamName(fixture, { name: 'Science Track', category: 'JAMB' }) === 'JAMB');
ok('rt: unmatched name and category keeps the old fallback', programmeRegistryExamName(fixture, { name: 'Science Track', category: '' }) === 'Science Track');
ok('rt: empty programme stays empty', programmeRegistryExamName(fixture, null) === '');

// examRegistryClient
ok('er: helper exported', er.includes('export function programmeRegistryExamName'));
ok('er: name read before category', er.indexOf("registrySubjectsForExam(list, name)") !== -1 && er.indexOf("registrySubjectsForExam(list, name)") < er.indexOf("registrySubjectsForExam(list, category)"));

// both composers
for (const [tag, body] of [['cbt', cbt], ['at', at]] as const) {
  ok(`${tag}: programmeName rides the name-first resolver`, body.includes('programmeRegistryExamName(registryExams, programmes.find'));
  ok(`${tag}: programme switch re-checks with the resolver`, body.includes('programmeRegistryExamName(registryExams, np)'));
  ok(`${tag}: subject list dedupes same-named facility subjects`, body.includes('seenSubjectNames'));
}

// preview outside the paste/AI-only wrapper (admin)
ok('cbt: preview move noted', cbt.includes('It now renders in every acquisition mode'));
ok('cbt: preview block still keys off activeModeQ', cbt.includes('activeModeQ.length) > 0 && ('));

// regenerate means AI actually ran
ok('cbt: non-Mock regenerate reads AI questions only', cbt.includes(': generatedQuestions.length > 0;'));
ok('cbt: parsedQuestions no longer flips the regenerate label', !cbt.includes('parsedQuestions.length > 0 || generatedQuestions.length > 0'));
ok('cbt: Mock regenerate reads the per-subject ai flag', cbt.includes('mockSubjectData[activeMockSubjectId]?.ai &&'));
ok('cbt: mockSubjectData carries the ai flag', cbt.includes('ai?: boolean }>>({})'));
ok('cbt: AI generation marks ai true', cbt.includes('questions: formattedQuestions, ai: true'));
ok('cbt: paste parsing marks ai false', cbt.includes('[subjectId]: { ...prev[subjectId], questions, ai: false }'));
ok('cbt: AI button honours the free-plan lock', cbt.includes('disabled={generatingAI || aiLocked}'));
ok('cbt: aiLocked derived like the tutor', cbt.includes('const aiLocked = !!(qgenCredits && !qgenCredits.available);'));
ok('at: regenerate reads AI questions only', at.includes('const hasGeneratedBefore = generatedQuestions.length > 0;'));
ok('at: parsedQuestions no longer flips the regenerate label', !at.includes('parsedQuestions.length > 0 || generatedQuestions.length > 0'));

// the stray helper text is gone from both composers
ok('at: stray comment text removed', !at.includes('bank mode is bank-only') && !at.includes('brings them back'));
ok('cbt: stray comment text removed', !cbt.includes('bank mode is bank-only') && !cbt.includes('brings them back'));

// batch 261 pins still hold
ok('er: batch 261 object-aware read intact', er.includes("typeof s === 'string' ? s"));
ok('er: batch 259 public-endpoint fallback intact', er.includes('list.length > 0 ? list : authed()'));
ok('cbt: shared matcher still wired', cbt.includes('registrySubjectsForExam(registryExams, programmeName)'));
ok('at: shared matcher still wired', at.includes('registrySubjectsForExam(registryExams, programmeName)'));
ok('sv: seeder still rides the shared matcher', sv.includes('registrySubjectsForExam(regDocs, r.name)'));

// guard: no newer batch in the guarded files
const files = [er, at, cbt, sv];
let newer = 0;
for (const d of files) {
  if (/Batch\s*26[4-9]/.test(d)) newer++;
}
ok('no batch 264+ refs', newer === 0);

console.log(`batch 263: ${pass} passed, ${fail} failed`);
if (fail) { console.log(R.join('\n')); process.exit(1); }
