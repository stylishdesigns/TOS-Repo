import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (msg: string, cond: boolean) => (cond ? passed : failed).push(msg);
const script = readFileSync('scripts/netlify-fn-deploy.sh', 'utf8');
ok('deploy script exists and is bash', script.startsWith('#!/usr/bin/env bash'));
ok('script gate honours DEPLOY_FUNCTIONS', script.includes('[ "${DEPLOY_FUNCTIONS:-}" != "true" ]'));
ok('gate-off path exits 0', script.includes('gate off (DEPLOY_FUNCTIONS is not true), nothing to do'));
ok('missing key path exits 0 and never fails the build', script.includes('site build continues'));
ok('deploy failure is swallowed (site build survives)', script.includes('exit status: $?') && script.endsWith('exit 0\n'));
ok('deploy is time-capped at 480s', script.includes('timeout 480 npx'));
ok('deploy targets the TOS project and only functions', script.includes('--only functions --project excellence-tutorial-b20f7'));
ok('service account rides GOOGLE_APPLICATION_CREDENTIALS, never printed', script.includes('GOOGLE_APPLICATION_CREDENTIALS=/tmp/sa.json') && !script.includes('echo "$FIREBASE_SERVICE_ACCOUNT_KEY"'));
ok('cleanup removes the key file and functions/.env', script.includes('rm -f /tmp/sa.json functions/.env'));
ok('functions deps installed with dev tools (esbuild predeploy)', script.includes('--include=dev'));

const envScript = readFileSync('scripts/fn-env.cjs', 'utf8');
ok('env writer never copies the service account', !envScript.includes('FIREBASE_SERVICE_ACCOUNT'));
ok('env writer APP_URL falls back to production', envScript.includes("APP_URL=https://tutorialos.com"));
const envEx = readFileSync('functions/.env.example', 'utf8');
const names = (envEx.match(/^[A-Z][A-Z0-9_]+=/gm) || []).map((s) => s.slice(0, -1));
ok('env writer whitelist matches .env.example names', names.every((n) => envScript.includes("'" + n + "'")) && names.length === 25);

const toml = readFileSync('netlify.toml', 'utf8');
ok('build command still builds the site first', toml.includes('command = "npm run build && bash scripts/netlify-fn-deploy.sh"'));

console.log(`batch186: ${passed.length} passed, ${failed.length} failed`);
failed.forEach((f) => console.log('FAIL: ' + f));
if (failed.length) process.exit(1);
