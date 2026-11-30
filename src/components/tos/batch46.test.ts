/**
 * Batch 46: the access-code gate's "Back to landing page" works inside the
 * facility-app context. When the gate opens on a facility link (?centre= in
 * the address), the state-based back could not leave that context: the same
 * render branch re-drew the gate, so the button appeared dead and the visitor
 * stayed stuck on the facility's gate. It navigates for real. Batch 75
 * changed the destination: facility staff sign in from their own facility's
 * landing page now, so the gate's back returns there (the plain address
 * form, or /c/<centreId> when the name is too short), never the Tutorial OS
 * landing. Inside the installed app the control stays hidden (standalone
 * CSS), so the navigation never fires there.
 */
import { readFileSync } from 'fs';

const repo = process.cwd();
const read = (p: string) => readFileSync(`${repo}/${p}`, 'utf-8');

const failures: string[] = [];
const check = (name: string, cond: unknown) => {
  if (cond) console.log(`  ok ${name}`);
  else { console.error(`  FAIL ${name}`); failures.push(name); }
};

const app = read('src/App.tsx');
const install = read('src/components/public/AppInstallPage.tsx');
const landing = read('src/components/landing/PublicLandingPage.tsx');
const css = read('src/index.css');

// 1. The app-context gate (lockedCentre) navigates to the facility's own
// landing page on back (batch 75): the facility name stripped to a plain
// address, or /c/<centreId> when the name is too short for that rule.
const gateIdx = app.indexOf('lockedCentre=');
check('app-context gate found', gateIdx > 0);
const gateBlock = app.slice(gateIdx, gateIdx + 2200);
check('gate back routes to the facility plain address', gateBlock.includes("fac.centreName.toLowerCase().replace(/[^a-z0-9]+/g, '')"));
check('gate back falls back to /c/<centreId> for short names', gateBlock.includes('/c/${fac.centreId}`'));
const backCount = (app.match(/window\.location\.href = '\/#landing'/g) || []).length;
// One intentional hard navigation to /#landing remains: the staff door's
// back (batch 52h). Batch 75 moved the app-context gate's back to the
// facility's own landing page.
const staffIdx = app.indexOf('TosAdminLogin onBack=');
const staffBlock = app.slice(staffIdx, staffIdx + 600);
check('one /#landing navigation left in App.tsx (staff door)', backCount === 1);
check('staff door back navigates to /#landing', staffBlock.includes("window.location.href = '/#landing'"));
check('no stale state-only back on the app-context gate', !gateBlock.includes('setCentreGateRequested(false)'));

// 2. The app context belt still holds the loading screen (unchanged).
check('bound-facility belt still holds the loading screen', app.includes('isAppContext && appFacility && (!currentUser || facilityAppStaffSession) && (!appWelcomeCentre || appSplashHold)'));

// 3. The /app page's back link is unchanged and hidden in the installed app.
// Batch 78: the install page's back link follows facility context like the
// gate now does - the facility's own landing page when the page is in
// facility context, /#landing only as the plain fallback.
check('install page back targets the facility landing in facility context', install.includes("showCentre ? `/${showCentre.slug}` : '/#landing'"));
// Batch 78: the browser tab carries the facility's name on facility
// surfaces, never the Tutorial OS wordmark.
check('facility surfaces set the browser tab title to the facility name',
  app.includes('document.title = appFacility.centreName') &&
  install.includes('document.title = showCentre.name') &&
  landing.includes('document.title = data.centreName'));
check('gate back control marked data-gate-back', read('src/components/auth/CentreCodeGate.tsx').includes('data-gate-back'));
check('standalone CSS hides the gate back control', css.includes('@media (display-mode: standalone){ [data-gate-back]{display:none!important} }'));

if (failures.length) { console.error(`batch46: ${failures.length} failed`); process.exit(1); }
console.log('batch46 ok');
