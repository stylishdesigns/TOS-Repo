// Batch 295: the test chain runs in parallel. The discovery runner now starts
// the batch files eight at a time instead of walking them one after another,
// every file runs even when one fails, and each file carries a per-file time
// cap so a stuck test can never stall the whole chain again. The watchdog
// rules from batch 239 keep holding: discovery stays a folder listing, the
// legacy exclusions stay explicit, and the numeric order is preserved.
import { readFileSync, existsSync } from 'fs';

const ok = (c: boolean, m: string) => { if (!c) { console.error('FAIL ' + m); process.exit(1); } };

const runner = readFileSync('scripts/tos-tests.mjs', 'utf8');
ok(runner.includes('spawn('), 'the runner starts the test files as child processes in parallel');
ok(runner.includes('CONCURRENCY = 8'), 'the runner runs eight files at a time');
ok(runner.includes('readdirSync'), 'the runner still discovers the batch tests by folder listing');
ok(runner.includes('sort((a, b) => Number'), 'the runner still runs the batch tests in numeric order');
ok(runner.includes('neverChained'), 'the legacy tests left out of the chain are still listed explicitly');
ok(runner.includes('FILE_TIMEOUT_MS'), 'every test file runs under a per-file time cap');
ok(runner.includes("all ' + all.length + ' test files passed'"), 'the green line still reports the whole chain');
ok(!runner.includes('execFileSync'), 'the runner no longer walks the files one at a time');
ok(runner.includes('failed.length'), 'failures are collected and reported together');
ok(runner.includes('process.exit(1)'), 'a failed chain still exits non-zero');
for (const f of ['chatNav.test.ts', 'performance.test.ts', 'paymentLogic.test.ts', 'paymentService.test.ts', 'landing.test.tsx', 'proposal.test.ts']) {
  ok(runner.includes(f), `the fixed test ${f} keeps its place in the chain`);
}
const pkg = readFileSync('package.json', 'utf8');
ok(pkg.includes('"test": "node scripts/tos-tests.mjs"'), 'npm test still runs the discovery runner');

// 4. Chain placement: batch 295 is the newest test in the chain.
ok(!Array.from({ length: 24 }, (_, i) => 305 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 304 exists yet');

console.log('batch295: ok');
