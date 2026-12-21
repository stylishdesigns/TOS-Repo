// BATCH 990: the sign-in E2E scripts walk what the live facility app runs.
// A facility door (?centre=<slug>) — the page a facility landing's Staff
// sign-in link opens — goes straight to the facility's own email + password
// sign-in form. The access-code gate lives on the TOS landing path only, so
// the gate walk (one code input, Find my facility, You are entering,
// Continue, Log In) is retired from the QA helper and every spec that used
// it. The first smoke test still walks the gate on the TOS landing path and
// is untouched. The nightly CI checks main out and runs main's specs, so the
// same five files are mirrored to main verbatim (CI-only commit, no source
// changes on main).

import { readFileSync } from 'fs';

const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) fails.push(msg); };
let checks = 0;
const check = (cond: unknown, msg: string) => { checks++; ok(cond, msg); };

const qaHelper = readFileSync('e2e/helpers/qa.ts', 'utf8');
check(qaHelper.includes("goes straight to the facility's own email"), 'qa helper comment names the new flow');
check(qaHelper.includes('qaPoseAsInstalledApp'), 'qa helper still poses as the installed app');
check(qaHelper.includes("getByRole('link', { name: 'Staff sign-in' })"), 'qa helper still enters through the Staff sign-in link');
check(qaHelper.includes("getByPlaceholder('e.g. name@yourfacility.com')"), 'qa helper still fills the facility email box');
check(qaHelper.includes("name: 'Sign In', exact: true"), 'qa helper still submits the sign-in form');
check(!qaHelper.includes("'Find my facility'"), 'qa helper no longer walks the gate lookup');
check(!qaHelper.includes("'You are entering'"), 'qa helper no longer waits for the gate binding');
check(!qaHelper.includes('toHaveCount(1'), 'qa helper no longer counts one form input');
check(!qaHelper.includes("name: 'Log In'"), 'qa helper no longer taps the welcome-screen Log In');

const b74 = readFileSync('e2e/batch74-verify.spec.ts', 'utf8');
check(b74.includes('Batch 990'), 'batch74 walk comment names the new flow');
check(!b74.includes('Find my facility'), 'batch74 no longer walks the gate lookup');
check(!b74.includes("'You are entering'"), 'batch74 no longer waits for the gate binding');
check(!b74.includes('GATE_CODE'), 'batch74 no longer carries the gate code');
check(b74.includes('Recent Facility Activities'), 'batch74 still lands on the admin dashboard');

const b82v = readFileSync('e2e/batch82-verify.spec.ts', 'utf8');
check(b82v.includes('openSignInForm'), 'batch82-verify uses the renamed opener');
check(!b82v.includes('gateAndLoginForm'), 'batch82-verify has no leftover old helper name');
check(!b82v.includes('Find my facility'), 'batch82-verify no longer walks the gate lookup');
check(!b82v.includes('GATE_CODE'), 'batch82-verify no longer carries the gate code');

const b82r = readFileSync('e2e/batch82-relogin.spec.ts', 'utf8');
check(b82r.includes('Batch 990'), 'batch82-relogin comment names the new flow');
check(!b82r.includes('Find my facility'), 'batch82-relogin no longer walks the gate lookup');
check(!b82r.includes("'You are entering'"), 'batch82-relogin no longer waits for the gate binding');
check(!b82r.includes('GATE_CODE'), 'batch82-relogin no longer carries the gate code');

const smoke = readFileSync('e2e/smoke.spec.ts', 'utf8');
check(smoke.includes('facility door shows the sign-in form bound to the facility'), 'smoke asserts the facility door form');
check(!smoke.includes('access-code gate bound to the facility'), 'the old facility-door gate assertion is gone');
check(smoke.includes("'Excellence Tutorial Centre'"), 'smoke binds the door to the facility name');
check(smoke.includes("getByLabel('Facility access code')"), 'the TOS-landing gate test survives untouched');

const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');
check(chainState.includes('const NEWEST = 1014;'), 'chainState horizon moved to 993');
const b309 = readFileSync('src/components/tos/batch309.test.ts', 'utf8');
check(b309.includes("'batch995 is the newest chain file'"), 'the newest-chain guard pins batch 994');
check(b309.includes('beyond 995'), 'the future-batch guard rides the new horizon');
check(b309.includes('996 + i'), 'the horizon array rides batch 994');
const b989 = readFileSync('src/components/tos/batch989.test.ts', 'utf8');
check(b989.includes('beyond 995'), 'batch 989 rider checks the new horizon');
check(b989.includes("existsSync('src/components/tos/batch995.test.ts')"), 'batch 989 rider pins the newest chain file');

if (fails.length) { console.error(`batch990: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log(`batch990: ${checks} checks passed`);
