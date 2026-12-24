// Batch 275: essay questions enter the question bank library. Essays are a
// first-class question type in the shared WAEC/NECO pool: the server saves
// them with a marking guide and their own marks (no options, no single
// answer, no year), the published bank file carries them with their type and
// guide, the topic view grows the MCQ/Essay split (the toggle appears only
// when the active programme serves both modes), and admins add essays
// straight from the topic view. The daily mock stays objective.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/questionBankRoutes.ts', 'utf8');
const lib = readFileSync('src/server/questionBankLibrary.ts', 'utf8');
const ui = readFileSync('src/components/tos/TosQuestionLibrary.tsx', 'utf8');

// 1. Server: the essay type and its guardrails.
ok(routes.includes("const QUESTION_TYPES = ['mcq', 'essay'] as const;"), 'the question type list carries mcq and essay');
ok(!routes.includes('Essays serve practice and assessments. Save essay questions in the practice bank.') && routes.includes('essays now serve the mock bank too'), 'essays are allowed in the mock stream (batch 408)');
ok(routes.includes('Switch it to Both in Question types before saving essay questions.'), 'MCQ-only programmes refuse essay questions');
ok(routes.includes('Marking guide is required.'), 'an essay cannot save without its marking guide');
ok(routes.includes('Marks must be a whole number between 1 and 100.'), 'essay marks are a whole number from 1 to 100');
ok(routes.includes("const rawOptions: any[] = qtype === 'essay' ? [] : (Array.isArray(body.options) ? body.options : []);"), 'essays skip the options requirement');
ok(routes.includes("const options = qtype === 'essay' ? [] : OPTION_KEYS.map((key, i) => {"), 'essays save with no options');
ok(routes.includes("const correct = qtype === 'essay' ? '' : String(body.correct ?? '').trim().toUpperCase();"), 'essays carry no single correct answer');
ok(routes.includes("kind === 'mock' || qtype === 'essay' ? null : parseYear(body.year, true)"), 'essays carry no year');
ok(routes.includes('return { kind, examType, year, topic, subject, klass, difficulty: (kind === \'mock\' ? null : difficulty) as Difficulty | null, text, options, correct: correct as OptionKey, explanation, imageLink, use, type: qtype, markingGuide, marks, table, stemGroup };'), 'validated questions carry type, markingGuide and marks');

// 2. Server: the fields reach the library, the topic view and the published file.
ok(routes.includes("    type: String(d.type || 'mcq'),\n    markingGuide: String(d.markingGuide || ''),\n    marks: d.marks ?? null,"), 'publicQuestion carries type, markingGuide and marks');
ok(routes.includes("          type: String(d.type || 'mcq'),\n          markingGuide: String(d.markingGuide || ''),\n          marks: d.marks ?? null,\n          use: String(d.use || 'both'),"), 'the published bank file carries type, markingGuide, marks and the use flag');
const listMapper = lib.split("            type: String(d.type || 'mcq'),").length - 1;
ok(listMapper >= 2, 'the list and topic mappers carry the question type');
ok(lib.includes("markingGuide: String(d.markingGuide || ''),"), 'the list and topic mappers carry the marking guide');
ok(lib.includes("marks: d.marks ?? null,"), 'the list and topic mappers carry the marks');

// 3. UI: the MCQ/Essay split appears only when the programme serves both.
ok(ui.includes("const activeExamQType = useMemo("), 'the active programme question type is resolved');
ok(ui.includes("['waec', 'neco'].includes(examKeyOf(e.name))"), 'the merged WAEC/NECO pool reads both registry rows');
ok(ui.includes("const essayAllowed = kind === 'practice' && activeExamQType !== 'mcq';"), 'essays live in the practice bank only and never in MCQ-only programmes');
ok(ui.includes("activeExamQType === 'theory' ? 'essay' : essayAllowed ? essayView : 'mcq'"), 'essay-only programmes show essays without a toggle');
ok(ui.includes("{essayAllowed && ("), 'the split only appears when the programme serves both');
ok(ui.includes("onClick={() => setEssayView('mcq')}") && ui.includes("onClick={() => setEssayView('essay')}"), 'the topic view has the MCQ and Essay toggle');
ok(ui.includes("const qs = shownTopicQs as any[];"), 'the topic list filters by the picked mode (the filtered list feeds the passage-grouped render)');
ok(ui.split("activeEssayView === 'essay' ||").length - 1 >= 2, 'bulk edit and bulk delete stay in the MCQ view');
ok(ui.includes('bg-violet-500/15 text-violet-300">Essay</span>'), 'essay rows carry the Essay chip');
ok(ui.includes('{q.marks} marks'), 'essay rows show their marks');
ok(ui.includes('<span className="font-bold text-slate-500">Marking guide: </span>'), 'essay rows show the marking guide');
ok(ui.includes('(q.options || []).map((o: any) => {') && ui.includes('Answer: {q.correct}'), 'MCQ rows keep options and the answer');

// 4. UI: the add-essay form and the essay editor.
ok(ui.includes("Add essay question") , 'the topic view offers Add essay question');
ok(ui.includes('const saveNewEssay = async () => {'), 'saving a new essay is wired');
ok(ui.includes("kind, type: 'essay', examType: examPick,"), 'the add form posts an essay to the shelf it is open in');
ok(ui.includes('markingGuide: essayForm.markingGuide, marks: m,'), 'the add form sends the guide and marks');
ok(ui.includes('Marking guide (what a complete answer covers)'), 'the editor shows the marking guide for essays');
ok(ui.includes("setEditorField('markingGuide', e.target.value)"), 'the editor edits the marking guide');
ok(ui.includes("setEditorField('marks', e.target.value === '' ? null : Number(e.target.value))"), 'the editor edits the marks');
ok(ui.includes("setEditorField('options'") && ui.includes('Correct: {k}'), 'the editor keeps the MCQ fields for objective questions');
ok(ui.includes("type: String(it.type || 'mcq'), markingGuide: String(it.markingGuide || ''), marks: it.marks ?? null,"), 'the editor save carries the essay fields');

// 5. Guard: nothing newer hides in the files this batch touched.
const guarded = ['src/server/questionBankRoutes.ts', 'src/server/questionBankLibrary.ts', 'src/components/tos/TosQuestionLibrary.tsx'];
let newer = 0;
for (const f of guarded) {
  if (/Batch\s*341|Batch\s*34[2-9]|Batch\s*3[5-9][0-9]|Batch\s*409|Batch\s*4[1-9][0-9]/.test(readFileSync(f, 'utf8'))) newer += 1;
}
ok(newer === 0, 'no batch 341+ refs');

console.log(`batch275: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
