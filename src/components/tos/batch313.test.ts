// Batch 313: the last two code fields lose their ghost digits.
//
// The user's Sat 12 Dec yes to the batch 312 follow-on: the email
// verification gate and the app install page's facility-code box still
// showed 000000 before any typing. Both are stripped, so every code field
// in the app is now an empty input with no background digits, matching the
// three cards batch 312 cleaned.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const verify = readFileSync('src/components/auth/EmailVerificationGate.tsx', 'utf8');
const install = readFileSync('src/components/public/AppInstallPage.tsx', 'utf8');
const portal = readFileSync('src/components/auth/AuthPortal.tsx', 'utf8');
const student = readFileSync('src/components/student-portal/StudentLogin.tsx', 'utf8');
const tosAdmin = readFileSync('src/components/auth/TosAdminLogin.tsx', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');

ok(!verify.includes('placeholder="000000"'), 'the email verification gate has no digit placeholder');
ok(!install.includes('placeholder="000000"'), 'the app install page has no digit placeholder');
ok(verify.includes('autoComplete="one-time-code"'), 'the verification gate keeps the one-time-code autocomplete');
ok(install.includes('autoComplete="one-time-code"'), 'the install page keeps the one-time-code autocomplete');
ok(verify.includes('maxLength={6}') && install.includes('slice(0, 6)'), 'both fields stay digits-only, capped at 6');

// regression: batch 312's four clean fields stay clean
ok(!portal.includes('placeholder="000000"') && !student.includes('placeholder="000000"') && !tosAdmin.includes('placeholder="000000"'), 'the three forgot-password cards stay clean');
ok(!portal.includes('Reset Link Sent') && !portal.includes('Send Reset Link'), 'the portal card keeps its OTP flow');
ok((routes.match(/delivered: false/g) || []).length === 8, 'the uniform code-sent answer still covers all eight unknown-account exits');

if (fails.length) { console.log(fails.map((m) => 'FAIL ' + m).join('\n')); process.exit(1); }
console.log(`batch313: ${pass} passed, 0 failed`);
