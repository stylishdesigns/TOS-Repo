/**
 * Batch 94 tests: the portal headers swap sides (retry/refresh on the left,
 * notifications on the right), a very long facility name wraps into balanced
 * centred lines instead of stretching toward the buttons, and no email the
 * platform sends carries a button or link that takes anyone anywhere.
 * Source-of-truth checks (read the code, assert its shape).
 */
import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
const expect = (cond: boolean, label: string) => {
  if (cond) { pass++; console.log(`  ok ${label}`); }
  else { fail++; console.error(`  FAIL ${label}`); }
};

const student = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
const tutor = readFileSync('src/components/tutor-portal/TutorPortal.tsx', 'utf8');
const email = readFileSync('src/server/email.ts', 'utf8');
const fee = readFileSync('src/server/feeReminders.ts', 'utf8');
const pay = readFileSync('src/server/staffPayReminders.ts', 'utf8');
const welcome = readFileSync('src/server/welcomeTemplate.ts', 'utf8');

console.log('Batch 94: the header swap (student + tutor portals)');
const leftBlock = '<div className="flex items-center justify-start gap-2 min-w-0">\n            <RetryButton dark />\n          </div>';
expect(student.includes(leftBlock), 'student header: retry sits in its own left column');
expect(student.split('<RetryButton dark />').length - 1 === 1, 'student header: retry appears exactly once');
const studentRight = student.slice(student.indexOf('{/* Right side: notifications'));
const studentRightEnd = studentRight.indexOf('</div>');
const rightChunk = studentRight.slice(0, studentRightEnd);
expect(
  rightChunk.indexOf('NotificationsBell') > -1 &&
  rightChunk.indexOf('PWAInstallButton') > -1 &&
  !rightChunk.includes('<RetryButton'),
  'student header: notifications stay on the right with install, retry gone from there'
);
const studentNameSpan = student.match(/<span className="block text-center break-words[^"]*">\s*\{centreName\}/)?.[0] || '';
expect(studentNameSpan.includes('text-balance'), 'student header: long facility names wrap balanced');
expect(studentNameSpan.includes('max-w-[24rem]'), 'student header: the name column is capped so it never stretches to the buttons');

expect(tutor.includes('grid grid-cols-[1fr_auto_1fr]'), 'tutor header: three-column grid so the name stays dead centre');
const tutorRetry = tutor.indexOf('<RetryButton dark />');
const tutorName = tutor.indexOf('{centreName}');
const tutorBell = tutor.indexOf('<NotificationsBell feed="tutor"');
expect(tutorRetry > -1 && tutorRetry < tutorName && tutorName < tutorBell, 'tutor header: retry left, name centre, notifications right');
expect(tutor.split('<RetryButton dark />').length - 1 === 1, 'tutor header: retry appears exactly once');
const tutorNameSpan = tutor.match(/<span className="block text-center break-words[^"]*">\s*\{centreName\}/)?.[0] || '';
expect(tutorNameSpan.includes('text-balance'), 'tutor header: long facility names wrap balanced');
expect(tutorNameSpan.includes('max-w-[24rem]'), 'tutor header: the name column is capped so it never stretches to the buttons');

console.log('Batch 94: no email carries a button or link that navigates anywhere');
expect(!email.includes('<a '), 'email.ts: no anchor tags at all');
expect(!email.includes('<p style="margin:24px 0;">'), 'email.ts: no CTA button paragraphs');
expect(email.includes('paste this link into your browser'), 'email.ts: the verification email keeps its plain-text URL (the verification step itself)');
expect(!email.includes('Sign in at ${params.appUrl}'), 'email.ts: login-details emails no longer carry the sign-in URL');
expect(!email.includes('Open Tutorial OS: ${params.appUrl}'), 'email.ts: welcome and access-code emails no longer carry the open-app URL');
expect(!fee.includes('<a ') && !pay.includes('<a '), 'fee and staff-pay reminders: no buttons');
expect(!welcome.includes('<a '), 'the owner welcome email: no buttons or links');
expect(welcome.includes('{{whatsapp_url}}') && !welcome.includes('<a href=\\"{{whatsapp_url}}'), 'the owner welcome email: the WhatsApp community address stays as plain text');
expect(!welcome.includes('Use the button below'), 'the owner welcome email: no copy pointing at a removed button');
expect(!welcome.includes('Sign in: ${v.signInUrl}') && !welcome.includes('Download the app: '), 'the owner welcome email text: no sign-in or app URLs');

console.log(`\nbatch94: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
