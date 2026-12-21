// Batch 302: the platform admin forgot-password flow. The old reset-link hop
// on the Platform Admin sign-in is gone: "Forgot password?" now runs the same
// OTP flow the facility email confirmation uses, adapted to the platform's
// dark indigo look. Email, a six-digit code, a new password, then straight
// back to sign in. The reset endpoints only serve accounts carrying the `tos`
// custom claim, so the flow can never reach a facility or student account.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const login = readFileSync('src/components/auth/TosAdminLogin.tsx', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const email = readFileSync('src/server/email.ts', 'utf8');

// --- the old link flow is gone from the platform admin login ---
ok(!login.includes('resetPassword'), 'login: the reset-link call is gone');
ok(!login.includes('A password reset link'), 'login: the reset-link copy is gone');
ok(login.includes('Forgot password?'), 'login: the forgot-password entry stays');

// --- the four steps live on the card ---
ok(login.includes("ResetStep = 'login' | 'email' | 'code' | 'newpass' | 'done'"), 'login: the five step states exist');
ok(login.includes('Reset your password'), 'login: step 1 asks for the email');
ok(login.includes("Enter the email on your platform admin account."), 'login: step 1 copy');
ok(login.includes('Check your email'), 'login: step 2 asks for the code');
ok(login.includes('Set a new password'), 'login: step 3 sets the password');
ok(login.includes('Password updated'), 'login: the done title');
ok(login.includes('Sign in with the new one.'), 'login: the done copy hands back to sign-in');

// --- the code box matches the facility OTP gate ---
ok(login.includes('autoComplete="one-time-code"') && login.includes('maxLength={6}'), 'login: one real six-digit input, one-time-code hint');
ok(login.includes("replace(/\\D/g, '').slice(0, 6)"), 'login: digits only, capped at six');
ok(login.includes('Date.now() + 45000'), 'login: the 45-second resend brake');
ok(login.includes('You can ask for a new code in'), 'login: the resend countdown copy');
ok(login.includes('Resend the code'), 'login: the resend button');

// --- the password policy matches the first-login screen ---
ok(login.includes('/[A-Z]/.test(newPassword)') && login.includes('/[^A-Za-z0-9]/.test(newPassword)'), 'login: the full password policy client-side');
ok(login.includes('The two passwords do not match.'), 'login: the confirm message matches the first-login screen');
ok(login.includes('newPassword !== confirmPassword'), 'login: the confirm check runs');

// --- the calls hit the new endpoints ---
ok(login.includes('/api/public/tos-forgot-password/send-otp'), 'login: the send-otp call');
ok(login.includes('/api/public/tos-forgot-password/verify'), 'login: the verify call');

// --- server: send-otp only serves platform accounts ---
ok(routes.includes("/api/public/tos-forgot-password/send-otp"), 'server: the send-otp route exists');
ok(routes.includes("/api/public/tos-forgot-password/verify"), 'server: the verify route exists');
ok(routes.includes('claims.tos !== true'), 'server: only accounts carrying the tos claim can reset');
ok(routes.includes("'No platform admin account uses that email.'"), 'server: the no-account message');
ok(routes.includes('`tosreset-${email}`'), 'server: the code lives in its own otpCodes doc slot');
ok(routes.includes("kind: 'tos-password-reset'"), 'server: the code doc carries its kind');
ok(routes.includes('new Date(prev.lastSentAt).getTime() < 45000'), 'server: the 45-second send brake');
ok(routes.includes('Date.now() + 10 * 60 * 1000'), 'server: ten-minute expiry');

// --- server: verify checks the code and the password, then sets it ---
ok(routes.includes("data.kind !== 'tos-password-reset'"), 'server: verify refuses a code written for another flow');
ok(routes.includes('(data.attempts || 0) >= 5'), 'server: five wrong attempts kill the code');
ok(routes.includes('(data.expiresAt || 0) < Date.now()'), 'server: an expired code is refused and cleared');
ok(routes.includes('adminAuth.updateUser(user.uid, { password: newPassword })'), 'server: the new password is set through admin auth');
ok(routes.includes('delete claims.mustChangePassword'), 'server: the first-login claim clears');
ok(routes.includes("'TOS_PASSWORD_RESET'"), 'server: the reset is audit-logged');
ok(routes.includes('sendPasswordResetOtpEmail({ to: email, code, expiryMinutes: 10 })'), 'server: the code goes out through the platform mail');

// --- the reset email speaks as Tutorial OS ---
ok(email.includes('sendPasswordResetOtpEmail'), 'email: the reset template exists');
ok(email.includes('Your Tutorial OS password reset code'), 'email: the subject');
ok(email.includes("fromName: 'Tutorial OS'"), 'email: the From display name');
ok(email.includes('reset the password on your <strong>Tutorial OS</strong> admin account'), 'email: the body names the reset');

console.log(`batch302: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
