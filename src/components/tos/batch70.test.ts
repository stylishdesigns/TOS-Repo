/**
 * Batch 70: the website never reads what the installed app remembered.
 * The installed facility app and the TutorialOS website share one storage
 * bucket on Android (one address = one storage), so the app's remembered
 * branding and last screen were leaking into Chrome: the landing booted on
 * the facility's colours and the app's last surface. Now only the app's own
 * standalone window boots from the device memory; every browser tab follows
 * the door in the URL alone, so the landing always loads as Tutorial OS.
 * The app keeps its instant branded splash unchanged.
 */
import { readFileSync } from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const boot = readFileSync('index.html', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const splash = readFileSync('src/components/student-portal/LaunchSplash.tsx', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

check('the boot splash knows the installed-app window',
  boot.includes("(display-mode: standalone)") && boot.includes('navigator.standalone'));
check('the boot splash paints facility memory only inside the installed app',
  boot.includes("var wantFacility = facilityRoute || pFacility || qFacility || (!tosRoute && appLike && (hint === 'facility' || (hint === null && brandOk)));") &&
  boot.includes('!pFacility && !qFacility ? String(b.accent)'));
check('a facility door still paints its facility in any browser',
  boot.includes('var wantFacility = facilityRoute ||'));
check('the React splash refuses app memory in a browser tab',
  app.includes("const appLike = (!!window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)") &&
  app.includes('if (!appLike) return true;'));
check('the app-context splash is untouched',
  app.includes('if (isAppContext) return false;'));
check('the launch splash component keeps its memory path for the app',
  splash.includes("readPersisted() || { logo: '', name: '', accent: '' }"));
check('batch 70 registered in the test chain',
  (pkg.scripts.test || '').includes('batch70.test.ts'));

if (failed) { console.log(`batch 70: ${failed} check(s) failed`); process.exit(1); }
console.log('batch 70: all checks pass');
