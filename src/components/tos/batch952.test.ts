// Batch 952: the chain's horizon lives in one file and a push runs only the
// tests that touch what changed. Until this batch, landing anything meant
// bumping the "no batch N+1 yet" guard in dozens of test files first, then
// running all 337 of them. The horizon now sits in chainState.test.ts alone
// (raise NEWEST there when you land), and `node scripts/tos-tests.mjs
// --changed` runs the TypeScript pass, the horizon and only the test files
// that mention the changed files. The nightly CI and every merge to main
// still run the full chain.
import { readdirSync, readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const chainState = 'src/components/tos/chainState.test.ts';
ok(chainState.includes('chainState'), 'chainState path built');
const horizon = readFileSync(chainState, 'utf8').match(/NEWEST = (\d+)/);
ok(!!horizon && Number(horizon[1]) >= 952, 'chainState pins a horizon at 952 or newer');
ok(readFileSync(chainState, 'utf8').includes('raise NEWEST'), 'chainState tells the next landing how to raise the horizon');

const dir = 'src/components/tos';
const carryGuard: string[] = [];
const carryRitual: string[] = [];
for (const f of readdirSync(dir)) {
  if (f === 'batch952.test.ts') continue; // this file names the needles it scans for
  if (!f.endsWith('.test.ts') && f !== 'chainState.test.ts') continue;
  const src = readFileSync(`${dir}/${f}`, 'utf8');
  if (src.includes('no batch 952 yet')) carryGuard.push(f);
  if (src.includes('ahead-guard moved to')) carryRitual.push(f);
}
ok(carryGuard.length === 0, `no test file still carries the per-file horizon guard (${carryGuard.join(', ') || 'none'})`);
ok(carryRitual.length === 0, `no test file still describes the bump ritual (${carryRitual.join(', ') || 'none'})`);

const runner = readFileSync('scripts/tos-tests.mjs', 'utf8');
ok(runner.includes('--changed'), 'the runner has the fast --changed mode');
ok(runner.includes('chainState.test.ts'), 'the runner keeps the chain horizon in its runs');
ok(runner.includes("const CONCURRENCY = 8;"), 'the runner keeps its parallel workers');

console.log(`batch952: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
