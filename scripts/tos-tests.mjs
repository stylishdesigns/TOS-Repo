// Batch 239: the test runner discovers the TOS batch tests by name, so a
// new fix only drops its own test file in the folder and nothing else is
// ever renumbered again. The non-batch tests keep their fixed order.
import { readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';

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
let stopped = null;
for (const f of all) {
  try {
    execFileSync('npx', ['tsx', f], { cwd: root, stdio: 'inherit' });
  } catch {
    stopped = f;
    break;
  }
}
if (stopped) {
  console.error('\n*** test run stopped at ' + stopped + ' ***');
  process.exit(1);
}
console.log('\nall ' + all.length + ' test files passed');
