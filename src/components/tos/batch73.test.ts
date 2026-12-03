/**
 * Batch 73: automatic staff-pay reminders, parent-push plan gate, stacked
 * broadcast delivery time, portal-scoped Tutor AI first messages.
 * (1) Staff Pay has no manual "Send Reminders" button or per-staff "Remind"
 *     button left anywhere; the automatic daily sweep (in-app chat, push,
 *     email) is untouched in the server files.
 * (2) Push to Parents in the broadcast composer is Premium-only: free and
 *     standard facilities get an upgrade notice with the benefits, and the
 *     platform defaults only grant whatsappNotifications on Premium.
 * (3) The broadcast composer stacks Delivery Time under Target Audience
 *     instead of a two-column grid that overflows on mobile.
 * (4) Tutor AI's first message is scoped to the portal that opened it:
 *     student (study), tutor (teaching), admin (centre administration), and
 *     every host passes its portal.
 * (5) Tutor AI is on all three plans: Free 50, Standard 200, Premium 500 AI
 *     credits per seat.
 */
import { readFileSync } from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const staff = readFileSync('src/components/staff/StaffPayManager.tsx', 'utf8');
const ann = readFileSync('src/components/communications/AnnouncementsManager.tsx', 'utf8');
const tito = readFileSync('src/components/tutor-ai/TutorAiChat.tsx', 'utf8');
const studentPortal = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
const tutorPortal = readFileSync('src/components/tutor-portal/TutorPortal.tsx', 'utf8');
const adminEntry = readFileSync('src/components/communications/AdminChatEntry.tsx', 'utf8');
const defaults = readFileSync('src/server/platformDefaults.ts', 'utf8');
const sweep = readFileSync('src/server/staffPayReminders.ts', 'utf8');

// (1) manual reminders gone, automatic sweep intact
check('staff pay: no Send Reminders button', !staff.includes('Send Reminders') && !staff.includes('runReminders'));
check('staff pay: no per-staff Remind button or channel picker', !staff.includes('remindFor') && !staff.includes('sendReminder') && !staff.includes("label: 'WhatsApp'"));
check('staff pay: record payment + history survive', staff.includes('Record Payment') && staff.includes('History ('));
check('automatic sweep sends chat, push and email', sweep.includes('chatted') && sweep.includes('pushed') && sweep.includes('emailed'));
check('scheduled function exists', readFileSync('netlify/functions/staff-pay-reminders.mts', 'utf8').length > 0);

// (2) Push to Parents is Premium-only with an upgrade notice
check('push to parents is plan-gated', ann.includes("!planCaps?.whatsappNotifications"));
check('upgrade notice names Premium and the benefits', ann.includes('Premium Feature') && ann.includes('WhatsApp') && ann.includes('fee reminders'));
check('push to student stays for every plan', ann.includes("handleSend('Student')") && ann.includes('Push to Student'));

// (3) delivery time stacks under target audience
check('composer stacks delivery time under audience', !ann.includes('<div className="grid grid-cols-2 gap-4">') && ann.includes('<div className="space-y-4">'));

// (4) portal-scoped first messages
check('admin greeting talks admin work', tito.includes("Hi! I'm Tutor AI, your admin assistant. Ask me about enrolment, fees and payments, attendance, tutors or anything about running your centre."));
check('tutor greeting talks teaching', tito.includes("Hi! I'm Tutor AI, your teaching assistant. Ask me anything about your classes, your students or planning your lessons."));
check('student greeting unchanged', tito.includes("Hi! I'm Tutor AI, your study assistant. Ask me anything about your schoolwork"));
check('student portal passes portal="student"', studentPortal.includes('portal="student"'));
check('tutor portal passes portal="tutor"', tutorPortal.includes('portal="tutor"'));
check('admin entry passes portal="admin"', adminEntry.includes('portal="admin"'));

// (5) Tutor AI credit budgets per plan
check('Tutor AI is on all three plans: 50/200/500 AI credits per seat',
  defaults.includes('aiCreditsPerSeat: 50') && defaults.includes('aiCreditsPerSeat: 200') && defaults.includes('aiCreditsPerSeat: 500'));
check('only Premium grants WhatsApp notifications',
  (defaults.match(/whatsappNotifications: false/g) || []).length === 2 && defaults.includes('whatsappNotifications: true'));

console.log(failed === 0 ? 'batch 73 tests passed' : `${failed} batch 73 test(s) failed`);
process.exit(failed === 0 ? 0 : 1);
