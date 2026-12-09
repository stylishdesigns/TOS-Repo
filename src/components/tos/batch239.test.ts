// Batch 239: the test chain reform. The runner in scripts/tos-tests.mjs
// discovers every batch test by name, so a new fix only drops its own test
// file in the folder: no old guard file or chain line is ever renumbered
// again. The old per-file chain pins are gone for good, and this file is
// the one guard that keeps the new system honest.
import { readFileSync, readdirSync } from 'fs';

const ok = (c: boolean, m: string) => { if (!c) { console.error('FAIL ' + m); process.exit(1); } };

const pkg = readFileSync('package.json', 'utf8');
ok(pkg.includes('"test": "node scripts/tos-tests.mjs"'), 'the npm test script runs the discovery runner');
ok(!/batch\d+\.test\.ts/.test(JSON.parse(pkg).scripts.test), 'package.json no longer lists batch tests one by one');

const runner = readFileSync('scripts/tos-tests.mjs', 'utf8');
ok(runner.includes('readdirSync'), 'the runner discovers the batch tests by folder listing');
ok(runner.includes('sort((a, b) => Number'), 'the runner runs the batch tests in numeric order');
ok(runner.includes('process.exit(1)'), 'the runner stops the chain on the first failing file');
ok(runner.includes('neverChained'), 'the legacy tests left out of the chain are listed explicitly, never silently dropped');

const markers = [
  'npx tsx src/components/tos/batch',
  ".test.ts &&'",
  '.test.ts &&"',
  "includes('src/components/tos/batch",
  '/^batch',
  'newer.length',
];
const chainPinShapes = [
  /includes\((['"])batch\d+\.test\.ts/,
  /endsWith\((['"])batch\d+\.test\.ts/,
];
const guards = readdirSync('src/components/tos')
  .filter((f) => /^batch\d+\.test\.ts$/.test(f) && f !== 'batch239.test.ts');
const dirty = guards.filter((f) => {
  const t = readFileSync('src/components/tos/' + f, 'utf8');
  return markers.some((m) => t.includes(m)) || chainPinShapes.some((p) => p.test(t));
});
ok(dirty.length === 0, 'no guard file pins the chain anymore: ' + dirty.join(','));

console.log('batch239: ok');
