/**
 * Batch 114 checks: account switching can never hang. After an explicit
 * sign-out the page reloads so the next sign-in starts on a fresh auth
 * initialisation (firebase-js-sdk#10339 wedges the persistence layer on some
 * Android devices: the next sign-in promise never settles even though the
 * server signed the account in), and the sign-in chain itself carries a reset
 * timer so the button can never spin forever.
 * Run: npx tsx src/components/tos/batch114.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { signOutAndReset, scheduleAuthReset, AUTH_RESET_CAP_MS, SIGNIN_RESET_CAP_MS } from '../../lib/authReset';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

let passed = 0;
function check(name: string, cond: boolean) {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed += 1;
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// --- signOutAndReset: reload only after the sign-out finished ---
{
  const order: string[] = [];
  await signOutAndReset(
    async () => { await sleep(10); order.push('signout'); },
    () => { order.push('reload'); },
    500,
  );
  check('signOutAndReset: reload runs after the sign-out resolved, never before', order.join(',') === 'signout,reload');
}
// --- a wedged sign-out (never settles) still reloads at the cap ---
{
  let reloads = 0;
  await signOutAndReset(() => new Promise<void>(() => {}), () => { reloads += 1; }, 30);
  check('signOutAndReset: reload runs at the cap when sign-out never settles', reloads === 1);
}
// --- a rejected sign-out still reloads ---
{
  let reloads = 0;
  await signOutAndReset(async () => { throw new Error('revoked'); }, () => { reloads += 1; }, 500);
  check('signOutAndReset: reload runs when sign-out rejects', reloads === 1);
}
// --- scheduleAuthReset: fires at the cap; cancel prevents it ---
{
  let reloads = 0;
  scheduleAuthReset(() => { reloads += 1; }, 30)();
  await sleep(60);
  check('scheduleAuthReset: a cancelled timer never reloads', reloads === 0);
  const cancel = scheduleAuthReset(() => { reloads += 1; }, 30);
  await sleep(60);
  cancel();
  check('scheduleAuthReset: an armed timer reloads at the cap', reloads === 1);
}
check('the caps are the shipped defaults', AUTH_RESET_CAP_MS === 10000 && SIGNIN_RESET_CAP_MS === 20000);

// --- the portals route their sign-outs through the reset ---
const appContext = read('src/context/AppContext.tsx');
const firebaseContext = read('src/context/FirebaseContext.tsx');
const authPortal = read('src/components/auth/AuthPortal.tsx');
const firstLogin = read('src/components/auth/FirstLoginPasswordChange.tsx');
check('AppContext.logout ends in signOutAndReset', appContext.includes('await signOutAndReset(() => signOut(firebaseAuth)'));
check('AppContext no longer signs out bare', !appContext.includes('    await signOut(firebaseAuth);'));
check('FirebaseContext.logout ends in signOutAndReset', firebaseContext.includes('signOutAndReset(() => signOut(auth)'));
check('AuthPortal arms the sign-in reset timer', authPortal.includes('const cancelAuthReset = scheduleAuthReset('));
check('AuthPortal stands the timer down when the chain settles', authPortal.includes('cancelAuthReset();'));
check('FirstLoginPasswordChange ends in signOutAndReset', firstLogin.includes('signOutAndReset(() => auth.signOut()'));

console.log(`ok batch 114: ${passed} checks passed BATCH114_GREEN`);
