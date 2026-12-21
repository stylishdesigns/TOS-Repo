/**
 * Payment transactions. Each function is one Firestore transaction that moves
 * a payment record and the student's fees together. The database is a
 * parameter (not an import) so the same code runs against the real Admin SDK
 * in production and an in-memory fake in unit tests.
 *
 * See paymentLogic.ts for the trust model.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { resolveStudentFee, studentProgrammeSet } from '../lib/fees';
import {
  PaymentError,
  MAX_PENDING_PER_STUDENT,
  outstandingOf,
  assertCentreAccess,
  assertOwnStudentRecord,
  applyPayment,
  feeState,
  assertPending,
  assertPendingCapacity,
  type ConfirmAction,
} from './paymentLogic';

export interface PaymentCaller {
  uid: string;
  email: string;
  tos: boolean;
}

export interface PaymentActor {
  isAdminCaller: boolean;
  callerCentreId: string;
}

/** Work out whether the caller is a centre admin, and which centre they run. */
export async function loadPaymentActor(db: Firestore, caller: PaymentCaller): Promise<PaymentActor> {
  const adminSnap = await db.collection('admins').doc(caller.uid).get();
  return {
    isAdminCaller: adminSnap.exists || caller.tos === true,
    callerCentreId: adminSnap.exists
      ? String((adminSnap.data() as Record<string, unknown>).centreId || '')
      : '',
  };
}

// Platform staff without a centre of their own may act on any centre. A centre
// admin (even one who is also platform staff) is held to their own centre.
const tosOverride = (caller: PaymentCaller, actor: PaymentActor) =>
  caller.tos === true && !actor.callerCentreId;

/** BATCH 1007: the refusal both payment paths carry when the facility has no
 *  seat for the student (the user's ruling: never take a payment the
 *  facility cannot seat). */
const NO_SEAT_MESSAGE =
  'This payment cannot be recorded because there are no seats available in this facility. Get more seats first.';

/** BATCH 1007: resolve the seat gate. Production resolves the real checker
 *  lazily so the module import stays off the unit-test path (the batch 342
 *  pattern); the unit tests inject a stub through input.seatCheck instead.
 *  An unexpected failure never blocks a payment: the gate fails open. */
const resolveSeatCheck = async (
  input: { seatCheck?: (centreId: string, studentId: string) => Promise<boolean> }
): Promise<(centreId: string, studentId: string) => Promise<boolean>> =>
  input.seatCheck ??
  (async (centreId: string, studentId: string) => {
    try {
      const m = await import('./tenantService');
      return await m.studentSeatAvailable(centreId, studentId);
    } catch {
      return true;
    }
  });

const receiptNumber = () =>
  `REC-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

export interface SubmitPaymentInput {
  studentId: string;
  amount: number;
  method: 'Card' | 'Bank Transfer' | 'Cash';
  /** BATCH 120: the exam programme this payment covers, when known. */
  programmeId?: unknown;
  note?: unknown;
  evidenceUrl?: unknown;
  evidenceName?: unknown;
  /** When the payment starts covering the student (YYYY-MM-DD). */
  effectiveFrom?: unknown;
  /** When the payment window expires (YYYY-MM-DD). */
  expiresAt?: unknown;
  /**
   * BATCH 969: test seam for the post-record overdue-lock release, the same
   * seam the confirm path carries (batch 342). When set, the record path
   * calls this instead of the real lock service, so the unit tests exercise
   * the release step without the live Admin SDK. Production routes never
   * send it.
   */
  releaseLock?: (params: {
    studentUid: string;
    centreId: string;
    actorUid: string;
    actorEmail: string;
    newDue: string;
    tos: boolean;
  }) => Promise<{ restored: boolean }>;
  /**
   * BATCH 1007: test seam for the seat gate (the batch 342 pattern). When
   * set, the record and confirm paths call this instead of the real
   * checker, so the unit tests exercise the gate without the live Admin
   * SDK. Production routes never send it.
   */
  seatCheck?: (centreId: string, studentId: string) => Promise<boolean>;
}

const isISODate = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());

/**
 * Student: store a 'Pending' claim and change nothing else.
 * Admin / platform staff: record the payment and apply it to the balance now.
 */
export async function submitPayment(
  db: Firestore,
  caller: PaymentCaller,
  actor: PaymentActor,
  input: SubmitPaymentInput
) {
  const { studentId, amount, method, note, evidenceUrl, evidenceName, effectiveFrom, expiresAt } = input;
  const { isAdminCaller, callerCentreId } = actor;
  // BATCH 969: the facility the payment landed on, captured from the student
  // record inside the transaction, so the post-record release can name it.
  let recordedCentreId = '';

  // BATCH 1007: a payment the facility cannot seat is refused before it
  // lands. The admin record path seats the student at once (the restore
  // reopens their expired seat or draws one), so an empty pool would leave a
  // paid student unseated. Platform staff are exempt: the console's
  // record-payment is what tops the pool. Student-submitted claims still
  // record as Pending; the confirm gate covers them.
  if (isAdminCaller && !tosOverride(caller, actor) && callerCentreId) {
    const seatCheck = await resolveSeatCheck(input);
    if (!(await seatCheck(callerCentreId, studentId))) {
      throw new PaymentError(409, NO_SEAT_MESSAGE);
    }
  }

  const result = await db.runTransaction(async (tx) => {
    const studentRef = db.collection('students').doc(studentId);
    const studentSnap = await tx.get(studentRef);
    if (!studentSnap.exists) {
      throw new PaymentError(404, 'Student record not found');
    }
    const s = studentSnap.data() as Record<string, any>;
    const studentCentreId = typeof s.centreId === 'string' ? s.centreId : '';

    let pendingCount = 0;
    if (isAdminCaller) {
      assertCentreAccess({
        tos: tosOverride(caller, actor),
        callerCentreId,
        recordCentreId: studentCentreId,
      });
    } else {
      assertOwnStudentRecord({ callerUid: caller.uid, studentId, student: s });
      const pendingSnap = await tx.get(
        db
          .collection('payments')
          .where('studentId', '==', studentId)
          .where('status', '==', 'Pending')
          .limit(MAX_PENDING_PER_STUDENT)
      );
      pendingCount = pendingSnap.size;
    }

    // BATCH 137: the payment math runs on the fee resolved LIVE from the
    // student's programme picks (the batch 121 display rule), never the stale
    // stored copy the old save route wrote (first programme's fee only), so
    // the check here matches the balance the screens show. A student with no
    // facility on the record keeps the stored copy.
    let totalFee = typeof s.totalFee === 'number' ? s.totalFee : 0;
    if (studentCentreId) {
      const [progSnap, pkgSnap] = await Promise.all([
        db.collection('programmes').where('centreId', '==', studentCentreId).get(),
        db.collection('programmePackages').where('centreId', '==', studentCentreId).get(),
      ]);
      const centreProgrammes = progSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }));
      const centrePackages = pkgSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }));
      totalFee = resolveStudentFee(s as any, centreProgrammes as any, centrePackages as any);
    }
    const paymentId = `pay-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    // BATCH 120: a payment can carry the exam programme it covers, so a
    // deleted or archived programme takes its payments out of the balance
    // with it. The caller may name the programme; a student with exactly one
    // programme attributes itself; anything else stays unattributed and
    // counts while the receipt's programme name still matches a live pick.
    const studentPicks = studentProgrammeSet(s as any);
    const requestedProgrammeId = typeof input.programmeId === 'string' ? input.programmeId.trim() : '';
    let attributedProgrammeId = '';
    let attributedProgrammeName = '';
    if (requestedProgrammeId) {
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(requestedProgrammeId)) {
        throw new PaymentError(400, 'Invalid programmeId');
      }
      const hit = studentPicks.find((pick) => pick.programmeId === requestedProgrammeId);
      if (!hit) {
        throw new PaymentError(400, "That programme is not one of this student's registered exam programmes");
      }
      attributedProgrammeId = hit.programmeId;
      attributedProgrammeName = hit.programmeName;
    } else if (studentPicks.length === 1) {
      attributedProgrammeId = studentPicks[0].programmeId;
      attributedProgrammeName = studentPicks[0].programmeName;
    }
    const basePayment: Record<string, any> = {
      centreId: studentCentreId,
      studentId,
      studentName: typeof s.name === 'string' ? s.name : '',
      programmeName: attributedProgrammeName || (typeof s.programmeName === 'string' ? s.programmeName : ''),
      amountPaid: amount,
      totalFee,
      method,
      date: new Date().toISOString().split('T')[0],
      createdAt: Date.now(),
    };
    if (attributedProgrammeId) basePayment.programmeId = attributedProgrammeId;
    if (typeof note === 'string' && note.trim()) basePayment.note = note.trim().slice(0, 500);
    if (typeof evidenceUrl === 'string' && evidenceUrl) basePayment.evidenceUrl = evidenceUrl;
    if (typeof evidenceName === 'string' && evidenceName) basePayment.evidenceName = evidenceName.slice(0, 200);
    if (isISODate(effectiveFrom)) basePayment.effectiveFrom = effectiveFrom.trim();
    if (isISODate(expiresAt)) basePayment.expiresAt = expiresAt.trim();

    if (!isAdminCaller) {
      assertPendingCapacity(pendingCount);
      const outstanding = outstandingOf({ ...s, totalFee });
      if (amount > outstanding) {
        throw new PaymentError(
          400,
          outstanding <= 0
            ? 'You have no outstanding balance'
            : `Amount is more than your outstanding balance (${outstanding})`
        );
      }
      const paymentDoc = {
        ...basePayment,
        receiptNumber: '',
        balance: outstanding,
        status: 'Pending',
        submittedBy: 'Student',
      };
      tx.set(db.collection('payments').doc(paymentId), paymentDoc);
      tx.set(db.collection('auditLogs').doc(), {
        action: 'payment.submit',
        actorUid: caller.uid,
        actorEmail: caller.email,
        centreId: studentCentreId,
        studentId,
        paymentId,
        amountPaid: amount,
        method,
        at: new Date().toISOString(),
      });
      return { pending: true as const, payment: { id: paymentId, ...paymentDoc } };
    }

    const fees = applyPayment({ ...s, totalFee }, amount);
    const receipt = receiptNumber();
    recordedCentreId = studentCentreId;
    const paymentDoc = {
      ...basePayment,
      receiptNumber: receipt,
      balance: fees.outstandingBalance,
      status: fees.paymentStatus,
      submittedBy: 'Admin',
      confirmedBy: caller.uid,
      confirmedAt: Date.now(),
    };
    tx.set(db.collection('payments').doc(paymentId), paymentDoc);
    tx.update(studentRef, {
      // BATCH 137: the resolved fee is written back, so the stored copy the
      // payment path used to read heals itself with every recorded payment.
      totalFee,
      paidAmount: fees.paidAmount,
      outstandingBalance: fees.outstandingBalance,
      paymentStatus: fees.paymentStatus,
    });
    tx.set(db.collection('auditLogs').doc(), {
      action: 'payment.record',
      actorUid: caller.uid,
      actorEmail: caller.email,
      centreId: studentCentreId,
      studentId,
      paymentId,
      receiptNumber: receipt,
      amountPaid: amount,
      method,
      at: new Date().toISOString(),
    });
    return {
      pending: false as const,
      payment: { id: paymentId, ...paymentDoc },
      student: {
        paidAmount: fees.paidAmount,
        outstandingBalance: fees.outstandingBalance,
        paymentStatus: fees.paymentStatus,
      },
    };
  });

  // BATCH 969: the admin record path carries the same auto-restore the
  // confirm path has carried since batch 933. The fee sweep pauses a
  // student a day after their due date and stamps the lock on their
  // membership; confirming the payment that covers today switches them back
  // on by itself. Recording a payment from the Record Payment modal must do
  // the same: the moment this record lands with a window date that reaches
  // today, the overdue lock releases. A student-submitted claim still waits
  // for the confirm path, and a record with no window date leaves the lock
  // for the sweep. Best effort: a failed restore never fails the record.
  if (!result.pending && isISODate(expiresAt)) {
    try {
      const releaseOverdueLock =
        input.releaseLock ?? (await import('./tenantService')).releaseOverdueLock;
      await releaseOverdueLock({
        studentUid: studentId,
        centreId: recordedCentreId,
        actorUid: caller.uid,
        actorEmail: caller.email,
        newDue: String(expiresAt).trim(),
        tos: tosOverride(caller, actor),
      });
    } catch { /* the restore is best effort */ }
  }
  return result;
}

export interface SetFeeInput {
  studentId: string;
  totalFee: number;
}

/**
 * Admin: set the total fee a student owes. This is the only way a fee moves
 * (the admin decides what each student pays), and the server recomputes the
 * balance and status from it, so no device ever sends balance numbers.
 */
export async function setStudentFee(
  db: Firestore,
  caller: PaymentCaller,
  actor: PaymentActor,
  input: SetFeeInput
) {
  if (!actor.isAdminCaller) {
    throw new PaymentError(403, 'Only a facility admin can set the total fee');
  }
  const { studentId, totalFee } = input;

  return db.runTransaction(async (tx) => {
    const studentRef = db.collection('students').doc(studentId);
    const studentSnap = await tx.get(studentRef);
    if (!studentSnap.exists) {
      throw new PaymentError(404, 'Student record not found');
    }
    const s = studentSnap.data() as Record<string, any>;
    const studentCentreId = typeof s.centreId === 'string' ? s.centreId : '';
    assertCentreAccess({
      tos: tosOverride(caller, actor),
      callerCentreId: actor.callerCentreId,
      recordCentreId: studentCentreId,
    });

    const fees = feeState(s, totalFee);
    tx.update(studentRef, {
      totalFee: fees.totalFee,
      outstandingBalance: fees.outstandingBalance,
      paymentStatus: fees.paymentStatus,
      feeOverride: true,
      feeSetBy: caller.uid,
      feeSetAt: Date.now(),
    });
    tx.set(db.collection('auditLogs').doc(), {
      action: 'fee.set',
      actorUid: caller.uid,
      actorEmail: caller.email,
      centreId: studentCentreId,
      studentId,
      totalFee: fees.totalFee,
      previousFee: typeof s.totalFee === 'number' ? s.totalFee : 0,
      paidAmount: fees.paidAmount,
      at: new Date().toISOString(),
    });
    return { student: fees };
  });
}

export interface SyncProgrammeFeeInput {
  programmeId: string;
}

/**
 * Admin pulls every student registered on an exam programme to the
 * programme's current fee. The paid amount is preserved and balance and
 * payment status are recomputed with the same feeState rule as set-fee;
 * only students whose stored fee differs are written, so a re-run is a
 * no-op. Every fee switch lands in the audit log.
 */
export async function syncProgrammeFee(
  db: Firestore,
  caller: PaymentCaller,
  actor: PaymentActor,
  input: SyncProgrammeFeeInput
) {
  if (!actor.isAdminCaller) {
    throw new PaymentError(403, 'Only a facility admin can sync exam programme fees');
  }
  const programmeId = String(input.programmeId || '');
  if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(programmeId)) {
    throw new PaymentError(400, 'Invalid programmeId');
  }
  const progRef = db.collection('programmes').doc(programmeId);
  const progSnap = await progRef.get();
  if (!progSnap.exists) {
    throw new PaymentError(404, 'Exam programme not found');
  }
  const p = progSnap.data() as Record<string, any>;
  const progCentreId = typeof p.centreId === 'string' ? p.centreId : '';
  assertCentreAccess({
    tos: tosOverride(caller, actor),
    callerCentreId: actor.callerCentreId,
    recordCentreId: progCentreId,
  });
  const fee = Math.round(Number(p.fee));
  if (!Number.isFinite(fee) || fee <= 0) {
    throw new PaymentError(400, 'That exam programme has no fee set yet');
  }

  const stuSnap = await db.collection('students').where('centreId', '==', progCentreId).get();
  const batch = db.batch();
  let updated = 0;
  let unchanged = 0;
  const progName = String(p.name || '').trim().toLowerCase();
  stuSnap.forEach((docSnap) => {
    const s = docSnap.data() as Record<string, any>;
    const byId = String(s.programmeId || '') === programmeId;
    const byName =
      !String(s.programmeId || '') &&
      progName !== '' &&
      String(s.programmeName || '').trim().toLowerCase() === progName;
    if (!byId && !byName) return;
    if (s.feeOverride) return; // a fee the admin set for this one student stands
    const fees = feeState(s, fee);
    const previousFee = typeof s.totalFee === 'number' ? s.totalFee : 0;
    if (previousFee === fees.totalFee) {
      unchanged++;
      return;
    }
    batch.update(docSnap.ref, {
      totalFee: fees.totalFee,
      outstandingBalance: fees.outstandingBalance,
      paymentStatus: fees.paymentStatus,
    });
    batch.set(db.collection('auditLogs').doc(), {
      action: 'fee.sync',
      actorUid: caller.uid,
      actorEmail: caller.email,
      centreId: progCentreId,
      studentId: docSnap.id,
      programmeId,
      totalFee: fees.totalFee,
      previousFee,
      paidAmount: fees.paidAmount,
      at: new Date().toISOString(),
    });
    updated++;
  });
  await batch.commit();
  return { programmeId, fee, updated, unchanged };
}

export interface DecidePaymentInput {
  paymentId: string;
  action: ConfirmAction;
  reason?: unknown;
  /** Admin may set the payment window when confirming (YYYY-MM-DD). */
  effectiveFrom?: unknown;
  expiresAt?: unknown;
  /**
   * BATCH 342: test seam for the post-confirmation overdue-lock release.
   * When set, the confirm path calls this instead of the real lock service,
   * so the unit tests exercise the release step without the live Admin SDK.
   * Production routes never send it.
   */
  releaseLock?: (params: {
    studentUid: string;
    centreId: string;
    actorUid: string;
    actorEmail: string;
    newDue: string;
    tos: boolean;
  }) => Promise<{ restored: boolean }>;
  /**
   * BATCH 1007: test seam for the seat gate (the batch 342 pattern). When
   * set, the record and confirm paths call this instead of the real
   * checker, so the unit tests exercise the gate without the live Admin
   * SDK. Production routes never send it.
   */
  seatCheck?: (centreId: string, studentId: string) => Promise<boolean>;
}

/** Admin: confirm or reject a pending claim, exactly once. */
export async function decidePayment(
  db: Firestore,
  caller: PaymentCaller,
  actor: PaymentActor,
  input: DecidePaymentInput
) {
  if (!actor.isAdminCaller) {
    throw new PaymentError(403, 'Only a facility admin can confirm payments');
  }
  const { paymentId, action, reason, effectiveFrom, expiresAt } = input;
  const { callerCentreId } = actor;
  // BATCH 933: the confirm's payment window is the student's new coverage, so
  // the post-transaction step below can release a lock the daily fee sweep
  // placed for overdue payment. Captured inside the transaction because the
  // payment document is read there.
  const override = tosOverride(caller, actor);
  let confirmStudentId = '';
  let confirmCentreId = '';

  const result = await db.runTransaction(async (tx) => {
    const paymentRef = db.collection('payments').doc(paymentId);
    const paymentSnap = await tx.get(paymentRef);
    if (!paymentSnap.exists) {
      throw new PaymentError(404, 'Payment not found');
    }
    const p = paymentSnap.data() as Record<string, any>;
    assertPending(p.status);

    const studentRef = db.collection('students').doc(String(p.studentId || ''));
    const studentSnap = await tx.get(studentRef);
    if (!studentSnap.exists) {
      throw new PaymentError(404, 'Student record not found');
    }
    const s = studentSnap.data() as Record<string, any>;
    const paymentCentreId = typeof p.centreId === 'string' ? p.centreId : '';
    const studentCentreId = typeof s.centreId === 'string' ? s.centreId : '';
    confirmStudentId = String(p.studentId || '');
    confirmCentreId = studentCentreId;
    // The caller must share a centre with BOTH the payment and the student.
    assertCentreAccess({ tos: override, callerCentreId, recordCentreId: paymentCentreId });
    assertCentreAccess({ tos: override, callerCentreId, recordCentreId: studentCentreId });

    // BATCH 1007: the same gate the record path carries. A confirmed payment
    // seats the student at once, so an empty pool refuses the confirm until
    // seats exist; rejections stay allowed. Platform staff are exempt; the
    // gate fails open on error.
    if (action !== 'reject' && !override && studentCentreId) {
      const seatCheck = await resolveSeatCheck(input);
      if (!(await seatCheck(studentCentreId, String(p.studentId || '')))) {
        throw new PaymentError(409, NO_SEAT_MESSAGE);
      }
    }

    if (action === 'reject') {
      const rejection: Record<string, any> = {
        status: 'Rejected',
        rejectedBy: caller.uid,
        rejectedAt: Date.now(),
      };
      if (typeof reason === 'string' && reason.trim()) rejection.rejectionReason = reason.trim().slice(0, 500);
      tx.update(paymentRef, rejection);
      tx.set(db.collection('auditLogs').doc(), {
        action: 'payment.reject',
        actorUid: caller.uid,
        actorEmail: caller.email,
        centreId: paymentCentreId,
        studentId: p.studentId,
        paymentId,
        amountPaid: p.amountPaid,
        at: new Date().toISOString(),
      });
      return { status: 'Rejected' as const };
    }

    // BATCH 270: a confirm needs the payment window the admin sets in the
    // Review modal - the start and the due date the payment covers. The
    // client disables Confirm until both dates are picked; the server
    // enforces the same rule, so a hand-built API call cannot confirm a
    // claim with no window. A reject stays possible without dates.
    if (!isISODate(effectiveFrom) || !isISODate(expiresAt)) {
      throw new PaymentError(400, 'Set the payment window (start and due dates) before confirming.');
    }

    // Confirm: the amount comes from the stored claim, never from the request.
    const amount = typeof p.amountPaid === 'number' ? p.amountPaid : 0;
    if (!(amount > 0)) {
      throw new PaymentError(409, 'This payment has no valid amount. Reject it instead.');
    }
    // BATCH 137: the stored claim amount is applied against the fee resolved
    // LIVE from the student's programme picks, the same rule the record path
    // follows, so a claim confirmed after the facility fixes its programmes
    // lands on the balance the screens show.
    let liveFee = typeof s.totalFee === 'number' ? s.totalFee : 0;
    if (studentCentreId) {
      const [progSnap, pkgSnap] = await Promise.all([
        db.collection('programmes').where('centreId', '==', studentCentreId).get(),
        db.collection('programmePackages').where('centreId', '==', studentCentreId).get(),
      ]);
      const centreProgrammes = progSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }));
      const centrePackages = pkgSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }));
      liveFee = resolveStudentFee(s as any, centreProgrammes as any, centrePackages as any);
    }
    let fees;
    try {
      fees = applyPayment({ ...s, totalFee: liveFee }, amount);
    } catch (e) {
      if (e instanceof PaymentError) {
        throw new PaymentError(409, `${e.message}. Reject this payment and ask the student to resubmit.`);
      }
      throw e;
    }
    const receipt = receiptNumber();
    const confirmUpdate: Record<string, any> = {
      status: fees.paymentStatus,
      balance: fees.outstandingBalance,
      receiptNumber: receipt,
      confirmedBy: caller.uid,
      confirmedAt: Date.now(),
    };
    if (isISODate(effectiveFrom)) confirmUpdate.effectiveFrom = effectiveFrom.trim();
    if (isISODate(expiresAt)) confirmUpdate.expiresAt = expiresAt.trim();
    tx.update(paymentRef, confirmUpdate);
    tx.update(studentRef, {
      totalFee: liveFee,
      paidAmount: fees.paidAmount,
      outstandingBalance: fees.outstandingBalance,
      paymentStatus: fees.paymentStatus,
    });
    tx.set(db.collection('auditLogs').doc(), {
      action: 'payment.confirm',
      actorUid: caller.uid,
      actorEmail: caller.email,
      centreId: paymentCentreId,
      studentId: p.studentId,
      paymentId,
      receiptNumber: receipt,
      amountPaid: amount,
      at: new Date().toISOString(),
    });
    return {
      status: fees.paymentStatus,
      receiptNumber: receipt,
      student: {
        paidAmount: fees.paidAmount,
        outstandingBalance: fees.outstandingBalance,
        paymentStatus: fees.paymentStatus,
      },
    };
  });

  // BATCH 933: the confirmed window is the student's coverage, so a seat the
  // daily fee sweep locked for overdue payment comes back on its own the
  // moment this confirmation lands. Best effort: a failed restore never
  // fails the confirm; the lock stays and the sweep or the admin can act.
  if (action !== 'reject' && confirmStudentId && confirmCentreId) {
    try {
      // Imported lazily: the unit tests run this service against an in-memory
      // Firestore, and the lock's own module pulls the real Admin SDK.
      // BATCH 342: the tests inject a stub through input.releaseLock;
      // production keeps the lazy real-SDK import.
      const releaseOverdueLock =
        input.releaseLock ?? (await import('./tenantService')).releaseOverdueLock;
      const release = await releaseOverdueLock({
        studentUid: confirmStudentId,
        centreId: confirmCentreId,
        actorUid: caller.uid,
        actorEmail: caller.email,
        newDue: String(expiresAt || '').trim(),
        tos: override,
      });
      if (release.restored) (result as Record<string, unknown>).accessRestored = true;
    } catch { /* the restore is best effort */ }
  }
  return result;
}
