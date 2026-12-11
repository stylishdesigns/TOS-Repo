// Batch 287: the bank draw reaches the essays. The assessment composer's Bank
// mode mapped every bank row through the MCQ mapping, so essays fetched from
// the bank arrived as hollow multiple-choice questions. The loader now passes
// the type stamp through, the picker gains All / Objective / Essay pills, and
// a draw maps each row through the path it belongs to: MCQ rows as before,
// essay rows rebuilt through the same block parser the paste flow uses.

import { readFileSync } from 'fs';
import {
  toQuizQuestions,
  toComposerQuestions,
  bankQuestionIsEssay,
  type BankSourceQuestion,
} from '../../utils/bankPick';
import { buildEssayQuestionFromBlock } from '../../utils/essay';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const mcqRow = (over: Partial<BankSourceQuestion> = {}): BankSourceQuestion => ({
  id: 'm1', topic: 'Market structure', text: 'What is a market?', examType: 'WAEC',
  options: [{ key: 'A', text: 'A place' }, { key: 'B', text: 'A price' }],
  correct: 'A', explanation: 'A market brings buyers and sellers together.',
  ...over,
});
const essayRow = (over: Partial<BankSourceQuestion> = {}): BankSourceQuestion => ({
  id: 'e1', topic: 'Market structure',
  text: ['Describe how a market works and what brings buyers and sellers together.',
         'a. Define a market in economic terms.',
         'Answer: A market is any arrangement that brings buyers and sellers together for exchange.',
         'b. State two features of a perfect market.',
         'Answer: Perfect knowledge among buyers and sellers, and uniform prices.'].join('\n'),
  options: [], correct: '', examType: 'WAEC', type: 'essay',
  ...over,
});

// 1. Type plumbing in the loader.
const loaderSrc = readFileSync('src/lib/bankLoader.ts', 'utf8');
ok(loaderSrc.includes("type?: string; // Batch 287"), 'the published bank shape carries the type stamp');
ok(loaderSrc.includes("=== 'essay' ? 'essay' : 'mcq'"), 'the loader maps each row through a clean type stamp');

// 2. bankPick typing.
const pickSrc = readFileSync('src/utils/bankPick.ts', 'utf8');
ok(pickSrc.includes("type?: 'mcq' | 'essay';"), 'a bank row carries its kind');
ok(bankQuestionIsEssay(essayRow()), 'an essay row is recognised');
ok(!bankQuestionIsEssay(mcqRow()), 'a row without the stamp stays an MCQ');
ok(bankQuestionIsEssay(mcqRow({ type: 'ESSAY' as any })), 'the stamp is matched case-insensitively');
ok(bankQuestionIsEssay(mcqRow({ type: 'essay' })), 'an explicit essay stamp wins over the row shape');

// 3. The mixed mapping.
const built: string[] = [];
const buildEssay = (block: string) => { built.push(block); return buildEssayQuestionFromBlock(block); };

const mcqs = toQuizQuestions([mcqRow()]);
ok(mcqs.length === 1 && mcqs[0].type === 'MCQ', 'MCQ rows map exactly as before');

const mixed = toComposerQuestions([mcqRow({ id: 'm1' }), essayRow({ id: 'e1' }), mcqRow({ id: 'm2', text: 'Second question' })], buildEssay);
ok(mixed.length === 3, 'a mixed draw keeps every row');
ok(mixed[0].type === 'MCQ' && mixed[2].type === 'MCQ', 'MCQ rows map to MCQ');
ok(mixed[1].type === 'Essay', 'essay rows map to Essay');
ok(mixed[1].parts.length === 2 && !!mixed[1].parts[0].answer, 'essay parts parse from the bank block');
ok(built.length === 1 && built[0].startsWith('Describe how a market works'), 'essays go through the same block parser the paste flow uses');

const essaysOnly = toComposerQuestions([essayRow({ id: 'e1' }), essayRow({ id: 'e2', text: 'Describe demand.\na. State the law of demand.\nAnswer: As price rises, quantity demanded falls, all else equal.' })], buildEssay);
ok(essaysOnly.length === 2 && essaysOnly.every((q) => q.type === 'Essay'), 'an essays-only draw still maps every row');

const bad = toComposerQuestions([mcqRow({ id: 'm3' }), essayRow({ id: 'e9', text: 'NOT A PARSEABLE BLOCK' })], () => { throw new Error('parse failed'); });
ok(bad.length === 1 && bad[0].type === 'MCQ', 'a block that cannot parse is skipped, not fatal');

// 4. The picker: batch 901 removed the kind pills; the assessment mode toggle drives the draw.
const pickerSrc = readFileSync('src/components/common/BankQuestionPicker.tsx', 'utf8');
ok(!pickerSrc.includes("['all', 'All'], ['mcq', 'Objective'], ['essay', 'Essay']"), 'the All / Objective / Essay pills are gone (batch 901)');
ok(!pickerSrc.includes('kindFilter') && !pickerSrc.includes('ready to draw'), 'the kind filter state and the combined count line are gone');
ok(pickerSrc.includes("kind: 'mcq' | 'essay' | 'both'") && pickerSrc.includes('[subjectName, topicFilter, kind]'), 'the fetcher takes its kind from the assessment mode and resets with it');
ok(pickerSrc.includes('rows.filter(isEssayRow)') && pickerSrc.includes('!isEssayRow(q)'), 'the pool filters to the mode kind');
ok(pickerSrc.includes('toComposerQuestions(picked, buildEssayQuestionFromBlock)'), 'a draw maps each row through its own path');
ok(pickerSrc.includes('onFetch(toComposerQuestions'), 'fetched questions carry essays intact');
ok(!pickerSrc.includes('toQuizQuestions(picked)'), 'the old MCQ-only mapping is gone');
ok(!pickerSrc.includes('poolEssays'), 'the per-kind count breakdown is gone');

// 5. The composers still own essay handling; the fetcher is the only seam touched.
for (const f of ['src/components/academics/CBTManager.tsx', 'src/components/tutor-portal/tabs/AssessmentTab.tsx']) {
  const src = readFileSync(f, 'utf8');
  ok(src.includes('buildEssayQuestionFromBlock'), `${f.split('/').pop()} already rebuilds essays on its own paths`);
}
ok(!readFileSync('src/components/academics/CBTManager.tsx', 'utf8').includes('toComposerQuestions'), 'the composer itself needs no new mapping');

console.log(`batch287: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('  FAIL ' + f);
if (fails.length > 0) process.exit(1);
