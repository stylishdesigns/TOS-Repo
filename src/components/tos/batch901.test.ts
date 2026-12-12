// Batch 901 (reserved band, essay session): two fixes from the owner's Friday
// evening test pass. (1) Bank acquisition mode loses the All / Objective /
// Essay pills and the combined count line - the assessment mode toggle above
// (MCQ / Essay / Both) is the only kind control, so an MCQ assessment never
// draws essays and an essay assessment never draws objective questions.
// (2) parseEssayBlock dropped the LAST sub-part of every part: the
// part-start branch pushed the finished part without flushing the pending
// sub, so a part holding (i) and (ii) showed only (i) once fetched into an
// assessment, even though the TOS question bank shows both.

import { readFileSync, existsSync } from 'fs';
import { parseEssayBlock, buildEssayQuestionFromBlock } from '../../utils/essay';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

// 1. The last sub-part of a part survives the next part's start.
const twoSubs = parseEssayBlock([
  'a. State:',
  'i. One limitation on the rule of law during emergencies.',
  'ii. One institution that upholds the rule of law.',
  'b. Define the rule of law.',
  'c. State the three principles of the rule of law associated with A. V. Dicey.',
]);
ok(twoSubs.parts.length === 3, 'the three letters still parse as three parts');
ok(twoSubs.parts[0].subParts.length === 2, `part (a) keeps both sub-points (got ${twoSubs.parts[0].subParts.length})`);
ok(twoSubs.parts[0].subParts[1].label === 'ii' && twoSubs.parts[0].subParts[1].text.startsWith('One institution'), 'the second sub-point carries its own text');
ok(twoSubs.parts[1].text === 'Define the rule of law.', 'the part after the subs still parses clean');
ok(twoSubs.parts[2].subParts.length === 0, 'the final part still holds no stray subs');

// 2. The last sub's model answer survives too.
const guide = parseEssayBlock([
  'a. State:',
  'i. One limitation on the rule of law during emergencies.',
  'Answer: During a state of emergency some rights may be suspended by law, limiting the full application of the rule of law.',
  'ii. One institution that upholds the rule of law.',
  'Answer: The courts uphold the rule of law by hearing cases and granting redress to wronged citizens.',
  'b. Define the rule of law.',
  'Answer: The rule of law is the principle that every person is subject to the law and equal before it.',
]);
ok(guide.parts[0].subParts.length === 2, 'answers between sub-points do not eat the last sub');
ok(guide.parts[0].subParts[0].answer.startsWith('During a state of emergency'), 'the first sub keeps its model answer');
ok(guide.parts[0].subParts[1].answer.startsWith('The courts uphold'), 'the last sub keeps its model answer');
ok(guide.parts[1].answer.startsWith('The rule of law is'), 'the part answer still lands on the part');

// 3. The composer question built from the block carries every sub.
const q = buildEssayQuestionFromBlock([
  'a. State:',
  'i. One limitation on the rule of law during emergencies.',
  'ii. One institution that upholds the rule of law.',
  'b. Define the rule of law.',
].join('\n'));
ok(q.type === 'Essay' && (q.parts || []).length === 2, 'the fetched essay question holds both letters');
ok((q.parts && q.parts[0].subParts || []).length === 2, 'the fetched question shows part (a) with both sub-points');

// 4. Bank acquisition mode: no kind pills, the assessment mode decides.
const pickerSrc = readFileSync('src/components/common/BankQuestionPicker.tsx', 'utf8');
ok(!pickerSrc.includes("['all', 'All'], ['mcq', 'Objective'], ['essay', 'Essay']"), 'the All / Objective / Essay pills are gone');
ok(!pickerSrc.includes('kindFilter') && !pickerSrc.includes('ready to draw'), 'the separate kind filter and the combined count line are gone');
ok(pickerSrc.includes("kind: 'mcq' | 'essay' | 'both'"), 'the fetcher takes its kind from the assessment mode toggle');
ok(pickerSrc.includes('rows.filter(isEssayRow)') && pickerSrc.includes('!isEssayRow(q)'), 'MCQ mode draws objective rows, Essay mode draws essay rows');
for (const f of ['src/components/academics/CBTManager.tsx', 'src/components/tutor-portal/tabs/AssessmentTab.tsx']) {
  ok(readFileSync(f, 'utf8').includes("kind={setupData.mode === 'Essay' ? 'essay' : setupData.mode === 'MCQ' ? 'mcq' : 'both'}"), `${f.split('/').pop()} feeds the fetcher from the assessment mode`);
}

// 5. Reserved-band guard: 901 is the newest essay-session file, 900 still stands.
ok(!existsSync('src/components/tos/batch906.test.ts'), 'no batch 906 yet');
ok(existsSync('src/components/tos/batch900.test.ts'), 'batch 900 still in place');

console.log(`batch901: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('  FAIL ' + f);
if (fails.length > 0) process.exit(1);
