// Batch 90: the login hand-off can never hang or lose the facility brand.
// (1) The splash that carries the login paints the facility's own brand, never
//     the Tutorial OS graduation cap, inside a facility app.
// (2) Facility entry after sign-in is bounded: a stalled network shows a
//     reason and Try again after 30 seconds instead of an endless spinner.
// (3) The saved-session resume is bounded too (20 seconds).
// (4) Login errors name what happened: too many attempts, offline.
// (5) The E2E invite preclean opens the staff drawer through the Details
//     button and proves the row is gone before inviting again.

import { readFileSync } from 'fs';
const root = process.cwd();

let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failures++; };

const app = readFileSync(`${root}/src/App.tsx`, 'utf8');
check('the login splash carries the facility brand in the app context', app.includes('const splashFacility = isAppContext') && app.includes('facility={splashFacility}'));
check('the splash brand comes from the app\'s own facility binding', app.includes('centreName: appFacility.centreName, accent: appFacility.accent, logoUrl: appFacility.logoUrl'));
check('the fallback spinner carries the facility brand too', app.includes('<LaunchSplash facility={authCentre || undefined} />'));
check('facility entry after sign-in is bounded at 30 seconds', app.includes('This is taking longer than usual. Check your connection, then try again.') && app.includes("}, 30000);"));
check('the timeout clears the busy state and offers the failed screen', /entryTimer = setTimeout/.test(app) && /clearTimeout\(entryTimer\)/.test(app));
check('the saved-session resume is bounded at 20 seconds', /resumeTimer = setTimeout/.test(app) && /clearTimeout\(resumeTimer\)/.test(app));

const auth = readFileSync(`${root}/src/components/auth/AuthPortal.tsx`, 'utf8');
check('too many attempts gets its own friendly message', auth.includes("err.code === 'auth/too-many-requests'") && auth.includes('Too many attempts. Please wait a minute and try again.'));
check('an offline attempt gets its own friendly message', auth.includes("err.code === 'auth/network-request-failed'") && auth.includes('You seem to be offline. Check your connection and try again.'));
check('the wrong-password message still stands', auth.includes('The email or password you entered is incorrect. Please try again.'));

const spec = readFileSync(`${root}/e2e/batch82-verify.spec.ts`, 'utf8');
check('the invite preclean opens the drawer through Details', spec.includes("leftover.getByRole('button', { name: 'Details' })"));
check('the preclean no longer clicks a bare table cell', !spec.includes("leftover.locator('td').first().click();"));
check('the preclean proves the row is gone before re-inviting', spec.includes("leftover.waitFor({ state: 'detached', timeout: 30000 })"));

const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
check('batch 90 test is registered in the npm test chain', pkg.scripts.test.includes('batch90.test.ts'));

if (failures) { console.log(`BATCH90 FAILED (${failures})`); process.exit(1); }
console.log('BATCH90 OK');
