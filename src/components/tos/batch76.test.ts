/**
 * Batch 76: four fixes.
 *
 * 1. The facility's uploaded welcome image reaches the app's welcome screen.
 *    centre-by-slug returns welcomeImageUrl, the gate passes it through
 *    onProceed, and App.tsx builds the welcome centre with the real URL in
 *    every branch, so AppWelcomePage shows the upload instead of the
 *    hardcoded /welcome-default.jpg fallback.
 * 2. Password setup and reset errors speak the app's voice: friendlyAuthError
 *    maps Firebase's codes to plain sentences and its "Firebase:" wording
 *    never reaches the screen, in AuthPortal and PasswordChangeOverlay.
 * 3. The display theme follows the person, not the device: each signed-in
 *    account keeps its own choice under its own storage key, an account
 *    without a choice starts light unless it is a platform admin (admins
 *    open dark). The old single device-wide key let an admin's dark choice
 *    leak to every student and tutor on the same device.
 * 4. The appearance sheet closes itself the moment a look is picked, in the
 *    student and tutor portals; no Cancel tap needed.
 */
import { readFileSync } from 'fs';

const repo = process.cwd();
const read = (p: string) => readFileSync(`${repo}/${p}`, 'utf-8');

const failures: string[] = [];
const check = (name: string, cond: unknown) => {
  if (cond) console.log(`  ok ${name}`);
  else { console.error(`  FAIL ${name}`); failures.push(name); }
};

const routes = read('src/server/extendedRoutes.ts');
const gate = read('src/components/auth/CentreCodeGate.tsx');
const app = read('src/App.tsx');
const auth = read('src/components/auth/AuthPortal.tsx');
const overlay = read('src/components/auth/PasswordChangeOverlay.tsx');
const ctx = read('src/context/AppContext.tsx');
const studentMore = read('src/components/student-portal/tabs/MoreTab.tsx');
const tutorMore = read('src/components/tutor-portal/tabs/MoreTab.tsx');

// 1. Welcome image.
check('centre-by-slug returns welcomeImageUrl', routes.includes("welcomeImageUrl: typeof data.welcomeImageUrl === 'string' ? data.welcomeImageUrl : '',"));
check('gate onProceed accepts the welcome image', gate.includes('welcomeImageUrl?: string) => void;'));
check('gate passes centre.welcomeImageUrl through', gate.includes('centre.accentColor, centre.logoUrl, centre.welcomeImageUrl);'));
check('gate state carries welcomeImageUrl', gate.includes('welcomeImageUrl?: string } | null>(null)'));
check('appFacility carries welcomeImageUrl', /useState<\{ centreId: string; centreName: string; accent: string; logoUrl: string; welcomeImageUrl\?: string; accessCodeRequired\?: boolean \}/.test(app));
check('slug lookup stores the welcome image on the facility', app.includes("welcomeImageUrl: String(d.welcomeImageUrl || '')"));
check('bound effect copies the facility welcome image', app.includes('welcomeImageUrl: appFacility.welcomeImageUrl'));
check('no welcomeImageUrl: \'\' left in App.tsx', !app.includes("welcomeImageUrl: ''"));
check('welcome page still falls back to the default image', read('src/components/auth/AppWelcomePage.tsx').includes("welcomeImageUrl || '/welcome-default.jpg'"));

// 2. Branded password errors.
check('friendlyAuthError exists and is shared', auth.includes('export const friendlyAuthError = (err: any, fallback: string)'));
check('new-password errors use it, never raw Firebase text', read('src/components/auth/FirstLoginPasswordChange.tsx').includes("setError(friendlyAuthError(err, 'Could not set your password. Please try again.'))"));
// Batch 311: the portal card's Firebase reset link is gone; its OTP flow
// surfaces the route's app-voice messages directly, so this check now
// asserts the new send-code fallback speaks the app's voice.
check("reset-code errors speak the app's voice", auth.includes("err?.message || 'Could not send the code. Try again in a moment.'"));
check('no raw err.message left in the password flows', !auth.includes("err.message || 'Failed to update password.'") && !auth.includes("err.message || 'Could not send reset email.'"));
check('the forced-change overlay uses it too', overlay.includes('import { friendlyAuthError } from') && overlay.includes('setPasswordError(friendlyAuthError(err,'));

// 3. Theme follows the person.
check('per-user theme key replaces the device-wide one', ctx.includes("export const bgThemeStorageKey = (uid?: string) => `${STORAGE_KEY}_bgTheme_${uid || 'anon'}`;"));
check('no device-wide bgTheme key remains', !ctx.includes('BG_THEME_STORAGE_KEY') && !app.includes('BG_THEME_STORAGE_KEY'));
check('theme state starts plain light', ctx.includes("useState<'light' | 'dark'>('light')"));
check('setter writes the signed-in account key', ctx.includes('localStorage.setItem(bgThemeStorageKey(firebaseAuth.currentUser?.uid), theme)'));
check('role default lands per account (admin dark, rest light)', ctx.includes("saved === 'dark' ? 'dark' : saved === 'light' ? 'light' : isAdmin ? 'dark' : 'light'"));
check('App.tsx no longer seeds the theme itself', !app.includes('adminThemeDefaulted'));

// 4. The appearance sheet closes on pick.
check('student appearance sheet closes on pick', studentMore.includes('setActiveModal(null);') && /setBgTheme\(id === 'system'[\s\S]{0,200}setActiveModal\(null\)/.test(studentMore));
check('tutor appearance sheet closes on pick', /applyTheme[\s\S]{0,200}setThemeOpen\(false\);/.test(tutorMore));

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nbatch76: all checks passed');
