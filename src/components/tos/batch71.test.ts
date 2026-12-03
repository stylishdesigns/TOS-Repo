/**
 * Batch 71: three pieces.
 * (1) The Type-of-facility dropdown reads: tutorial centre, A-level centre,
 *     school, then the rest alphabetically.
 * (2) The TOS console's copy-landing-link button answers with "Copied!".
 * (3) A facility's own website opens on the facility's splash, never the
 *     Tutorial OS wordmark: the boot splash treats the landing address as a
 *     facility door (neutral until the lookup lands), then the page paints
 *     the facility's splash, writing nothing into the app's device memory.
 */
import { readFileSync } from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const srv = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const flow = readFileSync('src/components/public/landing/SignupFlow.tsx', 'utf8');
const centres = readFileSync('src/components/tos/TosCentres.tsx', 'utf8');
const splash = readFileSync('src/components/student-portal/LaunchSplash.tsx', 'utf8');
const plp = readFileSync('src/components/landing/PublicLandingPage.tsx', 'utf8');
const boot = readFileSync('index.html', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

// (1) order
check('the dropdown read ranks tutorial centre, A-level centre, then schools first',
  srv.includes("const preferredTypeOrder = ['tutorial centre', 'a-level centre', 'school'];") &&
  srv.includes('typeRank(a.name) - typeRank(b.name)'));
{
  const list = flow.slice(flow.indexOf('const FACILITY_TYPES = ['), flow.indexOf('];', flow.indexOf('const FACILITY_TYPES = [')));
  const at = (n: string) => list.indexOf(`'${n}'`);
  check('the signup fallback list follows the same order',
    at('Tutorial centre') > -1 && at('Tutorial centre') < at('A-level centre') && at('A-level centre') < at('School') && at('School') < at('Adult education centre'));
}

// (2) copy feedback
check('the copy button answers with Copied!',
  centres.includes('const [copiedLink, setCopiedLink] = useState(false);') &&
  centres.includes('Copied!</span>') && centres.includes('setCopiedLink(true);'));

// (3) facility splash on the facility's own website
check('the launch splash has a neutral mode and a persist switch',
  splash.includes('neutral?: boolean') && splash.includes('persistOff?: boolean') &&
  splash.includes('if (tos || persistOff) return;') &&
  splash.includes('if (neutral || (plain && !branding.accent)) {'));
check('the facility website loads on a neutral splash, then the facility splash',
  plp.includes("import { LaunchSplash } from '../student-portal/LaunchSplash';") &&
  plp.includes('return <LaunchSplash neutral />;') &&
  plp.includes('persistOff') &&
  plp.includes('window.setTimeout(() => setSplashHold(false), 1100)'));
check('the boot splash treats a facility-landing address as a facility door',
  boot.includes('var pFacility') && boot.includes('var wantFacility = facilityRoute || pFacility') &&
  boot.includes('var hex = wantFacility && brandOk && !pFacility && !qFacility ? String(b.accent)')); // batch 78: ?centre= doors stay neutral until the lookup lands
check('the reserved addresses still load on the TOS splash',
  boot.includes("['app', 'start', 'api', 'tos', 'login', 'admin', 'support', 'preview', 'terms', 'privacy']"));
check('batch 71 registered in the test chain',
  (pkg.scripts.test || '').includes('batch71.test.ts'));

if (failed) { console.log(`batch 71: ${failed} check(s) failed`); process.exit(1); }
console.log('batch 71: all checks pass');
