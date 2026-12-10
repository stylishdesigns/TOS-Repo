// ============================================================================
// Batch 268: payment alerts. A student payment claim and the admin's ruling
// on it now travel to the people they concern, on the same three rails
// everything else in TOS uses: the bell (in-app notifications), web push and
// email. Nothing here ever holds back or fails the payment write itself:
// every dispatcher is called fire-and-forget from the payment routes in
// server.ts and swallows its own errors, so a slow or missing mail provider
// can never turn "confirm payment" into an error the admin sees.
//
//   student submits a claim  ->  every admin hears it (bell + push + mail)
//   admin confirms or declines  ->  that student hears it (bell + push + mail)
//
// In-app items ride the shared notifications collection: the admin copy is a
// facility-wide staff item (no audienceUid, type 'payment'), the student copy
// is addressed with audienceUid so it stays private to that student. The
// feed routes in notificationRoutes.ts keep each copy on its own side of the
// counter (students never see staff payment items, tutors never see any).
// ============================================================================

import { adminDb } from './firebaseAdmin';
import { pushNotification } from './notificationRoutes';
import { sendPushNow } from './pushSender';
import { sendEmail, WRAP } from './email';

const naira = (amount: unknown): string => `₦${Math.round(Number(amount || 0)).toLocaleString('en-NG')}`;

function centreName(centre: Record<string, any> | undefined | null): string {
  return String(centre?.name || centre?.centreName || 'your facility').slice(0, 120);
}

function validEmail(value: unknown): string {
  const s = String(value || '').trim();
  return /.+@.+\..+/.test(s) ? s : '';
}

async function loadPayment(paymentId: string): Promise<Record<string, any> | null> {
  if (!paymentId) return null;
  const snap = await adminDb.collection('payments').doc(paymentId).get();
  return snap.exists ? (snap.data() as Record<string, any>) : null;
}

async function loadStudentDoc(studentId: string): Promise<Record<string, any> | null> {
  if (!studentId) return null;
  const snap = await adminDb.collection('students').doc(studentId).get();
  return snap.exists ? (snap.data() as Record<string, any>) : null;
}

async function loadCentre(centreId: string): Promise<Record<string, any> | null> {
  if (!centreId) return null;
  const snap = await adminDb.collection('centres').doc(centreId).get();
  return snap.exists ? (snap.data() as Record<string, any>) : null;
}

/** The facility's admin accounts (uid + email), the same read the schedule
 *  wake-ups use. Tutors live in their own collection, so this never carries
 *  one unless the facility stores a tutor row here by choice. */
async function loadAdmins(centreId: string): Promise<{ uid: string; email: string }[]> {
  const snap = await adminDb.collection('admins').where('centreId', '==', centreId).limit(200).get();
  const out: { uid: string; email: string }[] = [];
  snap.forEach((d) => {
    const v = d.data() as Record<string, any>;
    const uid = String(v.uid || d.id || '').trim();
    if (!uid) return;
    out.push({ uid, email: validEmail(v.email) });
  });
  return out;
}

/** A student sent a payment claim: every admin hears it. Reads the fresh
 *  payment record (never the request), then rings the bell, pushes every
 *  admin device and mails every admin with an address on file. */
export async function alertAdminsOfStudentPayment(paymentId: string): Promise<void> {
  const p = await loadPayment(paymentId);
  if (!p) return;
  const centreId = String(p.centreId || '').trim();
  if (!centreId) return;
  const stu = await loadStudentDoc(String(p.studentId || ''));
  const studentName = String(stu?.name || '').trim() || 'A student';
  const amount = naira(p.amountPaid);
  const mode = String(p.method || '').trim() || 'payment';
  const title = 'Payment awaiting confirmation';
  const body = `${studentName} sent ${amount} via ${mode}. Review it in Fees & Payments.`;

  // The bell: one facility-wide staff item, addressed to nobody in
  // particular, so the feed routes keep it on the admin side of the counter.
  await pushNotification({ centreId, type: 'payment', title, body });

  const admins = await loadAdmins(centreId);
  const uids = admins.map((a) => a.uid);
  if (uids.length) {
    await sendPushNow({ centreId, uids, title, body, tag: `payment-${paymentId}` }).catch(() => undefined);
  }
  const facility = centreName(await loadCentre(centreId));
  for (const a of admins) {
    if (!a.email) continue;
    await sendEmail({
      to: a.email,
      subject: `Payment awaiting confirmation from ${studentName} (${facility})`,
      html: WRAP(title, body, facility),
      text: `${body} (${facility})`,
      fromName: facility,
    }).catch(() => undefined);
  }
}

/** The admin ruled on a claim: that student hears it. Confirmed payments
 *  read as good news; a decline carries the reason the admin wrote, the
 *  same one the Review modal shows. */
export async function alertStudentOfPaymentDecision(
  paymentId: string,
  approved: boolean,
  reason?: string
): Promise<void> {
  const p = await loadPayment(paymentId);
  if (!p) return;
  const centreId = String(p.centreId || '').trim();
  if (!centreId) return;
  const stu = await loadStudentDoc(String(p.studentId || ''));
  const studentUid = String(stu?.uid || '').trim();
  if (!studentUid) return;
  const amount = naira(p.amountPaid);
  const cleanReason = String(reason || '').trim().slice(0, 300);
  const title = approved ? 'Payment confirmed' : 'Payment declined';
  const body = approved
    ? `Your ${amount} payment was confirmed. Your balance has been updated.`
    : `Your ${amount} payment was not confirmed.${cleanReason ? ` Reason: ${cleanReason}` : ' Contact your facility if this looks wrong.'}`;

  // The bell: one copy, addressed to this student alone.
  await pushNotification({ centreId, type: 'payment', title, body, audienceUid: studentUid });
  await sendPushNow({ centreId, uids: [studentUid], title, body, tag: `payment-${paymentId}` }).catch(() => undefined);

  const to = validEmail(stu?.email);
  if (!to) return;
  const facility = centreName(await loadCentre(centreId));
  await sendEmail({
    to,
    subject: `${facility}: ${title.toLowerCase()}`,
    html: WRAP(title, body, facility),
    text: `${body} (${facility})`,
    fromName: facility,
  }).catch(() => undefined);
}
