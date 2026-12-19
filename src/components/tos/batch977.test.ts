// BATCH 977: the WAEC/NECO MCQ seed system. The owner approved the JAMB
// pattern for the WAEC/NECO pool (Sat 19 Dec 2026: 20 questions per topic,
// one per year 2007-2026, ten easy then ten hard), with the topics coming
// from the reviewed draft map. This batch adds the AI MCQ seed route (staff
// + fo door), the 33-subject topic map, and the console seeding buttons.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { assignMcqTags, parseMcqBlock, splitMcqBlocks, validateMcq, mcqTextKey } from '../../lib/qbMcq';
import { WAECNECO_SUBJECTS, WAECNECO_TOPIC_TOTAL, waecNecoTopicsFor } from '../../server/data/waecnecoTopicMap';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// ---- 1. the tags land the JAMB pattern ----
const t20 = assignMcqTags(20);
ok(t20.length === 20, 'a full set is 20 questions');
ok(t20.filter((t) => t.difficulty === 'easy').length === 10, 'ten easy');
ok(t20.filter((t) => t.difficulty === 'hard').length === 10, 'ten hard');
ok(t20.slice(0, 10).map((t) => t.year).join(',') === '2007,2008,2009,2010,2011,2012,2013,2014,2015,2016', 'the easy half covers 2007-2016 in order');
ok(t20.slice(10).map((t) => t.year).join(',') === '2017,2018,2019,2020,2021,2022,2023,2024,2025,2026', 'the hard half covers 2017-2026 in order');
const t19 = assignMcqTags(19);
ok(t19.slice(0, 10).every((t) => t.difficulty === 'easy') && t19.slice(10).every((t) => t.difficulty === 'hard'), 'a short set still fills from 2007, easier first');

// ---- 2. the parser and validator ----
const good = `1. Which organ pumps blood through the body?
A. The liver
B. The heart
C. The kidney
D. The lungs
Answer: B
Explanation: The heart pumps blood through the circulatory system.`;
const parsed = parseMcqBlock(good);
ok(validateMcq(parsed), 'a clean block validates');
ok(parsed?.text === 'Which organ pumps blood through the body?', 'the number is stripped from the stem');
ok(parsed?.correct === 'B', 'the letter is read');
ok(parsed?.options.length === 4 && parsed.options[0].key === 'A', 'four options, keys A-D');
const noAll = parseMcqBlock(good.replace('Answer: B', 'Answer: All of the above'));
ok(!validateMcq(noAll), 'a sentence answer is refused, not read as A');
const three = parseMcqBlock(good.replace('D. The lungs', ''));
ok(!validateMcq(three), 'three options are refused');
ok(mcqTextKey('  Which   organ?  ') === 'which organ?', 'the dedupe key normalises');
const raw = `${good}\n###\n2. Another question
A. one
B. two
C. three
D. four
Answer: C
Explanation: because.
###`;
ok(splitMcqBlocks(raw).length === 2, '### splits the sheet');
const rawNoMarkers = '1. Q one\nA. a\nB. b\nC. c\nD. d\nAnswer: A\nExplanation: x.\n2. Q two\nA. a\nB. b\nC. c\nD. d\nAnswer: B\nExplanation: y.';
ok(splitMcqBlocks(rawNoMarkers).length === 2, 'numbered lines split a marker-less sheet');

// ---- 3. the topic map ----
ok(WAECNECO_SUBJECTS.length === 33, '33 subjects');
ok(WAECNECO_TOPIC_TOTAL === 961, `961 topics after the doc's repeats are dropped (found ${WAECNECO_TOPIC_TOTAL})`);
ok(waecNecoTopicsFor('Government').length === 19, 'Government carries 19 topics');
ok(waecNecoTopicsFor('English Language').length === 8, 'English Language carries its 8 draft topics');
for (const sub of WAECNECO_SUBJECTS) {
  const ts = waecNecoTopicsFor(sub);
  ok(ts.every((t) => t && t.length <= 160), `${sub}: every topic is within the 160-character limit`);
  ok(new Set(ts.map((t) => t.toLowerCase())).size === ts.length, `${sub}: no duplicate topics`);
}

// ---- 4. the routes and doors ----
const routes = read('src/server/questionBankRoutes.ts');
ok(routes.includes("app.post('/api/tos/questionbank/mcq-seed'"), 'the staff mcq-seed route exists');
ok(routes.includes('export async function seedMcqsForTopic'), 'the seed function is exported for the doors');
ok(routes.includes("action: 'QB_AI_MCQ_SEED'"), 'the seeding writes its audit line');
ok(routes.includes('dryRun'), 'the seed supports a dry run preview');
const proxy = read('src/server/foDbProxy.ts');
ok(proxy.includes('"/api/internal/fs/qb-mcq-seed"'), 'the fo door exists');
ok(proxy.includes('seedMcqsForTopic'), 'the fo door runs the shared seed path');

// ---- 5. the console buttons ----
const card = read('src/components/tos/TosQuestionLibrary.tsx');
ok(card.includes('Seed MCQs with AI'), 'the bulk bar carries the MCQ seed button');
ok(card.includes("'/api/tos/questionbank/mcq-seed'"), 'the card calls the mcq-seed route');
ok(card.includes('Seed 20 MCQs with AI'), 'the topic modal carries the per-topic seed');
ok(card.includes("mode === 'mcq' ? '/api/tos/questionbank/mcq-seed'"), 'the bulk loop reads the mode');

// ---- chain ----
ok(existsSync(`src/components/tos/batch977.test.ts`), 'batch977.test.ts exists');
ok(!existsSync(`src/components/tos/batch979.test.ts`), 'no batch 979 yet');

console.log(`batch977: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
fails.forEach((m) => console.log(`  FAIL: ${m}`));
if (fails.length) process.exit(1);
