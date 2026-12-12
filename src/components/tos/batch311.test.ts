// Batch 311: the portal card's forgot-password flow runs the same OTP path
// the platform-admin card has run since batch 302 and the student card
// since batch 310.
//
// The user's Sat 12 Dec report: the card they sign in from still shows the
// send-reset-link flow instead of the OTP flow. That card is AuthPortal
// (the portal login students, tutors and facility admins all use), so the
// Firebase reset link is gone from it and the four steps (email -> code ->
// new password -> done) run against a unified portal route: the email may
// belong to a students, tutors or admins doc, platform admins are refused
// here because their own card has the flow, and the mail speaks in the
// facility's name with copy that stays neutral about the account kind.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const mail = readFileSync('src/server/email.ts', 'utf8');
const portal = readFileSync('src/components/auth/AuthPortal.tsx', 'utf8');
const student = readFileSync('src/components/student-portal/StudentLogin.tsx', 'utf8');

// --- the send-otp route: any portal account, facility branding, the brakes ---
ok(routes.includes("app.post('/api/public/portal-forgot-password/send-otp'"), 'the portal send-otp route exists');
ok(routes.includes("app.post('/api/public/portal-forgot-password/verify'"), 'the portal verify route exists');
ok(routes.includes("for (const coll of ['students', 'tutors', 'admins'])"), 'the holder lookup covers students, tutors and admins');
ok(routes.includes("adminDb.collection(coll).doc(uid).get()"), 'the holder lookup tries the doc keyed by uid first');
ok(routes.includes(".where('uid', '==', uid).limit(1)"), 'the holder lookup falls back to the uid-field query');
ok(routes.includes('if (claims.tos === true)'), 'a platform admin email is refused here (their own flow exists)');
ok(routes.includes("adminDb.collection('centres').doc(centreId)"), 'the account centre is read for the mail branding');
ok(routes.includes("kind: 'portal-password-reset'"), 'the code doc carries the portal kind');
ok(routes.includes('`portalreset-${email}`'), 'the code doc id is portalreset-<email>');
ok(routes.includes('Date.now() - new Date(prev.lastSentAt).getTime() < 45000'), 'the 45-second resend brake holds');
ok(routes.includes('expiresAt: Date.now() + 10 * 60 * 1000'), 'the code expires in 10 minutes');
ok(routes.includes('(data.attempts || 0) >= 5'), 'wrong attempts are capped at 5');
ok(routes.includes('sendAccountPasswordResetOtpEmail({ to: email, code, centreName, expiryMinutes: 10 })'), 'send-otp mails through the neutral facility-branded sender');

// --- the verify route ---
ok(routes.includes('/\\d/.test(newPassword)'), 'verify enforces the digit rule');
ok(routes.includes('[^A-Za-z0-9]'), 'verify enforces the symbol rule');
ok(routes.includes('await adminAuth.updateUser(user.uid, { password: newPassword });'), 'verify sets the new password on the auth account');
ok(routes.includes('delete claims.mustChangePassword;'), 'the first-login claim is cleared');
ok(routes.includes('delete claims.tempPasswordExpiresAt;'), 'the temp-password expiry claim is cleared');
ok(routes.includes("action: 'PORTAL_PASSWORD_RESET'"), 'the reset is audit-logged');
ok(routes.includes('accountKind: holder.coll'), 'the audit entry names which collection held the account');

// --- batch 310's student routes also resolve docs keyed by uid ---
ok(routes.includes("const stuDirect = await adminDb.collection('students').doc(user.uid).get().catch(() => null);"), 'the student route tries the doc keyed by uid first');
ok((routes.match(/stuDirect && stuDirect\.exists/g) || []).length === 2, 'both student routes fall back to the uid-field query');

// --- the mail speaks in the facility's name, neutral about the account kind ---
ok(mail.includes('export async function sendAccountPasswordResetOtpEmail'), 'the neutral facility-branded portal reset sender exists');
ok(mail.includes('reset the password on your <strong>${facility}</strong> account.</p>'), 'the body names the facility account without the kind');
ok(mail.includes('subject: `Your ${req.centreName} password reset code`'), 'the subject leads with the facility name');
ok(mail.includes('fromName: req.centreName,'), 'the From display name is the facility');
ok(!mail.split('// Batch 311:')[1].includes('Tutorial OS'), 'the portal reset mail never speaks as Tutorial OS');

// --- the portal card runs the four steps, and the reset link is gone ---
ok(!portal.includes('Send Reset Link'), 'the Send Reset Link button is gone');
ok(!portal.includes('Reset Link Sent'), 'the Reset Link Sent screen is gone');
ok(!portal.includes('resetPassword'), 'the Firebase reset-link call is gone from the card');
ok(!portal.includes('isResetting') && !portal.includes('resetSent'), 'the old reset states are gone');
ok(portal.includes('onClick={openForgot}'), 'the Forgot? link opens the OTP flow');
ok(portal.includes('Reset your password'), 'the email step reads Reset your password');
ok(portal.includes('Check your email'), 'the code step reads Check your email');
ok(portal.includes('Set a new password'), 'the password step reads Set a new password');
ok(portal.includes('Password updated'), 'the done step reads Password updated');
ok(portal.includes('Sign in with the new one.'), 'the done step sends them back to sign in');
ok(portal.includes('autoComplete="one-time-code"'), 'the code input is a real one-time-code field');
ok(portal.includes('maxLength={6}') && portal.includes("replace(/\\D/g, '').slice(0, 6)"), 'the code input is digits-only, capped at 6');
ok(portal.includes('You can ask for a new code in'), 'the resend brake counts down');
ok(portal.includes('Use a different email'), 'the code step offers a different email');
ok(portal.includes('Change the code'), 'the password step offers a code change');
ok(portal.includes('The two passwords do not match.'), 'a mismatched confirmation is refused');
ok(portal.includes("'That password is too weak. Use 8+ characters with upper and lower case letters, a number and a symbol.'"), 'the full password policy is stated');
ok(portal.includes("fetch('/api/public/portal-forgot-password/send-otp'"), 'the card calls the portal send-otp route');
ok(portal.includes("fetch('/api/public/portal-forgot-password/verify'"), 'the card calls the portal verify route');
ok(portal.includes('window.setInterval(() => setTick((n) => n + 1), 1000)'), 'the countdown ticks every second');
ok(portal.includes('Enter the email on your account.'), 'the email step explains which email to use');
ok(student.includes('Forgot password?'), 'the student card keeps its own Forgot password? link');

// --- chain guard ---
ok(existsSync('src/components/tos/batch312.test.ts') && !existsSync('src/components/tos/batch313.test.ts'), 'batch312 is the newest chain file');
ok(!Array.from({ length: 24 }, (_, i) => 313 + i).some((n) => {
  const files = [
    `src/components/tos/batch${n}.test.ts`,
    `src/lib/batch${n}.test.ts`,
    `src/server/batch${n}.test.ts`,
    `src/components/tos/batch${n}.ts`,
  ];
  return files.some((f) => existsSync(f));
}), 'no batch number beyond 312 exists yet');

console.log(`batch311: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((m) => console.log('  FAIL: ' + m)); process.exit(1); }
