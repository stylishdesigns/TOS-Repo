// ============================================================================
// Automated payment reminders (Nov 20).
//
// The facility sets when reminders go out (days before the payment due date,
// optionally every Monday) and which channels to use (email, device push,
// in-chat message). A daily sweep then does the sending, so the admin never
// has to remind anyone by hand.
//
//   1. For each facility whose settings are enabled, read its active students
//      and their confirmed payment windows.
//   2. A student with an outstanding balance is reminded when the next
//      payment due date falls within the chosen window (overdue included),
//      and additionally every Monday when that toggle is on.
//   3. Each channel sends once per due date (or once per Monday), tracked in
//      the server-only `reminderSends` collection so re-runs never resend.
//
// The email uses the facility's registered ZeptoMail template (see
// fee-reminder-email-template.html) and falls back to the built-in copy
// until the template key is saved in Netlify's environment variables.
// The push rides the same queue and sender as planner reminders
// (pushQueue + runPushSweep). The in-chat message is posted into the
// personal chat between the facility's owner account and the student,
// voiced as the facility itself.
//
// BATCH 933: the same sweep also pauses access. A student still owing a day
// after their due date has their access switched off through the same
// transaction as the admin Access switch (seat banked, counter exact,
// portal banner), stamped overdueLock on the membership so a confirmed
// payment window can bring them back on by itself. The lock runs on its own
// toggle (settings.autoLock), so a facility that silences the reminders
// still enforces its due dates.
//
// BATCH 988: two additions. The facility admin's "Run reminders now" button
// now forces a resend: every click sends the reminders out again on every
// channel, whatever reminderSends already holds, while the daily schedule
// keeps the once-per-key guard. And the day before a payment falls due the
// student gets a guaranteed 24-hour notice on email, push and chat, with
// its own key, whatever the settings say, so no due date arrives unwarned.
// ============================================================================
import { adminDb, adminRtdb } from './firebaseAdmin';
import { sendEmail } from './email';
import { nextPaymentDue, todayISO } from '../lib/paymentDates';
import { lockStudentAccessForOverdue, restartExpiredPaidCycle } from './tenantService';
import { preSeedUnread } from './chatUnreadSeed';
import {
  FeeReminderSettings,
  normalizeFeeReminderSettings,
  renderChatTemplate,
} from '../lib/feeReminders';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Today in Lagos (UTC+1 all year, no daylight saving). */
const lagosISO = (): string => new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);

/** BATCH 956: the Lagos calendar day a moment falls on, for the student's
 *  joining day. Accepts an ISO string or a Firestore timestamp; an unreadable
 *  value reads as today so a bad field can never lock anyone early. */
const lagosDayOf = (v: unknown): string => {
  const raw = v as any;
  const d = raw && typeof raw.toDate === 'function' ? raw.toDate() : new Date(String(raw ?? ''));
  const t = typeof d?.getTime === 'function' ? d.getTime() : NaN;
  return Number.isFinite(t) ? new Date(t + 60 * 60 * 1000).toISOString().slice(0, 10) : lagosISO();
};

export interface FeeReminderRunResult {
  centresChecked: number;
  centresRan: number;
  studentsChecked: number;
  reminded: number;
  emailed: number;
  pushed: number;
  chatted: number;
  /** BATCH 933: students whose access was paused for an overdue balance. */
  locked: number;
  /** BATCH 1077: fully-paid students whose period ended — the finished cycle
   *  closed and a fresh one opened the same day (balance back to the full fee). */
  cyclesRestarted: number;
  reasons: string[];
}

const money = (n: number): string => `₦${Math.round(n).toLocaleString('en-NG')}`;

/** ZeptoMail merge values + fallback copy for one student's reminder.
 *  BATCH 988: a 'due24' variant for the guaranteed 24-hour-before notice. */
function emailFor(centreName: string, studentName: string, balance: string, due: string, variant: 'normal' | 'final' | 'due24' = 'normal') {
  const final = variant === 'final';
  const due24 = variant === 'due24';
  const facility = centreName || 'your facility';
  const dueText = due || 'as soon as possible';
  const lede = final
    ? `This is a <strong>final reminder</strong> from <strong>${facility}</strong>. Your tuition balance of <strong>${balance}</strong> is due <strong>today</strong>. If your payment is not confirmed by tomorrow, your access to the app will be paused until the centre confirms your payment.`
    : due24
      ? `This is a reminder from <strong>${facility}</strong>. Your tuition balance of <strong>${balance}</strong> is due <strong>tomorrow</strong>. Kindly complete your payment today so your access is not affected.`
      : `This is a friendly reminder from <strong>${facility}</strong> about your fees. Your record shows an outstanding balance, and your next payment is due on <strong>${dueText}</strong>.`;
  const textLede = final
    ? `a FINAL reminder from ${facility}. Your tuition balance of ${balance} is due today. If your payment is not confirmed by tomorrow, your access to the app will be paused until the centre confirms your payment.`
    : due24
      ? `a reminder from ${facility}. Your tuition balance of ${balance} is due tomorrow. Kindly complete your payment today so your access is not affected.`
      : `a friendly reminder from ${facility}. Your outstanding balance is ${balance}, and your next payment is due ${dueText}.`;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment reminder from ${facility}</title></head><body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;color:#0F172A;"><div style="max-width:560px;margin:0 auto;padding:24px 16px;"><div style="background:#0F172A;border-radius:16px 16px 0 0;padding:20px 24px;"><span style="font-size:18px;font-weight:bold;color:#FFFFFF;">${facility}</span><span style="float:right;font-size:11px;letter-spacing:2px;color:#94A3B8;">PAYMENT REMINDER</span></div><div style="background:#FFFFFF;border-radius:0 0 16px 16px;padding:28px 24px;"><p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hi ${studentName},</p><p style="margin:0 0 14px;font-size:15px;line-height:1.6;">${lede}</p><div style="border:1px solid #E2E8F0;border-radius:12px;padding:14px 16px;margin:0 0 18px;"><p style="margin:0 0 10px;font-size:14px;"><strong>Outstanding balance:</strong> ${balance}</p><p style="margin:0;font-size:14px;"><strong>Next payment due:</strong> ${dueText}</p></div><p style="margin:0 0 14px;font-size:15px;line-height:1.6;">You can settle your balance by bank transfer or in cash at the centre. When you pay, submit it in the app so the centre can confirm it and update your record.</p><p style="margin:0 0 4px;font-size:13px;color:#475569;">${final ? 'If you have already paid, please disregard this final notice or reach out to us at the centre.' : 'If you have already paid, please disregard this reminder or reach out to us at the centre.'}</p></div><p style="margin:14px 4px 0;font-size:11px;color:#94A3B8;">You are receiving this email because you are enrolled at ${facility}.</p></div></body></html>`;
  const text = `Hi ${studentName}, this is ${textLede} You can settle by bank transfer or in cash at the centre. When you pay, submit it in the app so the centre can confirm it. If you have already paid, please disregard this reminder.`;
  return {
    html,
    text,
    mergeFields: {
      facility_name: facility,
      student_name: studentName,
      outstanding_balance: balance,
      next_payment_due: dueText,
      app_url: 'https://tutorialos.com/app',
    },
  };
}

/** BATCH 1053: the paid-period expiry notice. Nothing is owed, so the copy
 *  speaks about the window that ended rather than a balance. */
function expiryEmailFor(centreName: string, studentName: string, due: string) {
  const facility = centreName || 'your facility';
  const firstName = studentName.split(' ')[0] || studentName;
  const dueText = new Date(`${due}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const lede = `Your paid period at <strong>${facility}</strong> ended <strong>today</strong>. To keep your access to the app, make your next payment now; once the centre confirms it, your access continues without a break. If your payment is not confirmed by tomorrow, your access to the app will be paused.`;
  const text = `Your paid period at ${facility} ended today. To keep your access to the app, make your next payment now; once the centre confirms it, your access continues without a break. If your payment is not confirmed by tomorrow, your access to the app will be paused.\n\nPaid period ended: ${dueText}\n\nYou can settle your next payment by bank transfer or in cash at the centre. When you pay, submit it in the app so the centre can confirm it and your access continues. If you have already paid, please disregard this notice or reach out to us at the centre.`;
  const mergeFields = { student_name: firstName, facility_name: facility, due_date: dueText, outstanding_balance: 'Paid in full' };
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your paid period ended (${facility})</title></head><body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;color:#0F172A;"><div style="max-width:560px;margin:0 auto;padding:24px 16px;"><div style="background:#0F172A;border-radius:16px 16px 0 0;padding:20px 24px;"><span style="font-size:18px;font-weight:bold;color:#FFFFFF;">${facility}</span><span style="float:right;font-size:11px;letter-spacing:2px;color:#94A3B8;">PAID PERIOD ENDED</span></div><div style="background:#FFFFFF;border-radius:0 0 16px 16px;padding:28px 24px;"><p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hi ${firstName},</p><p style="margin:0 0 14px;font-size:15px;line-height:1.6;">${lede}</p><div style="border:1px solid #E2E8F0;border-radius:12px;padding:14px 16px;margin:0 0 18px;"><p style="margin:0 0 10px;font-size:14px;"><strong>Paid period ended:</strong> ${dueText}</p><p style="margin:0;font-size:14px;"><strong>Next step:</strong> make your next payment so the centre can confirm it</p></div><p style="margin:0 0 14px;font-size:15px;line-height:1.6;">You can settle your next payment by bank transfer or in cash at the centre. When you pay, submit it in the app so the centre can confirm it and your access continues.</p><p style="margin:0 0 4px;font-size:13px;color:#475569;">If you have already paid, please disregard this notice or reach out to us at the centre.</p></div><p style="margin:14px 4px 0;font-size:11px;color:#94A3B8;">You are receiving this email because you are enrolled at ${facility}.</p></div></body></html>`;
  return { html, text, mergeFields };
}

/** Find (or open) the personal chat between the facility owner and the student. */
async function ensurePersonalChat(centreId: string, adminUid: string, studentUid: string): Promise<string> {
  const pair = [adminUid, studentUid].sort();
  const chatId = `dm-${pair[0]}__${pair[1]}`;
  const ref = adminDb.collection('chatGroups').doc(chatId);
  const snap = await ref.get();
  if (!snap.exists) {
    const now = new Date().toISOString();
    await ref.set({
      kind: 'personal',
      centreId,
      crossCentre: false,
      members: pair,
      memberCentres: { [adminUid]: centreId, [studentUid]: centreId },
      access: { mode: 'none' },
      createdBy: adminUid,
      createdByRole: 'centre_admin',
      createdAt: now,
      updatedAt: now,
      active: true,
    });
  } else {
    const v = snap.data() as Record<string, any>;
    const members: string[] = Array.isArray(v.members) ? v.members.map(String) : [];
    if (!members.includes(studentUid) || !members.includes(adminUid)) {
      await ref.set(
        { members: pair, memberCentres: { ...(v.memberCentres || {}), [adminUid]: centreId, [studentUid]: centreId } },
        { merge: true },
      );
    }
  }
  return chatId;
}

/** Post one facility-voiced message into that chat, mirroring writeMessage.
 *  BATCH 999: the student is seeded before the post so the reminder shows as
 *  their unread badge even in a chat they have never opened.
 *  BATCH 1081: the admin's own badge stays read on these automated sends. */
async function postChatMessage(chatId: string, adminUid: string, facilityName: string, text: string, studentUid: string): Promise<void> {
  await preSeedUnread(chatId, [studentUid]);
  const msgRef = adminRtdb.ref(`chat/groups/${chatId}/messages`).push();
  await msgRef.set({
    uid: adminUid,
    username: facilityName || 'Facility',
    role: 'centre_admin',
    text,
    photoUrl: null,
    at: Date.now(),
    removed: null,
  });
  const metaRef = adminRtdb.ref(`chat/groups/${chatId}/meta`);
  const bumped = await metaRef.transaction((m: any) => ({ ...(m || {}), msgCount: (Number(m?.msgCount) || 0) + 1 }));
  // BATCH 1081: the reminder is the facility's automated voice, so it marks
  // the admin as read the same way writeMessage marks a sender (batch 998).
  // The admin's own badge never counts these automated sends; the student's
  // unread badge comes from the seed above and stays untouched.
  const after: any = bumped?.snapshot && typeof bumped.snapshot.val === 'function' ? bumped.snapshot.val() : null;
  if (after) {
    const readable = Math.max(0, (Number(after.msgCount) || 0) - (Number(after.pruned) || 0));
    await adminRtdb.ref(`chat/groups/${chatId}/counters/${adminUid}/lastReadCount`).set(readable);
  }
}

/** One send marker per centre, student, trigger and channel. BATCH 988: a
 *  manual run passes force, so the run-now button's every click sends again
 *  even when this key already went out once; the daily schedule stays
 *  once-per-key. */
async function markOnce(key: string, force = false): Promise<boolean> {
  const ref = adminDb.collection('reminderSends').doc(key);
  if (!force) {
    const snap = await ref.get();
    if (snap.exists) return false;
  }
  await ref.set({ createdAt: Date.now() });
  return true;
}

/** Sweep one facility. Returns how many students were reminded and by which channels. */
async function sweepCentre(centreId: string, out: FeeReminderRunResult, force = false): Promise<void> {
  const [centreSnap, settingsSnap] = await Promise.all([
    adminDb.collection('centres').doc(centreId).get(),
    adminDb.collection('centreSettings').doc(`${centreId}__global`).get(),
  ]);
  const centre = (centreSnap.data() || {}) as Record<string, any>;
  const centreName = String(centre.name || centre.centreName || 'your facility');
  const ownerUid = String(centre.ownerUid || '');
  const settings: FeeReminderSettings = normalizeFeeReminderSettings(
    (settingsSnap.data() as Record<string, any> | undefined)?.paymentReminders,
  );
  // BATCH 933: the overdue seat pause runs on its own toggle, so a facility
  // that silences the reminders still enforces its due dates.
  if (!settings.enabled && !settings.autoLock) return;
  out.centresRan += 1;

  const today = lagosISO();
  const isMonday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  const cutoffMs = Date.parse(`${today}T12:00:00Z`) + settings.daysBefore * DAY_MS;

  // One payments read per facility, grouped in memory: the student's next
  // payment due is the latest confirmed window's expiry date.
  const paySnap = await adminDb.collection('payments').where('centreId', '==', centreId).get();
  const byStudent = new Map<string, any[]>();
  paySnap.forEach((d) => {
    const v = d.data() as Record<string, any>;
    const sid = String(v.studentId || '');
    if (!sid) return;
    const list = byStudent.get(sid) || [];
    list.push(v);
    byStudent.set(sid, list);
  });

  const stuSnap = await adminDb.collection('students').where('centreId', '==', centreId).get();
  out.studentsChecked += stuSnap.size;

  for (const stu of stuSnap.docs) {
    const s = stu.data() as Record<string, any>;
    const outstanding = Number(s.outstandingBalance || 0);
    const studentUid = String(s.uid || '');
    if (!studentUid) continue;
    const studentName = String(s.name || 'there');
    const balance = money(outstanding);

    // An access-disabled student is not being chased for fees.
    try {
      const mem = await adminDb.collection('memberships').doc(`${studentUid}__${centreId}`).get();
      if (mem.exists && String((mem.data() as any)?.status || '') !== 'active') {
        // BATCH 1080: a student paused under the old code, before the restart
        // rode the pause (batch 1077), never closed their paid cycle: their
        // record sat 'fully paid' while access stayed off. The sweep meets
        // such a student here and closes the cycle with the same restart the
        // pause itself runs, so no locked student can keep a paid window that
        // already ended. Owing students keep their balance untouched.
        if (settings.autoLock && outstanding <= 0) {
          const catchupDue = nextPaymentDue(byStudent.get(stu.id) || []);
          if (catchupDue && Date.parse(`${catchupDue}T12:00:00Z`) < Date.parse(`${today}T12:00:00Z`)) {
            const catchup = await restartExpiredPaidCycle({ studentUid, centreId, actorUid: ownerUid });
            if (catchup.cycleRestarted) out.cyclesRestarted += 1;
          }
        }
        continue;
      }
    } catch { /* a missing membership row reads as active */ }

    const history = byStudent.get(stu.id) || [];
    const due = nextPaymentDue(history);

    // BATCH 1053: a fully-paid student is no longer invisible. The old
    // balance test above skipped every zero-balance student before their
    // due date was ever read, so a student who paid a window in full and
    // then stopped paying kept access forever: nothing was owed, so
    // nothing looked past due. The latest confirmed window's expiry date
    // is still on record, so the paid period itself can expire. On the
    // day it ends the student hears it once on every channel, and the
    // next day their access pauses on the same autoLock switch as fee
    // defaulters, stamped period_ended so the record reads the same way;
    // a newly confirmed window releases it through the same path.
    if (outstanding <= 0) {
      if (settings.autoLock && due) {
        const firstName = studentName.split(' ')[0] || studentName;
        if (due === today) {
          const expiryChat = `Hello ${firstName}, your paid period at ${centreName} ended today. To keep using the app, make your next payment; once the centre confirms it, your access continues without a break. If it is not confirmed by tomorrow, your access will be paused. Thank you.`;
          const expiryEmail = String(s.email || '').trim();
          if (expiryEmail && /.+@.+\..+/.test(expiryEmail)) {
            const key = `${centreId}__${studentUid}__expiry-${due}__email`;
            if (await markOnce(key, force)) {
              const built = expiryEmailFor(centreName, studentName, due);
              const sent = await sendEmail({
                to: expiryEmail,
                subject: `Your paid period ends today (${centreName})`,
                html: built.html,
                text: built.text,
                mergeFields: built.mergeFields,
                templateKey: (process.env.ZEPTOMAIL_FEE_REMINDER_TEMPLATE_KEY || '').trim(),
              });
              if (sent.delivered) out.emailed += 1;
              else out.reasons.push(`expiry email to ${studentName} failed: ${sent.error || 'no email provider is configured yet'}`);
            }
          }
          const expiryPushKey = `${centreId}__${studentUid}__expiry-${due}__push`;
          if (await markOnce(expiryPushKey, force)) {
            await adminDb.collection('pushQueue').doc(`fee-${expiryPushKey}`).set({
              kind: 'fee_period_ending',
              uid: studentUid,
              centreId,
              pushTitle: `${centreName}: paid period ends today`,
              pushBody: 'Your paid period ends today. To keep your access, make your next payment now; if it is not confirmed by tomorrow, your access will be paused.',
              sendAt: Date.now(),
              sent: false,
              attempts: 0,
            });
            out.pushed += 1;
          }
          if (ownerUid && ownerUid !== studentUid) {
            const expiryChatKey = `${centreId}__${studentUid}__expiry-${due}__chat`;
            if (await markOnce(expiryChatKey, force)) {
              try {
                const chatId = await ensurePersonalChat(centreId, ownerUid, studentUid);
                await postChatMessage(chatId, ownerUid, centreName, expiryChat, studentUid);
                out.chatted += 1;
              } catch (e: any) {
                out.reasons.push(`expiry chat to ${studentName} failed: ${e?.message || 'unknown reason'}`);
              }
            }
          }
        }
        const duePassed = Date.parse(`${due}T12:00:00Z`) < Date.parse(`${today}T12:00:00Z`);
        if (duePassed) {
          const lockRes = await lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, due, studentName, lockReason: 'period_ended' });
          // BATCH 1077: the restart rides the pause's own transaction, so it is counted from the same result.
          if (lockRes.cycleRestarted) out.cyclesRestarted += 1;
          if (lockRes.locked) {
            out.locked += 1;
            const lockKey = `${centreId}__${studentUid}__lock-${due}__expired__push`;
            if (await markOnce(lockKey, force)) {
              await adminDb.collection('pushQueue').doc(`fee-${lockKey}`).set({
                kind: 'fee_lock',
                uid: studentUid,
                centreId,
                pushTitle: `${centreName}: access paused`,
                pushBody: 'Your paid period has ended, so your access is paused. Make your next payment and ask the centre to confirm it; access comes back on by itself once it is confirmed.',
                sendAt: Date.now(),
                sent: false,
                attempts: 0,
              });
            }
          } else if (lockRes.reason && lockRes.reason !== 'already off') {
            out.reasons.push(`expiry access lock for ${studentName} skipped: ${lockRes.reason}`);
          }
        }
      }
      continue;
    }

    // BATCH 933: a day after the due date an unpaid seat pauses itself. The
    // lock runs even when reminders are off; a later confirmed payment
    // window releases it automatically (releaseOverdueLock).
    if (settings.autoLock && due && Date.parse(`${due}T12:00:00Z`) < Date.parse(`${today}T12:00:00Z`)) {
      const lockRes = await lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, due, studentName });
      if (lockRes.locked) {
        out.locked += 1;
        const lockKey = `${centreId}__${studentUid}__lock-${due}__push`;
        if (await markOnce(lockKey, force)) {
          await adminDb.collection('pushQueue').doc(`fee-${lockKey}`).set({
            kind: 'fee_lock',
            uid: studentUid,
            centreId,
            pushTitle: `${centreName}: access paused`,
            pushBody: 'Your tuition payment is past due, so your access is paused. Settle your balance and ask the centre to confirm it; access comes back on by itself once it is confirmed.',
            sendAt: Date.now(),
            sent: false,
            attempts: 0,
          });
        }
      } else if (lockRes.reason && lockRes.reason !== 'already off') {
        out.reasons.push(`access lock for ${studentName} skipped: ${lockRes.reason}`);
      }
    }

    // BATCH 956: a student with NO confirmed payment window at all is paused
    // from the day after they were added: their onboarding day itself stays
    // free. A submitted-but-unconfirmed payment does not hold this off, only
    // a confirmed window gives them a due date, and only an unpassed due date
    // keeps them in. Rides settings.autoLock like the overdue pause.
    const joinedDay = lagosDayOf((s as any).createdAt);
    if (settings.autoLock && !due && joinedDay < today) {
      const lockRes = await lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, studentName });
      if (lockRes.locked) {
        out.locked += 1;
        const lockKey = `${centreId}__${studentUid}__lock-norecord__push`;
        if (await markOnce(lockKey, force)) {
          await adminDb.collection('pushQueue').doc(`fee-${lockKey}`).set({
            kind: 'fee_lock',
            uid: studentUid,
            centreId,
            pushTitle: `${centreName}: access paused`,
            pushBody: 'Your tuition payment has not been recorded yet, so your access is paused. Please see the facility admin to record it; access comes back on by itself once it is confirmed.',
            sendAt: Date.now(),
            sent: false,
            attempts: 0,
          });
        }
      } else if (lockRes.reason && lockRes.reason !== 'already off') {
        out.reasons.push(`no-record lock for ${studentName} skipped: ${lockRes.reason}`);
      }
    }

    // BATCH 986: the final notice. The due date itself is the day before the
    // seat pause lands (the lock fires a day after the due date), so the day
    // the payment falls due the student hears it once more on every channel,
    // whatever the reminder settings say and whatever has already gone out:
    // no student is switched off without being told the day before. Its own
    // key, so an earlier reminder for the same due date never suppresses it.
    if (settings.autoLock && due === today) {
      const firstName = studentName.split(' ')[0] || studentName;
      const finalChat = `Hello ${firstName}, this is a final reminder from ${centreName}. Your tuition balance of ${balance} is due today. If your payment is not confirmed by tomorrow, your access to the app will be paused until the centre confirms your payment. Kindly complete your payment today. Thank you.`;
      const finalEmail = String(s.email || '').trim();
      if (finalEmail && /.+@.+\..+/.test(finalEmail)) {
        const key = `${centreId}__${studentUid}__final-${due}__email`;
        if (await markOnce(key, force)) {
          const built = emailFor(centreName, studentName, balance, due, 'final');
          const sent = await sendEmail({
            to: finalEmail,
            subject: `Final notice: access pauses tomorrow (${centreName})`,
            html: built.html,
            text: built.text,
            mergeFields: built.mergeFields,
            templateKey: (process.env.ZEPTOMAIL_FEE_REMINDER_TEMPLATE_KEY || '').trim(),
          });
          if (sent.delivered) out.emailed += 1;
          else out.reasons.push(`final-notice email to ${studentName} failed: ${sent.error || 'no email provider is configured yet'}`);
        }
      }
      const finalPushKey = `${centreId}__${studentUid}__final-${due}__push`;
      if (await markOnce(finalPushKey, force)) {
        await adminDb.collection('pushQueue').doc(`fee-${finalPushKey}`).set({
          kind: 'fee_final_notice',
          uid: studentUid,
          centreId,
          pushTitle: `${centreName}: final notice`,
          pushBody: `Your tuition balance of ${balance} is due today. If your payment is not confirmed by tomorrow, your access to the app will be paused until the centre confirms it.`,
          sendAt: Date.now(),
          sent: false,
          attempts: 0,
        });
        out.pushed += 1;
      }
      if (ownerUid && ownerUid !== studentUid) {
        const finalChatKey = `${centreId}__${studentUid}__final-${due}__chat`;
        if (await markOnce(finalChatKey, force)) {
          try {
            const chatId = await ensurePersonalChat(centreId, ownerUid, studentUid);
            await postChatMessage(chatId, ownerUid, centreName, finalChat, studentUid);
            out.chatted += 1;
          } catch (e: any) {
            out.reasons.push(`final-notice chat to ${studentName} failed: ${e?.message || 'unknown reason'}`);
          }
        }
      }
    }

    // BATCH 986: the same day-before notice for a student with no payment
    // record at all: they are paused the day after they were added, so their
    // joining day is their warning day. Once per student.
    if (settings.autoLock && !due && joinedDay === today) {
      const firstName = studentName.split(' ')[0] || studentName;
      const norecordChat = `Hello ${firstName}, this is a final reminder from ${centreName}. Your payment has not been recorded yet. If nothing is recorded by tomorrow, your access to the app will be paused until the centre records your payment. Please see the facility admin today. Thank you.`;
      const norecordPushKey = `${centreId}__${studentUid}__final-norecord__push`;
      if (await markOnce(norecordPushKey, force)) {
        await adminDb.collection('pushQueue').doc(`fee-${norecordPushKey}`).set({
          kind: 'fee_final_notice',
          uid: studentUid,
          centreId,
          pushTitle: `${centreName}: final notice`,
          pushBody: 'Your payment has not been recorded yet. If nothing is recorded by tomorrow, your access to the app will be paused until the centre records it.',
          sendAt: Date.now(),
          sent: false,
          attempts: 0,
        });
        out.pushed += 1;
      }
      if (ownerUid && ownerUid !== studentUid) {
        const norecordChatKey = `${centreId}__${studentUid}__final-norecord__chat`;
        if (await markOnce(norecordChatKey, force)) {
          try {
            const chatId = await ensurePersonalChat(centreId, ownerUid, studentUid);
            await postChatMessage(chatId, ownerUid, centreName, norecordChat, studentUid);
            out.chatted += 1;
          } catch (e: any) {
            out.reasons.push(`final-notice chat to ${studentName} failed: ${e?.message || 'unknown reason'}`);
          }
        }
      }
    }

    // BATCH 988: the 24-hour notice. The day before a payment falls due the
    // student hears it once more on every channel, whatever the reminder
    // settings say and whatever the window already sent: no due date arrives
    // unwarned. Its own key, so neither the window reminder nor the due-date
    // final notice suppresses it.
    if (due && Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`) === DAY_MS) {
      const firstName = studentName.split(' ')[0] || studentName;
      const due24Chat = `Hello ${firstName}, this is a reminder from ${centreName}. Your tuition balance of ${balance} is due tomorrow. Kindly complete your payment so your access is not affected. Thank you.`;
      const due24Email = String(s.email || '').trim();
      if (due24Email && /.+@.+\..+/.test(due24Email)) {
        const key = `${centreId}__${studentUid}__due24-${due}__email`;
        if (await markOnce(key, force)) {
          const built = emailFor(centreName, studentName, balance, due, 'due24');
          const sent = await sendEmail({
            to: due24Email,
            subject: `Reminder: fees due tomorrow (${centreName})`,
            html: built.html,
            text: built.text,
            mergeFields: built.mergeFields,
            templateKey: (process.env.ZEPTOMAIL_FEE_REMINDER_TEMPLATE_KEY || '').trim(),
          });
          if (sent.delivered) out.emailed += 1;
          else out.reasons.push(`due-tomorrow email to ${studentName} failed: ${sent.error || 'no email provider is configured yet'}`);
        }
      }
      const due24PushKey = `${centreId}__${studentUid}__due24-${due}__push`;
      if (await markOnce(due24PushKey, force)) {
        await adminDb.collection('pushQueue').doc(`fee-${due24PushKey}`).set({
          kind: 'fee_reminder',
          uid: studentUid,
          centreId,
          pushTitle: `${centreName}: fees due tomorrow`,
          pushBody: `Your tuition balance of ${balance} is due tomorrow. Kindly complete your payment today so your access is not affected.`,
          sendAt: Date.now(),
          sent: false,
          attempts: 0,
        });
        out.pushed += 1;
      }
      if (ownerUid && ownerUid !== studentUid) {
        const due24ChatKey = `${centreId}__${studentUid}__due24-${due}__chat`;
        if (await markOnce(due24ChatKey, force)) {
          try {
            const chatId = await ensurePersonalChat(centreId, ownerUid, studentUid);
            await postChatMessage(chatId, ownerUid, centreName, due24Chat, studentUid);
            out.chatted += 1;
          } catch (e: any) {
            out.reasons.push(`due-tomorrow chat to ${studentName} failed: ${e?.message || 'unknown reason'}`);
          }
        }
      }
    }

    const dueWithinWindow = !!due && Date.parse(`${due}T12:00:00Z`) <= cutoffMs;
    if (!dueWithinWindow && !(settings.weeklyMonday && isMonday)) continue;
    if (!settings.enabled) continue;
    out.reminded += 1;

    const dueText = due
      ? new Date(`${due}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
      : 'as soon as possible';
    const trigger = due ? `due-${due}` : `mon-${today}`;

    if (settings.channels.email) {
      const key = `${centreId}__${studentUid}__${trigger}__email`;
      if (await markOnce(key, force)) {
        const email = String(s.email || '').trim();
        if (email && /.+@.+\..+/.test(email)) {
          const built = emailFor(centreName, studentName, balance, dueText);
          const sent = await sendEmail({
            to: email,
            subject: `Payment reminder from ${centreName}`,
            html: built.html,
            text: built.text,
            mergeFields: built.mergeFields,
            templateKey: (process.env.ZEPTOMAIL_FEE_REMINDER_TEMPLATE_KEY || '').trim(),
          });
          if (sent.delivered) out.emailed += 1;
          else out.reasons.push(`email to ${studentName} failed: ${sent.error || 'no email provider is configured yet'}`);
        } else {
          out.reasons.push(`${studentName} has no email address on file, so no email reminder`);
        }
      }
    }

    if (settings.channels.push) {
      const key = `${centreId}__${studentUid}__${trigger}__push`;
      if (await markOnce(key, force)) {
        await adminDb.collection('pushQueue').doc(`fee-${key}`).set({
          kind: 'fee_reminder',
          uid: studentUid,
          centreId,
          pushTitle: `${centreName}: payment reminder`,
          pushBody: `Your tuition balance of ${balance} is due ${due ? `by ${dueText}` : 'as soon as possible'}. Kindly complete your payment.`,
          sendAt: Date.now(),
          sent: false,
          attempts: 0,
        });
        out.pushed += 1;
      }
    }

    if (settings.channels.chat && ownerUid && ownerUid !== studentUid) {
      const key = `${centreId}__${studentUid}__${trigger}__chat`;
      if (await markOnce(key, force)) {
        try {
          const chatId = await ensurePersonalChat(centreId, ownerUid, studentUid);
          const text = renderChatTemplate(settings.chatTemplate, {
            student_name: studentName.split(' ')[0] || studentName,
            facility_name: centreName,
            outstanding_balance: balance,
            next_payment_due: dueText,
          });
          if (text) {
            await postChatMessage(chatId, ownerUid, centreName, text, studentUid);
            out.chatted += 1;
          }
        } catch (e: any) {
          out.reasons.push(`chat message to ${studentName} failed: ${e?.message || 'unknown reason'}`);
        }
      }
    }
  }
}

/** Run the sweep for one facility (the run-now button) or every facility (the daily schedule).
 *  BATCH 988: force makes every send go out again on the spot, for the run-now button. */
export async function runFeeReminderSweep(opts: { centreId?: string; force?: boolean } = {}): Promise<FeeReminderRunResult> {
  const out: FeeReminderRunResult = {
    centresChecked: 0,
    centresRan: 0,
    studentsChecked: 0,
    reminded: 0,
    emailed: 0,
    pushed: 0,
    chatted: 0,
    locked: 0,
    cyclesRestarted: 0,
    reasons: [],
  };
  try {
    if (opts.centreId) {
      out.centresChecked = 1;
      await sweepCentre(opts.centreId, out, opts.force === true);
      return out;
    }
    const snap = await adminDb.collection('centres').get();
    out.centresChecked = snap.size;
    for (const doc of snap.docs) {
      try {
        await sweepCentre(doc.id, out, opts.force === true);
      } catch (e: any) {
        out.reasons.push(`facility ${doc.id} sweep failed: ${e?.message || 'unknown reason'}`);
      }
    }
  } catch (e: any) {
    out.reasons.push(`sweep failed: ${e?.message || 'unknown reason'}`);
  }
  return out;
}
