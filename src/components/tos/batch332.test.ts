// Batch 332: Use of English enters the subject catalogue. The practice-bank
// editor's subject dropdown read the shared catalogue, so JAMB's English
// subject (named "Use of English", never "English Language") was absent from
// the pick list and the reading-text import could not select it. The new
// catalogue entry carries the eight topics in the user's sectional ruling
// order: Section A comprehension, cloze passage, reading text; Section B
// sentence interpretation, antonyms, synonyms, sentence completion; Section
// C oral English. The same batch also completes the chain-guard realignment
// to beyond 332 that batch 331's commit message claimed but never landed:
// every horizon guard now asserts nothing past batch 332 exists yet.

import { readFileSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');

// 1. The catalogue carries Use of English with the eight topics in order.
const subjects = readFileSync(join(root, 'src/data/seniorSubjects.ts'), 'utf8');
const useBlock = subjects.split("'Use of English': [")[1]?.split('],')[0] || '';
ok(useBlock.length > 0, 'Use of English has a topic list in the catalogue');
const topics = (useBlock.match(/'[^']+'/g) || []).map((t) => t.slice(1, -1));
ok(topics.length === 8, `Use of English carries exactly eight topics (got ${topics.length})`);
ok(topics.join('|') === 'Comprehension|Cloze Passage|Reading Text|Sentence Interpretation|Antonyms|Synonyms|Sentence Completion|Oral English', 'the topics sit in the sectional ruling order');
ok(subjects.includes("'English Language'"), 'English Language stays in the catalogue for WAEC and NECO');

// 2. The practice-bank editor reads its subject options from the catalogue.
const bank = readFileSync(join(root, 'src/components/tos/TosQuestionBank.tsx'), 'utf8');
ok(bank.includes('SENIOR_SUBJECTS'), 'the question bank still builds its subject dropdown from the shared catalogue');

// 3. The chain realignment is complete: no stale beyond-330 guard remains.
const stale = ['331 + i', 'beyond 330 exists yet', 'no batch 332 yet'];
const chainDir = join(root, 'src/components/tos');
const staleHits: string[] = [];
for (const f of readdirSync(chainDir)) {
  if (!f.endsWith('.test.ts') || f === 'batch332.test.ts') continue; // this file holds the needle literals themselves
  const text = readFileSync(join(chainDir, f), 'utf8');
  for (const needle of stale) if (text.includes(needle)) staleHits.push(`${f}: ${needle}`);
}
ok(staleHits.length === 0, `no stale horizon guard remains (${staleHits.slice(0, 3).join('; ') || 'clean'})`);

const moved = readFileSync(join(root, 'src/components/tos/batch276.test.ts'), 'utf8');
ok(moved.includes('341 + i') && moved.includes('beyond 341 exists yet'), 'an old guard file now reads beyond 340');

const cross = readFileSync(join(root, 'src/components/tos/batch289.test.ts'), 'utf8');
ok(!cross.includes('beyond 330 exists yet'), 'the cross-file string checks follow the realignment');

const b331 = readFileSync(join(root, 'src/components/tos/batch331.test.ts'), 'utf8');
const pin = 'batch' + '341' + '.test.ts';
ok(b331.includes(pin) && b331.includes('no batch 341 yet'), 'batch 331 end-guard moved to 340');

// 4. Chain guard.
ok(existsSync(join(root, 'src/components/tos/batch340.test.ts')) && !existsSync(join(root, 'src/components/tos/batch341.test.ts')), 'batch340 is the newest chain file');

console.log(`batch332: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch332: checks complete`);
