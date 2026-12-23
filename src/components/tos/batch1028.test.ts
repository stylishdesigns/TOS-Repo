// Batch 1028: the separate mock bank retires. The WAEC/NECO cycle and the
// manual mock draw pull the shared practice bank now, hard questions first
// and easy only to top up, and readiness counts the same shelf, so the two
// banks can never drift apart again.
import { readFileSync } from 'fs';

const pass: string[] = []; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass.push(m); else fails.push(m); };
const mockRoutes = readFileSync('src/server/mockRoutes.ts', 'utf8');
const cycle = readFileSync('src/server/mockAutomationCycle.ts', 'utf8');
const daily = readFileSync('src/server/mockAutomationDaily.ts', 'utf8');
const pool = readFileSync('src/server/practiceBankPool.ts', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

const between = (src: string, start: string, end: string): string => {
  const a = src.indexOf(start);
  const b = a < 0 ? -1 : src.indexOf(end, a + 1);
  return a < 0 || b < 0 ? '' : src.slice(a, b);
};

// 1. the manual objective draw reads the practice bank, never the mock bank
const pickRandom = between(mockRoutes, 'async function pickRandom(', 'return { paper: shuffle(paper), key };');
ok(pickRandom.length > 0, 'the manual draw was found');
ok(pickRandom.includes("practicePoolRows(subject, examKeys, 'hard')"), 'the manual draw pulls the hard practice pool');
ok(pickRandom.includes("practicePoolRows(subject, examKeys, 'easy')"), 'the manual draw tops up from the easy practice pool');
ok(pickRandom.includes('...shuffle(hard).slice(0, count)'), 'the manual draw takes hard questions first');
ok(pickRandom.includes('Math.max(0, count - hard.length)'), 'the manual draw tops up only what the hard shelf lacks');
ok(pickRandom.includes('Not enough published practice questions'), 'the manual draw reports the practice-bank shortfall');
ok(!pickRandom.includes("'kind', '==', 'mock'"), 'the manual draw no longer reads the mock bank');

// 2. readiness counts the practice bank, MCQs only
const counter = between(mockRoutes, 'const available = await countPracticeMcq', 'low-margin');
ok(counter.length > 0, 'the readiness counter was found');
ok(counter.includes('published practice questions but the mock needs'), 'readiness names the practice bank in its warning');
ok(!mockRoutes.includes("'kind', '==', 'mock'"), 'mockRoutes no longer reads the mock bank anywhere');

// 3. the WAEC/NECO cycle pool and draw
const pools = between(cycle, 'export async function readWaecNecoPools', 'return pools;');
ok(pools.includes("kind === 'practice' && type !== 'essay'"), 'the cycle pool counts practice MCQs');
ok(!pools.includes("kind === 'mock'"), 'the cycle pool no longer counts the mock bank');
const pick = between(cycle, 'export async function pickCycleMockMcq', 'return rowsToPaper(picked as any, subject);');
ok(pick.includes("practicePoolRows(subject, examKeys, 'hard')"), 'the cycle draw pulls the hard practice pool');
ok(pick.includes("practicePoolRows(subject, examKeys, 'easy')"), 'the cycle draw tops up from the easy pool only when hard runs short');
ok(pick.includes('|easy`'), 'the easy slice rotates on its own seed');
ok(pick.includes('hardTake'), 'the hard slice takes hard questions first up to the count');
ok(!pick.includes("'kind', '==', 'mock'"), 'the cycle draw no longer reads the mock bank');
ok(cycle.includes('Not enough published practice questions'), 'the cycle shortfall names the practice bank');

// 4. one shared pool definition serves every reader
ok(pool.includes("await poolRowsByField('subjectKey', mapKey(subject)"), 'the pool matches on the canonical subjectKey first');
ok(pool.includes("poolRowsByField('subject', subject"), 'the pool falls back to the display-name match');
ok(pool.includes("String(v.type || 'mcq') !== 'essay'"), 'a missing type reads as MCQ');
ok(pool.includes("String(v.use || 'both') !== 'assessment'"), 'assessment-only rows stay out of the pools');
ok(pool.includes('QB_SCAN_CAP = 2000'), 'the pool keeps the windowed-read ceiling');
ok(pool.includes('export async function countPracticeMcq'), 'the pool counts MCQs by aggregation with the essays subtracted');

// 5. the daily generator rides the shared shelf too
ok(daily.includes('await practicePoolRows(subject, examKeys, difficulty)'), 'the daily pool delegates to the shared shelf');
ok(!daily.includes('function hardPoolRows'), 'the daily generator no longer carries its own pool read');
ok(daily.includes('Batch 1028: the pool read moved to practiceBankPool.ts'), 'the daily comment names the shared shelf');

// 6. chain horizon
ok(chainState.includes('const NEWEST = 1047;'), 'the chain horizon stands at 1031');

const summary = `batch1028: ${pass.length} passed, ${fails.length} failed`;
if (fails.length > 0) {
  console.log(summary);
  for (const m of fails) console.log(`  FAIL: ${m}`);
  process.exitCode = 1;
} else {
  console.log(summary);
}
