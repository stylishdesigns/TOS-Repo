// Batch 252: each acquisition mode keeps its own questions (Paste, AI and
// Bank never leak into one another; the preview shows only the active mode's
// list and a save gathers everything added), the composers' subject list
// follows the exam registry exactly (no fallback to the facility's whole
// list), and facility subject departments read the exam registry at render.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; let fail = 0;
const R: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) { pass++; } else { fail++; R.push(name); } };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const root = 'src';
const at = src(`${root}/components/tutor-portal/tabs/AssessmentTab.tsx`);
const cbt = src(`${root}/components/academics/CBTManager.tsx`);
const sm = src(`${root}/components/academics/SubjectsManager.tsx`);
const sl = src(`${root}/components/students/StudentsList.tsx`);
const ex = src(`${root}/lib/examSubjects.ts`);

// examSubjects: the registry department map
ok('ex: registryDepartmentMap exported', ex.includes('export const registryDepartmentMap'));
ok('ex: first registry entry wins', ex.includes('if (hit && !map.has(hit.name)) map.set(hit.name, hit.departments || [hit.department]);'));
ok('ex: reads nested exams shape', ex.includes("(exams as { exams?: unknown[] } | null)?.exams"));

// AssessmentTab (tutor composer): per-mode retention
ok('at: paste list state', at.includes('const [pasteQ, setPasteQ] = useState<QuizQuestion[]>([]);'));
ok('at: bank list state', at.includes('const [bankQ, setBankQ] = useState<QuizQuestion[]>([]);'));
ok('at: union derivation', at.includes('[...pasteQ, ...bankQ]'));
ok('at: active mode list', at.includes("setupData.questionInputMode === 'Bank' ? bankQ : setupData.questionInputMode === 'AI' ? generatedQuestions : pasteQ"));
ok('at: no shared parsed state left', !at.includes('setParsedQuestions'));
ok('at: paste parse fills pasteQ', at.includes('setPasteQ(questions);'));
ok('at: ai generate no longer leaks', !/setParsedQuestions\(formattedQuestions\)/.test(at));
ok('at: bank fetch fills bankQ', at.includes('setBankQ(qs);'));
ok('at: bank clear clears bankQ', at.includes('onClear={() => setBankQ([])}'));
ok('at: paste clear clears pasteQ', at.includes("onClick={() => {setPastedText(''); setPasteQ([]);}}"));
ok('at: preview scoped to active mode', at.includes('{activeModeQ.length > 0 && ('));
ok('at: bank preview title', at.includes("'Question Bank Preview'"));
ok('at: ai preview title', at.includes("'AI-Generated Preview'"));
ok('at: paste preview title', at.includes("'Pasted Questions Preview'"));
ok('at: save gathers all modes', at.includes('const finalQuestions = [...parsedQuestions, ...generatedQuestions];'));
ok('at: edit loads into paste mode', at.includes('setPasteQ(exam.questions);'));
ok('at: mode lock counts every mode', at.includes('parsedQuestions.length + generatedQuestions.length > 0'));

// AssessmentTab: strict registry-aligned subject list
ok('at: no facility-list fallback', !/\n    : allSubjects;/.test(at));
ok('at: programme gates the list', at.includes('setupData.programmeId && registrySubjectNames.length > 0'));
ok('at: programme-first empty label', at.includes('Select a programme first...'));
ok('at: registry-miss empty label', at.includes('No subjects in the exam registry for this programme'));
ok('at: unregistered empty label', at.includes("None of this exam's registry subjects are registered yet"));
ok('at: pick cleared when not allowed', at.includes('const keep = Boolean(cur && allowed.includes(String(cur.name).toUpperCase()));'));

// CBTManager (admin composer): same rules, mock flow untouched
ok('cbt: paste list state', cbt.includes('const [pasteQ, setPasteQ] = useState<QuizQuestion[]>([]);'));
ok('cbt: bank list state', cbt.includes('const [bankQ, setBankQ] = useState<QuizQuestion[]>([]);'));
ok('cbt: union derivation', cbt.includes('[...pasteQ, ...bankQ]'));
ok('cbt: active mode list', cbt.includes("setupData.questionInputMode === 'Bank' ? bankQ : setupData.questionInputMode === 'AI' ? generatedQuestions : pasteQ"));
ok('cbt: no shared parsed state left', !cbt.includes('setParsedQuestions'));
ok('cbt: parse fills pasteQ', cbt.includes('setPasteQ(questions);'));
ok('cbt: ai stays in generatedQuestions', cbt.includes('AI questions live only in generatedQuestions'));
ok('cbt: bank fetch fills bankQ', cbt.includes('setBankQ(qs);'));
ok('cbt: mock per-subject flow kept', cbt.includes('setMockSubjectData(prev =>'));
ok('cbt: mock preview branch kept', cbt.includes("setupData.frequency === 'Mock' ? (mockSubjectData[activeMockSubjectId]?.questions?.length || 0) : activeModeQ.length"));
ok('cbt: preview scoped to active mode', cbt.includes("'AI-Generated Preview'") && cbt.includes("'Pasted Questions Preview'"));
ok('cbt: save gathers all modes', cbt.includes('finalQuestions = [...parsedQuestions, ...generatedQuestions];'));
ok('cbt: no facility-list fallback', !/\n    : allSubjects;/.test(cbt));
ok('cbt: programme gates the list', cbt.includes('setupData.programmeId && registrySubjectNames.length > 0'));
ok('cbt: programme-first empty label', cbt.includes('Select a programme first...'));
ok('cbt: pick cleared when not allowed', cbt.includes('const keep = Boolean(cur && allowed.includes(String(cur.name).toUpperCase()));'));

// SubjectsManager: department reads the registry at render
ok('sm: registry map import', sm.includes('registryDepartmentMap'));
ok('sm: effectiveDept helper', sm.includes('const effectiveTags ='));
ok('sm: filter uses effective dept', sm.includes("selectedDept === 'All' || effectiveTags(s).includes(selectedDept"));
ok('sm: badge uses effective dept', sm.includes('departmentBadge(\n                          subjectTagLabel({ departments: effectiveTags(sub) })\n                        )'));
ok('sm: registry chip keeps its own dept', sm.includes('{subjectTagLabel({ departments: effectiveTags(sub) })}'));
ok('sm: edit modal prefills effective dept', sm.includes('effectiveTags(s)'));

// StudentsList: the registration picker reads the registry department
ok('sl: registry map import', sl.includes('registryDepartmentMap'));
ok('sl: registry fetch', sl.includes('/api/public/exam-registry'));
ok('sl: picker uses effective dept', sl.includes("registryDept.get(String(s?.name || '').trim().toUpperCase()) || subjectDepartments(s)"));
ok('sl: general always shows', sl.includes("eff.includes('General') || (!!dept && eff.includes(dept))"));

// no batch 256 yet
let newer = 0;
for (const d of [at, cbt, sm, sl, ex]) {
  if (/Batch\s*256/.test(d)) newer++;
}
ok('no batch 255 refs', newer === 0);

console.log(`batch 252: ${pass} passed, ${fail} failed`);
if (fail) { console.log(R.join('\n')); process.exit(1); }
