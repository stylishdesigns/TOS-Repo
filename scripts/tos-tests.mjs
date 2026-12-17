// Batch 295: the test chain runs in parallel. The runner still discovers the
// TOS batch tests by name, so a new fix only drops its own test file in the
// folder and nothing else is ever renumbered again. The fixed tests keep
// their order and run first, then the batch files run CONCURRENCY at a time.
// Every file runs even after one fails, and each file gets a per-file time
// cap so a stuck test can never stall the whole chain again.
import { readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixed = ["tsx src/components/student-portal/tabs/chatNav.test.ts", "tsx src/components/student-portal/tabs/performance/utils/performance.test.ts", "tsx src/server/paymentLogic.test.ts", "tsx src/server/paymentService.test.ts", "tsx src/components/public/landing/landing.test.tsx", "tsx src/components/tos/proposal.test.ts"];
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
const all = [...fixed.map(clean), ...batchTests];

const CONCURRENCY = 8;
const FILE_TIMEOUT_MS = 180000;

const NEEDS_FIREBASE_ENV = ['src/server/paymentService.test.ts'];
const hasFirebaseEnv = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
function runOne(f) {
  if (!hasFirebaseEnv && NEEDS_FIREBASE_ENV.includes(f)) {
    return Promise.resolve({ f, code: 0, out: 'skipped: ' + f + ' runs only with FIREBASE_PROJECT_ID/FIRESTORE_DATABASE_ID in the host env (its release path touches the real Admin SDK). Set them to run it.\n' });
  }
  return new Promise((resolve) => {
    const child = spawn('npx', ['tsx', f], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let done = false;
    const finish = (code, note) => {
      if (done) return;
      done = true;
      resolve({ f, code, out: note ? out + note : out });
    };
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => finish(code ?? 1));
    child.on('error', () => finish(1, `could not start ${f}\n`));
    setTimeout(() => { try { child.kill('SIGKILL'); } catch {} finish(1, `*** ${f} exceeded ${FILE_TIMEOUT_MS / 1000}s and was stopped ***\n`); }, FILE_TIMEOUT_MS);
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
  console.error('\n*** ' + failed.length + ' test file(s) failed: ' + failed.map((r) => r.f).join(', ') + ' ***');
  process.exit(1);
}
console.log('\nall ' + all.length + ' test files passed');
