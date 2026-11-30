// Batch 84 checks (Mon 30 Nov 2026): a second facility's app installs as its
// own app on a phone that already has one facility app, and the "Chrome didn't
// offer the install pop-up this time" copy is gone for good.
//
// Background: the /app install page used to let the tab's remembered facility
// (tos:app-centre) pick which manifest Chrome is asked about, even when the
// link carried a different ?centre= facility. Chrome then saw the FIRST
// facility's app as already installed, never offered the install pop-up, and
// the second facility could never be installed on the same phone.
import { readFileSync } from 'fs';
const root = process.cwd();
const page = readFileSync(`${root}/src/components/public/AppInstallPage.tsx`, 'utf8');
const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));

let failures = 0;
const check = (name: string, ok: boolean) => {
  console.log(ok ? `PASS ${name}` : `FAIL ${name}`);
  if (!ok) failures++;
};

// 1. The link's own ?centre= facility wins for the manifest, before the tab's
// remembered facility is even considered.
check('URL facility is read first on the install page',
  page.indexOf('const urlCentreSlug') !== -1 &&
  page.indexOf('const urlCentreSlug') < page.indexOf("sessionStorage.getItem(CENTRE_KEY)"));
check('a remembered facility steps aside for a different link facility',
  /if \(urlCentreSlug && appCentre && urlCentreSlug !== appCentre\.slug\) appCentre = null;/.test(page));
check('the manifest follows the link facility, remembered one only as fallback',
  page.includes("const manifestCentre = urlCentreSlug || appCentre?.slug || '';"));
check('the module scope no longer hard-points the manifest at the remembered facility',
  !/if \(parsed && parsed\.slug\) \{\s*appCentre = parsed;\s*const link/.test(page));

// 2. The "Chrome didn't offer the install pop-up this time" copy never shows,
// on the install page or inside the how-to guide's own default text.
check('the Chrome pop-up message is gone from the install page',
  !page.includes("didn't offer the install pop-up") && !page.includes("didn&apos;t offer the install pop-up"));
const guide = readFileSync(`${root}/src/components/public/landing/InstallGuide.tsx`, 'utf8');
check('the Chrome pop-up message is gone from the how-to guide too',
  !guide.includes("didn't offer the install pop-up"));
check('the guide falls back to plain words instead',
  guide.includes('follow the steps above to install the app'));
check('a tap with no pop-up opens the how-to guide instead (batch 80 pattern)',
  /noPrompt && !cancelled && \(/.test(page) && page.includes('<InstallGuide'));

// 3. The installed state still reads in plain words for the right facility.
check('installed state names the facility plainly',
  page.includes("'s app is on your home screen") && page.includes('App installed'));

// 4. The fix ships in the test chain so it cannot regress silently.
check('batch84 test is registered in the npm test chain',
  typeof pkg.scripts.test === 'string' && pkg.scripts.test.includes('batch84.test.ts'));

if (failures > 0) { console.log(`BATCH84 FAILURES: ${failures}`); process.exit(1); }
console.log('BATCH84 OK');
