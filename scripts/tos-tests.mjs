// Batch 295: the test chain runs in parallel. The runner still discovers the
// TOS batch tests by name, so a new fix only drops its own test file in the
// folder and nothing else is ever renumbered again. The fixed tests keep
// their order and run first, then the batch files run CONCURRENCY at a time.
// Every file runs even after one fails, and each file gets a per-file time
// cap so a stuck test can never stall the whole chain again.
// Batch 952: two speeds. The default run is the whole chain, exactly as
// before. `node scripts/tos-tests.mjs --changed` is the fast push check: it
// reads what changed against the last commit and the push base, then runs
// only the test files that mention those files, plus the chain horizon
// (src/components/tos/chainState.test.ts) and a TypeScript pass. The nightly
// CI and everything before a merge to main still run the full chain.
import { readdirSync, readFileSync } from 'fs';
import { join, dirname, basename } from 'path';
import { fileURLToPath } from 'url';
import { spawn, execSync } from 'child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixed = ["tsx src/components/tos/chainState.test.ts", "tsx src/components/student-portal/tabs/chatNav.test.ts", "tsx src/components/student-portal/tabs/performance/utils/performance.test.ts", "tsx src/server/paymentLogic.test.ts", "tsx src/server/paymentService.test.ts", "tsx src/components/public/landing/landing.test.tsx", "tsx src/components/tos/proposal.test.ts"];
// These eleven files were never part of the npm test chain (their checks were
// superseded by later redesigns), so they stay excluded here explicitly rather
// than being silently discovered and failing on stale expectations.
const neverChained = new Set([
  'batch48.test.ts', 'batch49.test.ts', 'batch50.test.ts', 'batch51.test.ts',
  'batch64.test.ts', 'batch125.test.ts', 'batch127.test.ts',
  'batch129.test.ts', 'batch130.test.ts', 'batch136.test.ts', 'batch153.test.ts',
]);
const dir = join(root, 'src/components/tos');
const batchTests = readdirSync(dir)
  .filter((f) => /^batch\d+\.test\.ts$/.test(f) && !neverChained.has(f))
  .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
  .map((f) => 'src/components/tos/' + f);
const clean = (f) => f.replace(/^npx tsx /, '').replace(/^tsx /, '');
const fastMode = process.argv.includes('--changed');

function changedFiles() {
  const out = new Set();
  const cmds = [
    'git diff --name-only HEAD',
    'git diff --name-only origin/netlify-preview-8 HEAD',
    'git ls-files --others --exclude-standard',
  ];
  for (const cmd of cmds) {
    try {
      for (const line of execSync(cmd, { cwd: root, encoding: 'utf8' }).split('\n')) {
        const t = line.trim();
        if (t && !/^dist\//.test(t)) out.add(t);
      }
    } catch {}
  }
  return [...out];
}

let all;
if (fastMode) {
  const changed = changedFiles();
  const tokens = changed.map((f) => basename(f).replace(/\.[^.]+$/, '')).filter((t) => t.length > 3);
  const mapped = batchTests.filter((f) => {
    if (changed.includes(f)) return true;
    let src = '';
    try { src = readFileSync(join(root, f), 'utf8'); } catch { return false; }
    return tokens.some((t) => src.includes(t));
  });
  all = ['!tsc', 'src/components/tos/chainState.test.ts', ...mapped];
  console.log(`fast check: ${changed.length} changed file(s), running the TypeScript pass, the chain horizon and ${mapped.length} matching test file(s)`);
} else {
  all = [...fixed.map(clean), ...batchTests];
}

const CONCURRENCY = 8;
const FILE_TIMEOUT_MS = 180000;

function runOne(entry) {
  const isTsc = entry === '!tsc';
  const cmdArgs = isTsc ? ['tsc', '--noEmit'] : ['tsx', entry];
  return new Promise((resolve) => {
    const child = spawn('npx', cmdArgs, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let done = false;
    const finish = (code, note) => {
      if (done) return;
      done = true;
      resolve({ f: isTsc ? 'TypeScript pass (tsc)' : entry, code, out: note ? out + note : out });
    };
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => finish(code ?? 1));
    child.on('error', () => finish(1, `could not start ${entry}\n`));
    setTimeout(() => { try { child.kill('SIGKILL'); } catch {} const cap = isTsc ? 420000 : FILE_TIMEOUT_MS; finish(1, `*** ${isTsc ? 'the TypeScript pass' : entry} exceeded ${cap / 1000}s and was stopped ***\n`); }, isTsc ? 420000 : FILE_TIMEOUT_MS);
  });
}

const results = new Array(all.length);
let next = 0;
async function worker() {
  while (next < all.length) {
    const i = next++;
    results[i] = await runOne(all[i]);
  }
}
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, all.length) }, worker));

for (const r of results) process.stdout.write(r.out);
const failed = results.filter((r) => r.code !== 0);
if (failed.length) {
  console.error('\n*** ' + failed.length + ' check(s) failed: ' + failed.map((r) => r.f).join(', ') + ' ***');
  process.exit(1);
}
console.log('\nall ' + all.length + ' check(s) passed' + (fastMode ? ' (fast)' : ''));
