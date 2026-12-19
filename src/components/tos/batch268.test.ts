// Batch 268: payment alerts travel on the same three rails everything else
// uses (bell, push, email), and each copy stays on its own side of the
// counter: a student claim rings the admins, the ruling rings the student.
// Chained on the batch 267 payment-page wiring fix.
import { readFileSync } from 'fs';

let passed = 0, failed = 0;
function ok(cond: boolean, msg: string): void {
  if (cond) { passed += 1; } else { failed += 1; console.log('FAIL: ' + msg); }
}

const alerts = readFileSync('src/server/paymentAlerts.ts', 'utf8');
const server = readFileSync('server.ts', 'utf8');
const notif = readFileSync('src/server/notificationRoutes.ts', 'utf8');
const bell = readFileSync('src/components/student-portal/NotificationsBell.tsx', 'utf8');

// The dispatcher module exists and carries both alerts.
ok(alerts.includes('export async function alertAdminsOfStudentPayment'), 'alertAdminsOfStudentPayment exists');
ok(alerts.includes('export async function alertStudentOfPaymentDecision'), 'alertStudentOfPaymentDecision exists');

// The admin alert: one facility-wide staff item (no audienceUid), a push to
// every admin device and a mail per admin with an address on file.
ok(alerts.includes("pushNotification({ centreId, type: 'payment', title, body })"), 'admin alert rings the bell facility-wide');
const adminBody = alerts.slice(alerts.indexOf('alertAdminsOfStudentPayment'), alerts.indexOf('alertStudentOfPaymentDecision'));
ok(!adminBody.includes('audienceUid'), 'admin alert addresses nobody in particular');
ok(alerts.includes("sendPushNow({ centreId, uids, title, body, tag: `payment-${paymentId}` })"), 'admin alert pushes every admin device');
ok(alerts.includes('fromName: facility'), 'admin mail carries the facility name');
ok(alerts.includes('Review it in Fees & Payments.'), 'the claim body points at Fees & Payments');

// The student alert: one copy addressed to the student alone, the decline
// carries the reason, good news reads like good news.
ok(alerts.includes("pushNotification({ centreId, type: 'payment', title, body, audienceUid: studentUid })"), 'student alert is audienceUid-addressed');
ok(alerts.includes('Reason: ${cleanReason}'), 'a decline carries the reason the admin wrote');
ok(alerts.includes('Your balance has been updated.'), 'a confirmation tells the student the balance moved');
ok(alerts.includes('sendPushNow({ centreId, uids: [studentUid], title, body'), 'student alert pushes their device');

// Nothing here can fail or slow a payment: every send is caught.
ok(alerts.includes(".catch(() => undefined)"), 'every push and mail is fire-and-forget caught');
ok(!alerts.includes('await alert'), 'no dispatcher is awaited at the call site');

// The routes wire both alerts in, fire and forget.
ok(server.includes('from "./src/server/paymentAlerts"'), 'server.ts imports the payment alerts');
ok(server.includes('if (result.pending === true && result.payment?.id)'), 'only a student-submitted claim wakes the admins');
ok(server.includes('void alertAdminsOfStudentPayment(result.payment.id).catch(() => undefined)'), 'the claim alert is fire-and-forget');
ok(server.includes('decided !== "Rejected"'), 'a decline rings the student as a decline');
ok(server.includes('void alertStudentOfPaymentDecision(paymentId, decided !== "Rejected", typeof reason === "string" ? reason : undefined)'), 'the ruling alert carries the reason');

// Each copy stays on its own side of the counter.
ok(notif.includes("if (cleanStr(v.type, 20) === 'payment' && !v.audienceUid) continue;"), 'a student feed never shows the staff payment copy');
ok(notif.includes("if (cleanStr(v.type, 20) === 'payment' && resolved.role === 'tutor') continue;"), 'tutors stay out of the money feed');
ok(bell.includes('payment: { icon: <Wallet'), 'the bell styles a payment item');

// Guard: nothing newer hides in the files this batch touched.
const guarded = ['server.ts', 'src/server/paymentAlerts.ts', 'src/server/notificationRoutes.ts', 'src/components/student-portal/NotificationsBell.tsx'];
let newer = 0;
for (const f of guarded) {
  if (/Batch\s*269/.test(readFileSync(f, 'utf8'))) newer += 1;
}
ok(newer === 0, 'no batch 269+ refs');

console.log(`batch268: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
