// Batch 1048: the WAEC/NECO mock day card spells each subject's paper out.
// WAEC and NECO are essay programmes, so a merged "25 questions" told the
// student nothing about what they are actually walking into. The status
// response now carries the paper's own MCQ and essay split beside the merged
// total (selectedQuestionSplit reads the frozen mock's per-subject count and
// essay fields), and the day card renders "20 MCQ · 5 essays" when the paper
// has both, "20 MCQ" when a subject ran MCQ-only, and falls back to the
// merged "N questions" for anything that predates the split.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1048;'), 'the chain horizon records batch 1048');
let stale = 0;
for (let n = 1049; n <= 1053; n++) { if (existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, `no batch beyond 1049 exists (found ${stale})`);
ok(read('src/components/tos/batch1047.test.ts').includes('const NEWEST = 1048;'), 'batch 1047 rides the new horizon');

const server = read('src/server/studentMockRoutes.ts');
// 1. The split reads the frozen mock's own per-subject fields.
ok(server.includes('export function selectedQuestionSplit(mock: any, selected: string[])'), 'the MCQ/essay split helper is exported');
ok(server.includes('mcq += Number(s?.count || 0);'), 'the MCQ side reads each subject\'s count field');
ok(server.includes('essay += Number(s?.essay || 0);'), 'the essay side reads each subject\'s essay field');
ok(server.includes("const split = selectedQuestionSplit(todayMock, [name]);"), 'the status response computes the split per subject');
ok(server.includes('mcq: split.mcq,'), 'the split\'s MCQ count rides the selectable subjects');
ok(server.includes('essay: split.essay,'), 'the split\'s essay count rides the selectable subjects');
// 2. The merged total stays untouched for anything that consumes it.
ok(server.includes('questions: selectedQuestionCount(todayMock, [name]),'), 'the merged total still rides beside the split');

const client = read('src/components/student-portal/tabs/StudentMockTab.tsx');
// 3. The day card spells the split out.
ok(client.includes('mcq?: number; essay?: number'), 'the client types the split fields');
ok(client.includes("typeof s.mcq === 'number'"), 'the card splits only when the paper carried MCQ fields');
ok(client.includes("s.essay ? `${s.mcq} MCQ · ${s.essay} essay${s.essay === 1 ? '' : 's'}` : `${s.mcq} MCQ`"), 'a subject with essays reads "20 MCQ · 5 essays"');
ok(client.includes(': `${s.questions} questions`'), 'a row without the split falls back to the merged count');
ok(client.includes("Batch 1048: a subject's MCQ and essay counts are spelled"), 'the day card comment records the change');

console.log(`batch1048: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
for (const f of fails) console.log(`FAIL ${f}`);
if (fails.length) process.exit(1);
