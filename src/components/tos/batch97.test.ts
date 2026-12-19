/**
 * Batch 97: quieter enrolment confirmation + facility-branded emails.
 *
 *   1. The Preferred Campus / Branch dropdown in the admin enrolment form
 *      did nothing, so it is gone from the form.
 *   2. The confirmation screen after manual enrolment no longer shows the
 *      student's login details. The sign-in email, temporary password and
 *      access code are private to the student and arrive in their email.
 *      The admin sees the name and a line saying the details were emailed,
 *      the same way a staff invite works.
 *   3. Every facility email template is facility-branded. Superseded by
 *      batch 99: the platform is named nowhere in a mail, not even once in
 *      the header; the facility's own name leads it instead.
 */
import { readFileSync } from 'fs';
import path from 'path';

const root = process.cwd();
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const list = read('src/components/students/StudentsList.tsx');
const email = read('src/server/email.ts');
const sweep = read('src/server/seatSweep.ts');

const ok = (label: string, cond: boolean) => { if (!cond) { console.error('FAIL', label); process.exitCode = 1; } else console.log('ok', label); };

// 1. no preferred campus / branch dropdown in the enrolment form
ok('StudentsList: no Preferred Campus / Branch dropdown', !list.includes('Preferred Campus / Branch'));
ok('StudentsList: branchId still defaults for the record', list.includes("branchId: branches[0]?.id || 'branch-1'"));
ok('StudentsList: branchName still written from the default', list.includes("branch?.name || 'Main Campus'"));

// 2. confirmation hides the login details
ok('StudentsList: no minted temp password shown', !list.includes('minted.tempPassword'));
ok('StudentsList: no minted email shown', !list.includes('minted.email'));
ok('StudentsList: no minted access code shown', !list.includes('minted.accessCode'));
ok('StudentsList: minted state carries the name only', list.includes('useState<{ name: string } | null>(null)'));
ok('StudentsList: confirmation names the student', list.includes('is enrolled</p>'));
ok('StudentsList: confirmation says the details go to their email, staff-style',
  list.includes('Their sign-in details go to their email, the same way a staff invite works.'));
ok('StudentsList: still explains the seat gate', list.includes('asking {`their facility`} for a seat'));

// 3. facility-branded email templates
ok('email: WRAP takes a facility name', email.includes('const WRAP = (title: string, body: string, facility?: string)'));
ok('email: the platform eyebrow is gone (batch 99)', !email.includes('TUTORIAL OS'));
ok('email: footer names the facility, not the platform',
  email.includes('This message is from '));
ok('email: no on-Tutorial-OS phrase left in any template', !email.includes('on Tutorial OS'));
// Batch 302: the platform admin password-reset mail speaks as Tutorial OS on
// purpose (it is a platform surface), so the no-platform-name check below
// reads only the facility builders, the part before that mail's block.
const facilityEmail = email.split('// Batch 302:')[0];
ok('email: no platform-name subject left', !facilityEmail.includes('Tutorial OS'));
ok('email: no platform-verification subject left', !email.includes('Tutorial OS verification'));
ok('email: staff invite subject is facility-led', email.includes('You have been added to ${params.centreName}`'));
ok('email: student invite subject is facility-led', email.includes('You have been enrolled at ${params.centreName}`'));
ok('email: welcome subject is facility-led', email.includes('Your login details for ${params.centreName}`'));
ok('email: role welcome subject is facility-led', email.includes('Welcome to ${params.centreName}`'));
ok('email: owner verification subject is facility-led', email.includes('Confirm your email to set up ${params.businessName}`'));
ok('email: the From display name follows the facility (batch 99)',
  (email.match(/email\.fromName/g) || []).length >= 2);
ok('email: student invite still information-only (no buttons or links)', !/buildStudentInviteEmail[\s\S]*?<a /m.test(email));
ok('email: the check-row order is untouched', email.indexOf('Login email') < email.indexOf('Temporary password'));
ok('email: WRAP is called with a facility on the main templates',
  (email.match(/params.centreName\)/g) || []).length >= 5);

ok('seatSweep: owner notice speaks for the facility', sweep.includes('Your facility page (the public landing page'));
ok('seatSweep: no Tutorial OS left in the notice', !sweep.includes('Your Tutorial OS facility page'));

console.log('batch97 done');
