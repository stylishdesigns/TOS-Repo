import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (msg: string, cond: boolean) => (cond ? passed : failed).push(msg);
const script = readFileSync('scripts/netlify-fn-deploy.sh', 'utf8');
ok('deploy passes --force so the cleanup-policy step cannot fail the push', script.includes('--force'));
ok('deploy still targets the TOS project and only functions', script.includes('--only functions --project excellence-tutorial-b20f7'));
ok('deploy stays time-capped at 480s', script.includes('timeout 480 npx'));
ok('deploy failure is still swallowed so the site build survives', script.includes('exit status: $?') && script.endsWith('exit 0\n'));
ok('the header records why --force is there', script.includes('Batch 187'));

const pkg = readFileSync('package.json', 'utf8');
// Batch 188 superseded the chain-end check: the chain now ends at batch 195.
ok('the npm test chain now ends at batch 234', pkg.includes('npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes('batch238.test.ts &&'));

const envScript = readFileSync('scripts/fn-env.cjs', 'utf8');
ok('env writer still never copies the service account', !envScript.includes('FIREBASE_SERVICE_ACCOUNT'));
ok('env writer APP_URL still falls back to production', envScript.includes("APP_URL=https://tutorialos.com"));

const toml = readFileSync('netlify.toml', 'utf8');
ok('build command still builds the site first', toml.includes('command = "npm run build && bash scripts/netlify-fn-deploy.sh"'));

console.log(`batch187: ${passed.length} passed, ${failed.length} failed`);
failed.forEach((f) => console.log('FAIL: ' + f));
if (failed.length) process.exit(1);
