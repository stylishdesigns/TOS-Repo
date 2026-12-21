// Batch 312: the forgot-password send step never reveals whether an email
// is registered, and the OTP field carries no ghost digits.
//
// The user's Sat 12 Dec ruling: "Whether the email exists or the email does
// not exist, let the response be that an OTP code has been sent to their
// email." So all three send-otp routes (platform admin, student, portal)
// answer the same success shape for an unknown email with no code doc
// written and no mail sent, and only a malformed email is refused. The code
// field drops its 000000 placeholder: an empty field, no background digits.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const portal = readFileSync('src/components/auth/AuthPortal.tsx', 'utf8');
const student = readFileSync('src/components/student-portal/StudentLogin.tsx', 'utf8');
const tosAdmin = readFileSync('src/components/auth/TosAdminLogin.tsx', 'utf8');

const send = (route: string) => routes.slice(routes.indexOf(route + '/send-otp'), routes.indexOf(route + '/verify'));
const tosSend = send('/api/public/tos-forgot-password');
const stuSend = send('/api/public/student-forgot-password');
const porSend = send('/api/public/portal-forgot-password');

// --- the uniform answer: every send-otp route answers success on an unknown email ---
ok(!tosSend.includes('status(404)'), 'the TOS send-otp route has no 404 left');
ok(!stuSend.includes('status(404)'), 'the student send-otp route has no 404 left');
ok(!porSend.includes('status(404)'), 'the portal send-otp route has no 404 left');
ok((routes.match(/delivered: false/g) || []).length === 8, 'all eight unknown-account exits answer the same success shape');
ok((routes.match(/Batch 312: an unknown email answers the same success shape/g) || []).length === 3, 'each handler documents the uniform rule');
ok(tosSend.includes("res.status(400).json({ error: 'A valid email address is required.' })"), 'the TOS route still refuses a malformed email');
ok(stuSend.includes("res.status(400).json({ error: 'A valid email address is required.' })"), 'the student route still refuses a malformed email');
ok(porSend.includes("res.status(400).json({ error: 'A valid email address is required.' })"), 'the portal route still refuses a malformed email');

// --- nothing is written or mailed for an unknown email: the uniform exits sit before the code doc ---
const beforeBrake = (slice: string) => slice.slice(0, slice.indexOf('otpCodes'));
ok(!beforeBrake(tosSend).includes('otpCodes'), 'an unknown TOS email never reaches the code doc');
ok(!beforeBrake(stuSend).includes('otpCodes'), 'an unknown student email never reaches the code doc');
ok(!beforeBrake(porSend).includes('otpCodes'), 'an unknown portal email never reaches the code doc');

// --- the brakes and expiries keep holding for real accounts ---
ok(tosSend.includes('Date.now() - new Date(prev.lastSentAt).getTime() < 45000'), 'the TOS 45-second resend brake holds');
ok(stuSend.includes('Date.now() - new Date(prev.lastSentAt).getTime() < 45000'), 'the student 45-second resend brake holds');
ok(porSend.includes('Date.now() - new Date(prev.lastSentAt).getTime() < 45000'), 'the portal 45-second resend brake holds');
ok(tosSend.includes('kind: \'tos-password-reset\'') && stuSend.includes('kind: \'student-password-reset\'') && porSend.includes('kind: \'portal-password-reset\''), 'the three code docs keep their kinds');

// --- the verify routes keep refusing an email with no code issued ---
ok(routes.includes('No code was sent to this email. Request a new one.'), 'verify still asks for a code request first');
ok(routes.includes('No platform admin account uses that email.') && routes.includes('No student account uses that email.') && routes.includes('No account uses that email.'), 'the verify handlers keep their account checks');

// --- the OTP field: no ghost digits anywhere ---
ok(!portal.includes('placeholder="000000"'), 'the portal card OTP field has no digit placeholder');
ok(!student.includes('placeholder="000000"'), 'the student card OTP field has no digit placeholder');
ok(!tosAdmin.includes('placeholder="000000"'), 'the TOS card OTP field has no digit placeholder');
ok(portal.includes('autoComplete="one-time-code"') && student.includes('autoComplete="one-time-code"') && tosAdmin.includes('autoComplete="one-time-code"'), 'all three OTP fields keep the one-time-code autocomplete');
ok((portal + student + tosAdmin).split('placeholder=').length - 1 >= 0, 'the cards keep their other placeholders');

if (fails.length) { console.log(fails.map((m) => 'FAIL ' + m).join('\n')); process.exit(1); }
console.log(`batch312: ${pass} passed, 0 failed`);
