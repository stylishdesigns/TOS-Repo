// Batch 406: the Tally storage card leaves the mock settings and the
// question-type wording says essay.
//
//  - Tally storage was internal plumbing the admin never needed: it only
//    splits the score tally across shard docs so concurrent submissions can
//    bump counts accurately. The field leaves the settings card and the save
//    body; the server keeps the shard count as a legacy value (what the
//    caller sends, else what is stored, else the default) so the tally keeps
//    working with no UI, and the fallback results clock stays on its card.
//  - The word "theory" becomes "essay" on the mock tab and the question bank
//    surfaces: the labels read Essay only and MCQ + essay, and the pipeline
//    notices speak essay. The stored question-type value stays 'theory' so
//    no data moves.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const fails: string[] = [];
const pass: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) pass.push(name); else fails.push(name); };
const read = (p: string) => readFileSync(join('src', p), 'utf8');

const tm = read('components/tos/TosMocks.tsx');
const routes = read('server/mockRoutes.ts');
const qb = read('components/tos/TosQuestionBank.tsx');
const ql = read('components/tos/TosQuestionLibrary.tsx');

ok('the Tally storage card is gone from the mock settings', !tm.includes('Tally storage'));
ok('the save body no longer sends tallyShards', !tm.includes('tallyShards: Number(s.tallyShards)'));
ok('the fallback results clock is gone from its card', !tm.includes("'Fallback results release at', 'releaseHourLagos', 'releaseMinuteLagos'"));
ok('the fallback card and its timezone note are gone', !tm.includes('Timezone stays Africa/Lagos'));
ok('the server keeps tally shards as a legacy value', routes.includes('Number(prev?.tallyShards ?? DEFAULT_SETTINGS.tallyShards)'));
ok('the server still caps a caller-sent shard count', routes.includes("intIn(body.tallyShards, 1, 8, 'Tally shards')"));

ok('the mock tab labels say essay', tm.includes("'Essay only'") && tm.includes("'MCQ + essay'"));
ok('the question bank labels say essay', qb.includes("'Essay only'") && qb.includes("'MCQ + essay'"));
ok('the library labels say essay', ql.includes("'Essay only'") && ql.includes("'MCQ + essay'"));
ok('no Theory only label remains on the three surfaces', !tm.includes("'Theory only'") && !qb.includes("'Theory only'") && !ql.includes("'Theory only'"));
ok('no MCQ + theory label remains on the three surfaces', !tm.includes("'MCQ + theory'") && !qb.includes("'MCQ + theory'") && !ql.includes("'MCQ + theory'"));
ok('the pipeline notices speak essay', tm.includes('The essay pipeline is still being built') && qb.includes('The essay pipeline is still being built'));
ok('the bank gate copy speaks essay', qb.includes('essay only, or both'));
ok('the question-types modal note speaks essay', qb.includes('once the essay pipeline ships'));
ok('the stored question-type value stays theory', tm.includes("examQType === 'theory'") && ql.includes("activeExamQType === 'theory'") && qb.includes("examQType(importDefaults.examType) === 'theory'"));

ok('batch408 is the newest chain file', existsSync('src/components/tos/batch408.test.ts'));

if (fails.length) {
  console.error(`batch406: ${pass.length} passed, ${fails.length} failed`);
  fails.forEach((f) => console.error(`FAIL ${f}`));
  process.exit(1);
}
console.log(`batch406: ${pass.length} passed - all checks pass`);
