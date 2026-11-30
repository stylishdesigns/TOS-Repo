/**
 * Batch 81: one first-login path for everybody.
 *
 * The bug: a tutor or centre admin signing in with their temporary password
 * hit an older inline password step that ran client-side document lookups and
 * raced the app's automatic facility entry, so the login page could spin
 * forever (and reopening the app then tried to walk them straight in). The
 * owner never saw this because their account carries a first-login claim that
 * the app-level permanent-password screen reads.
 *
 * The fix, per the user's call: EVERYBODY finishes on the owner's
 * permanent-password screen. A tutor or centre admin who signs in with a
 * temporary password has the same claim stamped on their own account by the
 * server (only for unchanged staff records), the login form steps aside
 * immediately when a claim is present, and finishing the screen clears the
 * claim AND the staff record's temporary-password flags in one place.
 */
import { readFileSync } from 'fs';

if (!(import.meta as any).env) (import.meta as any).env = {};
Object.assign((import.meta as any).env, {
  FIREBASE_API_KEY: 'test', FIREBASE_APP_ID: 'test', FIREBASE_PROJECT_ID: 'test',
  FIREBASE_AUTH_DOMAIN: 'test', FIREBASE_STORAGE_BUCKET: 'test',
  FIREBASE_MESSAGING_SENDER_ID: 'test', FIREBASE_OAUTH_CLIENT_ID: 'test',
  FIRESTORE_DATABASE_ID: 'test',
});
// skipped for probe

const provisioning = readFileSync('src/server/provisioning.ts', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const portal = readFileSync('src/components/auth/AuthPortal.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');

const results: string[] = [];
const check = (name: string, cond: boolean) => {
  results.push(`${cond ? 'ok' : 'FAIL'} ${name}`);
  if (!cond) process.exitCode = 1;
};

// 1. The server stamps the caller's OWN account, and only for staff records
//    whose password is still the temporary one.
check('server: beginStaffFirstLogin exists and is exported', provisioning.includes('export async function beginStaffFirstLogin'));
check('server: stamp only when a staff record still holds the temporary password', provisioning.includes("hasChangedPassword !== true) staffPending = true"));
check('server: non-staff accounts are refused (no stamp without a staff record)', /if \(!staffPending\) return \{ ok: true, stamped: false \};/.test(provisioning));
check('server: an existing claim is never double-stamped', provisioning.includes('if (claims.mustChangePassword) return { ok: true, stamped: false };'));
check('server: stamp preserves the account\u2019s other claims', provisioning.includes('...claims,'));
check('server: the stamp sets a 7-day temporary-password expiry', provisioning.includes('+ 7 * DAY_MS'));
check('server: only the caller\u2019s own uid is stamped (route passes caller.uid)', routes.includes('await beginStaffFirstLogin(caller.uid)'));

// 2. The route is registered beside the owner's complete-first-login route.
check('server: /api/auth/begin-staff-first-login route registered', routes.includes("app.post('/api/auth/begin-staff-first-login'"));

// 3. Finishing the permanent-password screen clears the staff record too, so
//    the old inline flow never has to run again.
check('server: completeFirstLogin clears tutors and admins flags', provisioning.includes("for (const coll of ['tutors', 'admins'])"));
const staffClear = provisioning.slice(provisioning.indexOf('staff flag clear failed') - 900, provisioning.indexOf('staff flag clear failed'));
// Batch 86 extended this: the status flip is conditional, so an already-settled
// record still reading Invited also becomes Active, and Suspended is never touched.
check('server: staff record gets hasChangedPassword true + temporaryPassword null + Active', /hasChangedPassword: true,\s*\n\s*temporaryPassword: null,\s*\n\s*\.\.\.\(staffData\.status === 'Invited' \? \{ status: 'Active' \} : \{\}\)/.test(staffClear));
check('server: already-activated records are left untouched', staffClear.includes('hasChangedPassword !== true'));

// 4. The login form steps aside for a claim before any document lookup, so
//    the first-login screen can never hang on a slow connection.
check('client: a first-login claim returns before the document lookups', /if \(claimNeedsPassword\) \{\s*\n\s*setIsLoading\(false\);\s*\n\s*return;\s*\n\s*\}/.test(portal));
check('client: the stamp endpoint is called for staff without a claim', portal.includes("fetch('/api/auth/begin-staff-first-login'"));
check('client: claims are refreshed after stamping so the screen sees them at once', portal.includes('getIdToken(true)'));
// Batch 82 removed the old inline password-change form; a failed stamp still hands the page to the app-level screen.
check('client: a failed stamp still hands the page to the app-level screen', portal.includes('setStaffFirstLoginPending(true);'));

// 5. The app shows the owner's screen for the stamped staff hold, and
//    automatic facility entry waits for it (no more racing the dashboard).
check('app: FirstLoginPasswordChange is the one first-login screen for staff too', app.includes('staffFirstLoginPending || (currentUser && mustChangePassword === true)'));
check('app: automatic facility entry holds while the staff first-login is pending', app.includes('passwordChangePending || staffFirstLoginPending'));
check('app: the entry effect watches the new hold', app.includes('passwordChangePending, staffFirstLoginPending'));

// 6. The hold is real app context: declared, exposed, cleared on logout.
check('context: staffFirstLoginPending is declared and exposed', ctx.includes('staffFirstLoginPending: boolean;') && ctx.includes('setStaffFirstLoginPending,'));
check('context: the hold clears on sign-out', /setPasswordChangePending\(false\);\s*\n\s*setStaffFirstLoginPending\(false\);/.test(ctx));
check('client: the login form clears the hold on logout too', portal.includes('setStaffFirstLoginPending(false);'));

console.log(results.join('\n'));
const fails = results.filter(r => r.startsWith('FAIL')).length;
console.log(`\n${results.length - fails}/${results.length} checks passed`);
if (fails > 0) process.exit(1);
