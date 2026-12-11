/**
 * Batch 99: seat-panel polish + the OTP mail comes home.
 *
 *   1. The add-student-to-seat picker is the app's own dropdown
 *      (ModernSelect), not the browser's native select.
 *   2. The seat details modal shows no days left at all: no Day X of Y and
 *      no remaining figure (a free seat used to read 9999 there).
 *   3. The student signup OTP no longer routes through a registered
 *      ZeptoMail template. It goes out through the internal
 *      facility-branded mail: the facility's name leads the header, the
 *      body and the From display name, and the platform is named nowhere
 *      in a mail, not even once in the header.
 */
import { readFileSync } from 'fs';
import path from 'path';

const root = process.cwd();
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const seats = read('src/components/students/SeatsManagementPanel.tsx');
const email = read('src/server/email.ts');
const sweep = read('src/server/seatSweep.ts');

const ok = (label: string, cond: boolean) => { if (!cond) { console.error('FAIL', label); process.exitCode = 1; } else console.log('ok', label); };

// 1. app-branded picker
ok('seats: the add-student picker is ModernSelect', seats.includes("import { ModernSelect } from '../ui/ModernSelect'") && seats.includes('<ModernSelect'));
ok('seats: no native select left in the panel', !seats.includes('<select'));
ok('seats: the picker still lists only seat-less students', seats.includes('const unseated = students.filter((s) => !seatByUid.get(s.uid || s.id))'));

// 2. days left gone from the details
ok('seats: no days-left figure in the details modal', !seats.includes('detailSeat.remaining'));
ok('seats: no Days line in the details modal', !seats.includes('Day {detailSeat.daysUsed} of {detailSeat.daysTotal}'));
ok('seats: the details keep status and the student on the seat', seats.includes('Status: ') && seats.includes('Student on it now: '));

// 3. the OTP mail comes home, facility-named, platform-unnamed
ok('email: no ZeptoMail OTP template key left', !email.includes('ZEPTOMAIL_OTP_TEMPLATE_KEY'));
ok('email: the OTP send sets no template key', !email.includes('templateKey: otpKey'));
ok('email: the OTP subject is facility-led', email.includes('Your ${req.centreName} verification code'));
ok('email: the OTP body names the facility', email.includes('finish registering with'));
ok('email: the platform eyebrow is gone from every template', !email.includes('TUTORIAL OS'));
// Batch 302: the platform admin password-reset mail speaks as Tutorial OS on
// purpose (it is a platform surface), so the no-platform-name check below
// reads only the facility builders, the part before that mail's block.
const facilityEmail = email.split('// Batch 302:')[0];
ok('email: the platform name appears nowhere in the mail builders', !facilityEmail.includes('Tutorial OS'));
ok('email: the header line is the facility name', email.includes('escapeHtml(facility).toUpperCase()'));
ok('email: the From display name follows the facility in both senders', (email.match(/email\.fromName/g) || []).length >= 2);
ok('email: the builders hand the From the facility name', (email.match(/fromName: params\.centreName/g) || []).length >= 5);
ok('email: the verification mail hands the From the facility name', email.includes('fromName: params.businessName'));
ok('email: the fee reminder keeps its registered template only when its key is set', email.includes("const templateKey = (email.templateKey || '').trim();"));
ok('seatSweep: the sweep notices carry the facility name', (sweep.match(/fromName: centreName/g) || []).length === 2);
ok('seatSweep: the sweep notices are wrapped facility-branded', (sweep.match(/WRAP\(/g) || []).length === 2);
ok('seatSweep: no platform name left in the notices', !sweep.includes('Tutorial OS'));

console.log('batch99 done');
