// Batch 310: the student portal gets the forgot-password OTP flow.
//
// The user's Sat 12 Dec request: build the password OTP reset flow for the
// student portal, the same thing the platform-admin card has run since
// batch 302. The student login card gains the Forgot password? link and the
// four steps (email -> code -> new password -> done), the server gains
// /api/public/student-forgot-password/send-otp and /verify, and the reset
// mail speaks in the facility's name: the student's centre leads the
// header, the body and the From display name. Only an email that belongs
// to a real student account (a students doc carries the auth uid) can be
// reset through this path, and platform admins are refused here because
// their own flow already exists.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const mail = readFileSync('src/server/email.ts', 'utf8');
const login = readFileSync('src/components/student-portal/StudentLogin.tsx', 'utf8');

// --- the send-otp route: student identity, facility branding, the brakes ---
ok(routes.includes("app.post('/api/public/student-forgot-password/send-otp'"), 'the student send-otp route exists');
ok(routes.includes("app.post('/api/public/student-forgot-password/verify'"), 'the student verify route exists');
ok(routes.includes("adminDb.collection('students').where('uid', '==', user.uid).limit(1)"), 'send-otp checks the email belongs to a students doc (auth uid)');
ok(routes.includes('if (claims.tos === true)'), 'a platform admin email is refused here (their own flow exists)');
ok(routes.includes("adminDb.collection('centres').doc(centreId)"), 'the student centre is read for the mail branding');
ok(routes.includes("kind: 'student-password-reset'"), 'the code doc carries the student kind');
ok(routes.includes('`studentreset-${email}`'), 'the code doc id is studentreset-<email>');
ok(routes.includes("Date.now() - new Date(prev.lastSentAt).getTime() < 45000"), 'the 45-second resend brake holds');
ok(routes.includes('expiresAt: Date.now() + 10 * 60 * 1000'), 'the code expires in 10 minutes');
ok(routes.includes('(data.attempts || 0) >= 5'), 'wrong attempts are capped at 5');
ok(routes.includes("sendStudentPasswordResetOtpEmail({ to: email, code, centreName, expiryMinutes: 10 })"), 'send-otp mails through the facility-branded sender');

// --- the verify route: the same checks as the admin flow ---
ok(routes.includes("const strong = newPassword.length >= 8 && /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) && /\\d/.test(newPassword) && /[^A-Za-z0-9]/.test(newPassword);"), 'verify enforces the full password policy');
ok(routes.includes("await adminAuth.updateUser(user.uid, { password: newPassword });"), 'verify sets the new password on the auth account');
ok(routes.includes('delete claims.mustChangePassword;'), 'the first-login claim is cleared');
ok(routes.includes('delete claims.tempPasswordExpiresAt;'), 'the temp-password expiry claim is cleared');
ok(routes.includes("action: 'STUDENT_PASSWORD_RESET'"), 'the reset is audit-logged');

// --- the mail speaks in the facility's name ---
ok(mail.includes('export async function sendStudentPasswordResetOtpEmail'), 'the facility-branded student reset sender exists');
ok(mail.includes('subject: `Your ${req.centreName} password reset code`'), 'the subject leads with the facility name');
ok(mail.includes('fromName: req.centreName,'), 'the From display name is the facility');
ok(mail.includes('student account.</p>'), 'the body names the student account at the facility');
ok(mail.includes('your password stays as it is.'), 'an unrequested code leaves the password untouched');
ok(!mail.split('// Batch 310:')[1].includes('Tutorial OS'), 'the student reset mail never speaks as Tutorial OS');

// --- the student login card runs the four steps ---
ok(login.includes('Forgot password?'), 'the Forgot password? link is on the student login card');
ok(login.includes('Reset your password'), 'the email step reads Reset your password');
ok(login.includes('Check your email'), 'the code step reads Check your email');
ok(login.includes('Set a new password'), 'the password step reads Set a new password');
ok(login.includes('Password updated'), 'the done step reads Password updated');
ok(login.includes('Sign in with the new one.'), 'the done step sends the student back to sign in');
ok(login.includes('autoComplete="one-time-code"'), 'the code input is a real one-time-code field');
ok(login.includes('maxLength={6}') && login.includes("replace(/\\D/g, '').slice(0, 6)"), 'the code input is digits-only, capped at 6');
ok(login.includes('You can ask for a new code in'), 'the resend brake counts down');
ok(login.includes('Use a different email'), 'the code step offers a different email');
ok(login.includes('Change the code'), 'the password step offers a code change');
ok(login.includes('The two passwords do not match.'), 'a mismatched confirmation is refused');
ok(login.includes("'That password is too weak. Use 8+ characters with upper and lower case letters, a number and a symbol.'"), 'the full password policy is stated');
ok(login.includes("showNew ? 'Hide new password' : 'Show new password'"), 'the new password has an eye toggle');
ok(login.includes("showConfirm ? 'Hide confirmation' : 'Show confirmation'"), 'the confirmation has an eye toggle');
ok(login.includes("fetch('/api/public/student-forgot-password/send-otp'"), 'the card calls the student send-otp route');
ok(login.includes("fetch('/api/public/student-forgot-password/verify'"), 'the card calls the student verify route');
ok(login.includes('const [resetError, setResetError]'), 'reset errors keep their own state away from the sign-in errors');
ok(login.includes('window.setInterval(() => setTick((n) => n + 1), 1000)'), 'the countdown ticks every second');
ok(login.includes('Enter the email on your student account.'), 'the email step explains which email to use');
ok(login.includes('{!isSignUp && ('), 'the Forgot password? link hides on the sign-up form');

// --- chain guard: no batch number beyond 312 exists yet ---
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

console.log(`batch310: ${pass} passed, ${fails.length} failed`);
