// BATCH 993: the last two sign-in-family failures were stale scripts, not app
// bugs. Batch 82's signOut waits for a button named "Sign Out" that no longer
// exists: the TopNav logout confirm modal now reads "Stay signed in" / "Log
// out". Batch 114 asserts the admin shell's #user-profile-menu-btn on the
// tutor portal, but the tutor portal is its own surface (TutorPortal) with a
// bottom nav and its own logout walk (More tab -> Log out row -> confirm
// modal); the admin-shell button never renders there. Both walks are updated
// to what the live app runs. The owner sign-in test keeps failing on stale
// owner credentials, which only the user can supply.

import { readFileSync } from 'fs';

const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) fails.push(msg); };
let checks = 0;
const check = (cond: unknown, msg: string) => { checks++; ok(cond, msg); };

const b82v = readFileSync('e2e/batch82-verify.spec.ts', 'utf8');
check(b82v.includes("name: 'Log out', exact: true"), 'batch82 signOut confirms through the Log out button');
check(!b82v.includes("name: 'Sign Out'"), 'batch82 no longer waits for the retired Sign Out button');
check(b82v.includes("name: 'Log Out'"), 'batch82 still opens the TopNav user menu');

const b114 = readFileSync('e2e/batch114-logout-reload.spec.ts', 'utf8');
check(!b114.includes('#user-profile-menu-btn'), 'batch114 no longer asserts the admin-shell profile button');
check(b114.includes("locator('nav').getByRole('button', { name: 'More' })"), 'batch114 marks the tutor portal by its bottom-nav More tab');
check(b114.includes("getByRole('button', { name: 'Log out' }).first()"), 'batch114 opens the More screen Log out row');
check(b114.includes("getByRole('button', { name: 'Log out' }).last()"), 'batch114 confirms through the tutor portal confirm modal');
check(b114.includes("(window as any).__b114"), 'batch114 still proves the reload through its document marker');
check(b114.includes('e2e/artifacts/b114-after-relogin.png'), 'batch114 still screenshots the second sign-in');

const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');
check(chainState.includes('const NEWEST = 993;'), 'chainState horizon moved to 993');
const b309 = readFileSync('src/components/tos/batch309.test.ts', 'utf8');
check(b309.includes("'batch993 is the newest chain file'"), 'the newest-chain guard pins batch 993');
check(b309.includes('beyond 993'), 'the future-batch guard rides the new horizon');
check(b309.includes('994 + i'), 'the horizon array rides batch 993');
const b989 = readFileSync('src/components/tos/batch989.test.ts', 'utf8');
check(b989.includes('beyond 993'), 'batch 989 rider checks the new horizon');
check(b989.includes("existsSync('src/components/tos/batch993.test.ts')"), 'batch 989 rider pins the newest chain file');
const b990 = readFileSync('src/components/tos/batch990.test.ts', 'utf8');
check(b990.includes('const NEWEST = 993;'), 'batch 990 rider checks the new horizon');
check(b990.includes('beyond 993'), 'batch 990 rides the new horizon');
const b992 = readFileSync('src/components/tos/batch992.test.ts', 'utf8');
check(b992.includes('beyond 993') || b992.includes('994 + i'), 'batch 992 rides the new horizon');
check(!readFileSync('src/components/tos/batch309.test.ts', 'utf8').includes('beyond 992'), 'no guard still rides the old horizon');

if (fails.length) { console.error(`batch993: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log(`batch993: ${checks} checks passed`);
