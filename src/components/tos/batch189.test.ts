import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (msg: string, cond: boolean) => (cond ? passed : failed).push(msg);
const script = readFileSync('scripts/netlify-fn-deploy.sh', 'utf8');
const invoker = readFileSync('scripts/fn-invoker.mjs', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

ok('the grant still runs after the functions deploy and stays non-fatal', script.includes('node scripts/fn-invoker.mjs') && script.includes('grant step failed (non-fatal') && script.endsWith('exit 0\n'));
ok('batch 189 is recorded in the deploy script header', script.includes('Batch 189'));
ok('a non-JSON Google answer is logged with its HTTP status and body instead of crashing the parser', invoker.includes('non-JSON body') && invoker.includes('res.status'));
ok('the IAM read falls back to the regional v1 endpoint when v2 answers non-JSON', invoker.includes('serving.knative.dev') && invoker.includes('getIamPolicy'));
ok('the grant only touches the tosApi service in us-central1', invoker.includes("SERVICE = 'tosapi'") && invoker.includes("REGION = 'us-central1'") && invoker.includes("PROJECT = 'excellence-tutorial-b20f7'"));
ok('the grant adds allUsers as Cloud Run invoker', invoker.includes("ROLE = 'roles/run.invoker'") && invoker.includes("MEMBER = 'allUsers'"));
ok('the policy is still read before it is written', invoker.indexOf('getIamPolicy') < invoker.indexOf('setIamPolicy'));
ok('the grant skips itself when tosApi is already public', invoker.includes('already allows public invocations'));
ok('no service account key material is copied anywhere', !invoker.includes('private_key"'));
ok('no gcloud sign-in is needed anywhere in the pipeline', !script.includes('gcloud') && !invoker.includes('gcloud'));

ok('the npm test chain ends at batch 189', pkg.includes('npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts"'));
ok('no test extends beyond batch 189', !pkg.includes("batch189.test.ts &&'") && !pkg.includes('batch189.test.ts &&"'));

console.log(`batch189: ${passed.length} passed, ${failed.length} failed`);
failed.forEach((f) => console.log('FAIL: ' + f));
if (failed.length) process.exit(1);
