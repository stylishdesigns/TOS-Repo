// Batch 185: the Firebase Cloud Functions scaffold. The SAME Express server
// (server.ts) gains a functions/ wrapper for Firebase gen2: one onRequest
// function (tosApi) serving /api/* plus the five Netlify scheduled sweeps as
// onSchedule jobs with identical crons. Nothing is cut over: Netlify keeps
// serving /api and the client is untouched; this batch only adds the wrapper,
// the config, the env template and the server gate so the same code can boot
// on either host. Deploys later ride
//   npx firebase-tools deploy --config functions/firebase.json --only functions
import { readFileSync, existsSync } from 'fs';

let passed = 0; let failed = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { passed++; } else { failed++; console.log('FAIL', name); }
};

const idx = readFileSync('functions/src/index.ts', 'utf8');
ok('tosApi is an onRequest function', /export const tosApi = onRequest\(/.test(idx));
ok('api runs at 512MiB / 60s', idx.includes("memory: '512MiB'") && idx.includes('timeoutSeconds: 60'));
ok('cloud gate set before the server import', idx.includes("process.env.CLOUD_FUNCTIONS = 'true'") && idx.includes("process.env.NODE_ENV = 'production'"));
ok('dynamic server import keeps env order', idx.includes("await import('../../server')"));
ok('public firebase ids defaulted in code', idx.includes('excellence-tutorial-b20f7') && idx.includes('ai-studio-excellencetutori-8f17639e-56a5-4f6b-8031-016b3f70cf68'));
ok('no service account needed on Firebase', !idx.includes('process.env.FIREBASE_SERVICE_ACCOUNT_JSON'));

const crons: Array<[string, string]> = [
  ['feeReminderSweep', '0 6 * * *'],
  ['mockReleaseSweep', '0 5 * * *'],
  ['pushSenderSweep', '*/10 * * * *'],
  ['seatPolicySweep', '30 6 * * *'],
  ['staffPayRemindersSweep', '0 6 * * *'],
];
for (const [name, cron] of crons) {
  ok(`sweep ${name} on ${cron}`, idx.includes(`export const ${name} = onSchedule(`) && idx.includes(`schedule: '${cron}'`));
}
ok('sweeps run light at 256MiB', (idx.match(/memory: '256MiB'/g) || []).length === 5);
ok('url normalizer trims the prefix and keeps the query', idx.includes("'/api/public' + p + query"));

const fjson = JSON.parse(readFileSync('firebase.json', 'utf8'));
const f = fjson.functions[0];
ok('firestore block untouched beside the new functions block', JSON.stringify(fjson.firestore) === '{"indexes":"firestore.indexes.json"}');
ok('functions config points at the functions dir', f.source === 'functions' && f.codebase === 'tos');
ok('runtime nodejs22 with a build predeploy', f.runtime === 'nodejs22' && f.predeploy.includes('npm --prefix functions run build'));
ok('no separate functions/firebase.json duplicate', !existsSync('functions/firebase.json'));

const pkg = JSON.parse(readFileSync('functions/package.json', 'utf8'));
ok('bundle is cjs at dist/index.js', pkg.main === 'dist/index.js' && pkg.type === 'commonjs');
ok('node engine pinned at >=20', pkg.engines && pkg.engines.node === '>=20');
for (const dep of ['express', 'firebase-admin', 'firebase-functions', 'web-push', 'google-auth-library']) {
  ok(`dep ${dep} ships to the function`, !!(pkg.dependencies && pkg.dependencies[dep]));
}
ok('build keeps all packages external', (pkg.scripts.build || '').includes('--packages=external'));

const ts = JSON.parse(readFileSync('functions/tsconfig.json', 'utf8'));
ok('functions tsconfig scopes to src', JSON.stringify(ts.include) === '["src"]');

const server = readFileSync('server.ts', 'utf8');
ok('skip-listen gate accepts the cloud flag', (server.match(/NETLIFY === "true" \|\| process\.env\.CLOUD_FUNCTIONS === "true"/g) || []).length === 1);
ok('autostart gate skips on the cloud flag', (server.match(/NETLIFY !== "true" && process\.env\.CLOUD_FUNCTIONS !== "true"/g) || []).length === 1);

const rootTs = readFileSync('tsconfig.json', 'utf8');
ok('root tsc excludes the functions dir', /"exclude"\s*:\s*\[\s*"functions"\s*\]/.test(rootTs));

const envEx = readFileSync('functions/.env.example', 'utf8');
const envNames = ['APP_URL','CAPTCHA_SECRET','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET','CLOUDINARY_CLOUD_NAME','CLOUDINARY_UPLOAD_PRESET','EMAIL_FROM','EXCELLENT_API_KEY','FIREBASE_RTDB_REGION','FIREBASE_RTDB_URL','FO_DB_PROXY_KEY_SHA','INTERNAL_API_SECRET','MOCK_PAPER_SECRET','RESEND_API_KEY','SUPER_ADMIN_EMAILS','TOS_ADMIN_EMAILS','TOS_BOOTSTRAP_EMAILS','WEB_PUSH_CONTACT','WEB_PUSH_PRIVATE_KEY','ZEPTOMAIL_AGENT_ALIAS','ZEPTOMAIL_API','ZEPTOMAIL_BOUNCE','ZEPTOMAIL_FEE_REMINDER_TEMPLATE_KEY','ZEPTOMAIL_HOST','ZEPTOMAIL_TEST_TRIGGER'];
for (const n of envNames) ok(`.env.example lists ${n}`, envEx.includes(n + '='));
ok('.env.example omits host-only vars', !envEx.includes('NETLIFY=') && !envEx.includes('PORT='));
ok('.env.example notes ADC replaces the service account', envEx.includes('FIREBASE_SERVICE_ACCOUNT_JSON'));

const netlifyApi = readFileSync('netlify/functions/api.mts', 'utf8');
ok('netlify wrapper untouched and still the live path', netlifyApi.includes("import('../../server')") && netlifyApi.includes('serverless-http'));



console.log(`batch185: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
