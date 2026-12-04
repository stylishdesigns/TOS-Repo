import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (msg: string, cond: boolean) => (cond ? passed : failed).push(msg);
const script = readFileSync('scripts/netlify-fn-deploy.sh', 'utf8');
const invoker = readFileSync('scripts/fn-invoker.mjs', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

ok('deploy runs the invoker grant after the functions deploy', script.includes('node scripts/fn-invoker.mjs'));
ok('a grant failure stays non-fatal so the site build survives', script.includes('grant step failed (non-fatal') && script.endsWith('exit 0\n'));
ok('the grant runs inside the deploy credentials, never a new key', script.includes('GOOGLE_APPLICATION_CREDENTIALS=/tmp/sa.json') && !invoker.includes('private_key"'));
ok('the grant only touches the tosApi service in us-central1', invoker.includes("SERVICE = 'tosapi'") && invoker.includes("REGION = 'us-central1'") && invoker.includes("PROJECT = 'excellence-tutorial-b20f7'"));
ok('the grant adds allUsers as Cloud Run invoker', invoker.includes("ROLE = 'roles/run.invoker'") && invoker.includes("MEMBER = 'allUsers'"));
ok('the grant reads the existing policy before writing it (read-modify-write)', invoker.indexOf('getIamPolicy') < invoker.indexOf('setIamPolicy'));
ok('the grant skips itself when tosApi is already public', invoker.includes('already allows public invocations'));
ok('no gcloud sign-in is needed anywhere in the pipeline', !script.includes('gcloud') && !invoker.includes('gcloud'));
ok('the header records why the grant exists', script.includes('Batch 188'));

ok('the npm test chain ends at batch 189', pkg.includes('npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts"'));
ok('no test extends beyond batch 189', !pkg.includes('batch189.test.ts &&'));

const toml = readFileSync('netlify.toml', 'utf8');
ok('build command still builds the site first', toml.includes('command = "npm run build && bash scripts/netlify-fn-deploy.sh"'));

const envScript = readFileSync('scripts/fn-env.cjs', 'utf8');
ok('env writer still never copies the service account', !envScript.includes('FIREBASE_SERVICE_ACCOUNT'));

console.log(`batch188: ${passed.length} passed, ${failed.length} failed`);
failed.forEach((f) => console.log('FAIL: ' + f));
if (failed.length) process.exit(1);
