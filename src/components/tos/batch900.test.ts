// Batch 900 (reserved band for this session, renamed from 289 through five parallel-session collisions): the essay block goes stemless and the marker apportions. The
// owner ruled (11 Dec 2026) that an essay question must NOT carry an
// instruction line before part (a) - the question opens directly at its
// number, then (a), then (i)/(ii) beneath it, then (b); sub-points sit under
// randomised part letters across the bank (sometimes only (a), sometimes (b),
// sometimes (a)+(c)); one total mark rides the whole question and the AI
// marker decides how it splits across the parts. All 330 bank essays are
// re-authored in place through the qb-essay doors.

import { readFileSync } from 'fs';
import { parseEssayBlock, buildEssayQuestionFromBlock } from '../../utils/essay';
import { toComposerQuestions, type BankSourceQuestion } from '../../utils/bankPick';
import { buildMarkingPrompt, parseMarkingResponse, validateMarkingBody, type MarkingItem } from '../../server/essayMarking';
import { validateEssayBlock } from '../../server/aiClient';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };
const throws = (fn: () => unknown, m: string) => { try { fn(); fails.push(m); } catch { pass++; } };

const stemlessBlock = [
  'a. Define inflation.',
  'Answer: Inflation is a persistent increase in the general price level of goods and services over a period of time.',
  'b. State:',
  'i. Two major causes of inflation.',
  'Answer: Excessive money supply and increased production costs.',
  'ii. One effect of inflation on consumers.',
  'Answer: Reduced purchasing power.',
].join('\n');

// 1. The parser opens stemless blocks at part (a): no instruction stem.
const struct = parseEssayBlock(stemlessBlock.split('\n'));
ok(struct.stem === '', 'a stemless block carries no stem');
ok(struct.parts.length === 2, 'both parts parse from a stemless block');
ok(struct.parts[0].label === 'a' && struct.parts[0].text === 'Define inflation.', 'part (a) parses from the first line');
ok(struct.parts[1].subParts.length === 2, 'sub-points parse under part (b)');
ok(struct.parts[1].subParts[0].answer === 'Excessive money supply and increased production costs.', 'sub-point answers ride through');
ok(struct.stemAnswer === '', 'no stray stem answer is invented');

// 2. A block WITH an opening statement still parses exactly as before.
const stemmed = parseEssayBlock([
  '1. Discuss the causes and effects of inflation in an economy.',
  'a. Define inflation.',
  'Answer: Inflation is a persistent increase in the general price level of goods and services over a period of time.',
  'b. State two causes of inflation.',
  'Answer: Excessive money supply and increased production costs.',
]);
ok(stemmed.stem === 'Discuss the causes and effects of inflation in an economy.', 'a stemmed block keeps its stem');
ok(stemmed.parts.length === 2, 'a stemmed block keeps its parts');

// 3. The validator and the block builder accept the stemless shape.
const verdict = validateEssayBlock(stemlessBlock);
ok(verdict.valid, `a stemless block passes validation${verdict.valid ? '' : ': ' + verdict.reason}`);
const built = buildEssayQuestionFromBlock(stemlessBlock);
ok(built.question === '', 'a stemless build carries an empty question stem');
ok((built.parts || []).length === 2, 'a stemless build still carries its parts');
ok(built.explanation.includes('Answer: Inflation is a persistent'), 'a stemless build keeps the model answers in the raw carry');

// 4. The composer builds bank essays from the marking guide and accepts stemless ones.
const row: BankSourceQuestion = {
  id: 'e1',
  topic: 'Money and Inflation',
  text: stemlessBlock.split('\n').filter((l) => !/^Answer:/i.test(l)).join('\n'),
  markingGuide: stemlessBlock,
  options: [],
  correct: '',
  type: 'essay',
};
const composed = toComposerQuestions([row], buildEssayQuestionFromBlock);
ok(composed.length === 1, 'a stemless bank essay is not skipped for having no question stem');
ok((composed[0].parts || [])[0]?.answer === 'Inflation is a persistent increase in the general price level of goods and services over a period of time.', 'the composer builds from the marking guide so the answer box fills');
const bareRow: BankSourceQuestion = { ...row, markingGuide: undefined };
ok(toComposerQuestions([bareRow], buildEssayQuestionFromBlock).length === 1, 'a row without a marking guide still builds from its text');

// 5. The marker carries the essay's own total and apportions it.
const item = (over: Partial<MarkingItem> = {}): MarkingItem => ({
  questionIndex: 3,
  stem: '',
  subject: 'ECONOMICS',
  topic: 'Money and Inflation',
  targetExam: 'WAEC/NECO',
  totalEssayMarks: 20,
  essayMarks: 5,
  leaves: [
    { key: 'a', question: 'Define inflation.', modelAnswer: 'A persistent rise in the general price level.', maxMarks: 0, studentAnswer: 'Rise in general price level.' },
    { key: 'b-i', question: 'Two major causes of inflation.', modelAnswer: 'Excess money supply; rising costs.', maxMarks: 0, studentAnswer: 'Money supply.' },
  ],
  ...over,
});
const body = validateMarkingBody({ items: [item()], totalEssayMarks: 20 });
ok(body.items[0].essayMarks === 5, "the essay's own total rides through the validator");
ok(body.items[0].leaves.every((l) => l.maxMarks === 0), 'leaves need no per-part allocation any more');

const prompt = buildMarkingPrompt([item()]);
ok(prompt.includes('essay total 5 marks'), 'the prompt carries the essay total, not the paper total');
ok(!prompt.includes('marks available'), 'the prompt no longer shows a per-part allocation');
ok(prompt.includes('those 10 split across'), 'the prompt tells the marker to apportion the flat 10');

const aiAnswer = JSON.stringify({
  grades: [{ questionIndex: 3, grades: [
    { key: 'a', maxMarks: 2, marksAwarded: 2, missedPoints: [], feedback: 'Clear.' },
    { key: 'b-i', maxMarks: 3, marksAwarded: 1, missedPoints: ['one more cause'], feedback: 'Give both causes.' },
  ] }],
});
const grades = parseMarkingResponse(aiAnswer, [item()]);
ok(grades.length === 2, 'every part comes back marked');
ok(grades[0].maxMarks === 2 && grades[1].maxMarks === 3, "the AI's apportionment is the per-part max");
ok(grades[1].marksAwarded === 1, 'awarded marks ride through within the share');

// Shares that do not sum to the total get rescaled to it.
const lopsided = JSON.stringify({
  grades: [{ questionIndex: 3, grades: [
    { key: 'a', maxMarks: 4, marksAwarded: 4, missedPoints: [], feedback: '' },
    { key: 'b-i', maxMarks: 1, marksAwarded: 0, missedPoints: [], feedback: '' },
  ] }],
});
const rescaled = parseMarkingResponse(lopsided, [item()]);
ok(rescaled.reduce((s, g) => s + g.maxMarks, 0) === 5, 'shares are rescaled to sum to the essay total');

const noMax = JSON.stringify({
  grades: [{ questionIndex: 3, grades: [
    { key: 'a', marksAwarded: 4, missedPoints: [], feedback: '' },
    { key: 'b-i', marksAwarded: 0, missedPoints: [], feedback: '' },
  ] }],
});
const even = parseMarkingResponse(noMax, [item()]);
ok(even.every((g) => g.maxMarks === 2.5), 'a marker that apportions nothing falls back to an even split');

// 6. The client no longer pre-allocates marks per part.
const grading = readFileSync('src/utils/essayGrading.ts', 'utf8');
ok(!grading.includes('leafBaseMax'), 'the client sends no per-part mark split');
ok(grading.includes('essayMarks: maxMarks'), "the request carries each essay's own total");
ok(grading.includes('Number(grade?.maxMarks)'), 'the client reads the marker\u0027s apportionment back');

// 7. The rewrite doors exist next to the seeding door.
const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
ok(proxy.includes('app.post("/api/internal/fs/qb-essay-list"'), 'the essay listing door is registered');
ok(proxy.includes('app.post("/api/internal/fs/qb-essay-rewrite"'), 'the essay rewrite door is registered');
ok(proxy.includes('validateEssayBlock'), 'rewrite blocks are validated before any write');
ok(proxy.includes('markingGuide,'), 'the rewrite writes both the student text and the marking guide');

// 8. Every generator prompt now writes stemless essays with varied sub-points.
const promptBuilder = readFileSync('src/utils/aiPromptBuilder.ts', 'utf8');
ok(promptBuilder.includes('Never write an opening statement, instruction line or numbered heading before the first part'), 'the generation prompt bans the instruction stem');
ok(promptBuilder.includes('VARY the placement across your questions'), 'the generation prompt randomises sub-point placement');
ok(!promptBuilder.includes('Number each main question sequentially'), 'the old numbered-stem rule is gone');
ok(!promptBuilder.includes('Number each essay sequentially.'), 'the Both-mode numbered-stem rule is gone');
const routes = readFileSync('src/server/questionBankRoutes.ts', 'utf8');
ok(routes.includes('Never write an opening statement or instruction line before the first part'), 'the library seeding prompt bans the instruction stem');
ok(routes.includes('vary the placement across your questions'), 'the library seeding prompt randomises sub-point placement');
ok(!routes.includes('Number each main question 1., 2., 3.'), 'the old library numbered-stem rule is gone');

console.log(`batch297: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((m) => 'FAIL ' + m).join('\n')); process.exit(1); }
