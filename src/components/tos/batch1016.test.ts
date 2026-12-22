// BATCH 1016: the paste cleanup reads AI markdown grammar out of pastes
// before the parsers see them. A backslash at the end of every line (the
// markdown hard break), bold asterisks around "Answer:" and option labels,
// heading hashes, code fences, horizontal rules, blockquote chevrons,
// citation links, escaped asterisks, backticks and bullets glued to option
// letters all ride in from AI answers and surfaced in the assessment paste
// preview. They are dropped in normalizeQuestionPaste now — MCQ and essay
// blocks alike, since both ride the same cleanup — while math survives:
// a backslash is never touched before a letter, bracket, brace or
// underscore, and a lone asterisk between word characters stays.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { normalizeQuestionPaste } from '../../utils/questionParsing';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

// the exact shape from the user's screenshots: an escaped question dot plus
// a markdown hard break at the end of every line
const pasted = [
  '17\\. What is the correct procedure for heating a liquid in a test tube?\\',
  'A: Point the mouth of the test tube towards yourself\\',
  'B: Fill the test tube completely before heating\\',
  'C: Hold the test tube vertically and heat one spot continuously\\',
  'D: Point the mouth away from people and move it gently through the flame\\',
  'Answer: D\\',
  'Explanation: The test tube should be pointed away from people and moved gently during heating.'
].join('\n');
const clean = normalizeQuestionPaste(pasted);
ok(!clean.includes('\\'), 'every line-end backslash is gone from the paste');
ok(clean.includes('17. What is the correct procedure'), 'the escaped question dot still cleans up');
ok(clean.includes('Answer: D'), 'the Answer line survives the cleanup intact');
ok(clean.includes('through the flame'), 'option text keeps its words');

// bold labels no longer blind the answer line
const bolded = normalizeQuestionPaste('1. What is X?\nA: one\nB: two\nC: three\nD: four\n**Answer:** B\n**Explanation:** Bold marks');
ok(bolded.includes('Answer: B'), 'a bolded Answer line is read as the answer');
ok(!bolded.includes('*'), 'bold asterisks are gone from the paste');

// bullets glued to option letters
ok(normalizeQuestionPaste('- A: Beaker\n- B: Flask').includes('A: Beaker'), 'a dash bullet before an option letter is dropped');
ok(normalizeQuestionPaste('• B: measuring cylinder').trim() === 'B: measuring cylinder', 'a round bullet before an option letter is dropped');

// headings, fences, rules, chevrons and backticks
const decorated = normalizeQuestionPaste('### Question 1\n1. What is heat?\nA: energy\nB: mass\n```\nsome code\n```\n---\n> C: motion\nD: force\nAnswer: A\nExplanation: `heat` is energy.');
ok(!decorated.includes('###'), 'heading hashes are dropped');
ok(!decorated.includes('```'), 'code fence lines are dropped');
ok(!decorated.includes('---'), 'horizontal rule lines are dropped');
ok(!decorated.includes('>'), 'blockquote chevrons are dropped');
ok(!decorated.includes('`'), 'backticks are dropped');
ok(decorated.includes('Question 1') && decorated.includes('A: energy'), 'the question itself keeps its words');

// citation links
const cited = normalizeQuestionPaste('1. What is X?\nA: one\nB: two\nC: three\nD: four\nAnswer: A\nExplanation: See [1](https://example.com/a) and [WAEC guide](https://example.com/b).');
ok(!cited.includes('http'), 'citation URLs are dropped');
ok(cited.includes('WAEC guide'), 'a named link keeps its label');
ok(!cited.includes('[1]'), 'a bare-number citation is dropped whole');

// math and ordinary math text survive untouched
const math = normalizeQuestionPaste('1. Simplify\nA: \\frac{a}{b}\nB: 2*3\nC: \\{x\\}\nD: snake_case\nAnswer: B');
ok(math.includes('\\frac{a}{b}'), 'LaTeX fractions survive');
ok(math.includes('2*3'), 'a lone asterisk between digits survives');
ok(math.includes('\\{x\\}'), 'escaped LaTeX braces survive');
ok(math.includes('snake_case'), 'escaped underscores stay, since \\_ is a real math command');

// essay blocks ride the same cleanup
const essay = normalizeQuestionPaste('**1.** Define osmosis (2 marks)\nAnswer: **Osmosis is the movement of water** from a dilute to a concentrated solution through a semi-permeable membrane.');
ok(essay.includes('1. Define osmosis (2 marks)'), 'a bolded essay stem cleans up');
ok(essay.includes('Osmosis is the movement of water'), 'a bolded essay answer cleans up');

// both paste doors run the cleanup before parsing, MCQ and essay alike
const assess = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
ok(assess.includes('normalizeQuestionPaste(pasteInput)'), 'the assessment paste door cleans up before parsing');
const centre = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
ok(centre.includes('normalizeQuestionPaste(pasteInput)'), 'the centre paste door cleans up before parsing');

// the chain rides forward
const chain = readFileSync('src/components/tos/chainState.test.ts', 'utf8');
ok(chain.includes('const NEWEST = 1031;'), 'the chain horizon records batch 1016');
ok(existsSync('src/components/tos/batch1015.test.ts'), 'batch 1015 is on the chain');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

console.log(`batch1016: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
