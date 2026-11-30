// Batch 82: branded login errors, the full password policy on the
// permanent-password screen, and the login hand-off hold that stops the
// portal flashing before the permanent-password screen shows.
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failures += 1; };

const portal = read('src/components/auth/AuthPortal.tsx');
const firstLogin = read('src/components/auth/FirstLoginPasswordChange.tsx');
const app = read('src/App.tsx');
const ctx = read('src/context/AppContext.tsx');

// 1. Wrong email/password no longer paints a red background; it uses the
// app's branded type (the facility's own accent colour tints the box).
check('login error box is branded (red background gone)', !portal.includes('bg-rose-50 border border-rose-200'));
check('login error box tints with the brand colour', portal.includes("color-mix(in srgb, var(--brand, #EA580C) 10%, #ffffff)"));
check('login error icon uses the brand colour', portal.includes("style={{ color: 'var(--brand, #EA580C)' }}"));

// 2. The old permanent-password page is gone from the login form; the
// app-level screen is the only password screen.
check('old inline password-change flow removed', !portal.includes('passwordChangeStep') && !portal.includes('handleChangePassword') && !portal.includes('needsPasswordChange'));

// 3. The login click raises the hold; a failed sign-in releases it; a clean
// sign-in releases it before the portal paints.
check('hold raised at the login click', portal.includes('setLoginHandoffPending(true);'));
check('hold released on a failed sign-in', /setLoginHandoffPending\(false\);\s*\n\s*setError\(errorMessage\)/.test(portal));
check('hold released before the portal paints', /setLoginHandoffPending\(false\);\s*\n\s*onSuccess\(\);/.test(portal));
check('sign-out clears the hold', /setStaffFirstLoginPending\(false\);\s*\n\s*setLoginHandoffPending\(false\);/.test(portal));

// 4. The app holds on a branded screen until the first-login decision settles.
check('app holds instead of painting the portal', app.includes('if (loginHandoffPending && currentUser)'));
check('hold placed after the permanent-password guard', app.indexOf('staffFirstLoginPending || (currentUser && mustChangePassword === true)') < app.indexOf('if (loginHandoffPending && currentUser)'));
check('hold releases once the claims settle', app.includes('if (tosClaimsSettled) setLoginHandoffPending(false);'));
check('context carries the hold state', ctx.includes('loginHandoffPending: boolean;') && ctx.includes('setLoginHandoffPending'));

// 5. The full password policy is enforced on the permanent-password screen.
check('policy checks uppercase', firstLogin.includes('/[A-Z]/.test(password)'));
check('policy checks lowercase', firstLogin.includes('/[a-z]/.test(password)'));
check('policy checks a digit', firstLogin.includes('/\\d/.test(password)'));
check('policy checks a symbol', firstLogin.includes('/[^A-Za-z0-9]/.test(password)'));
check('policy blocks under 8 characters', firstLogin.includes('password.length >= 8'));
check('live checklist shows every rule', firstLogin.includes("label: '8+ characters'") && firstLogin.includes("label: 'Uppercase letter (A-Z)'") && firstLogin.includes("label: 'Symbol (!@#$%)'"));

if (failures > 0) { console.error(`batch 82: ${failures} check(s) failed`); process.exit(1); }
console.log('batch 82: all checks passed');
