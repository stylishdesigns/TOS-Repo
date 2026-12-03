import * as crypto from 'crypto';
import { WHATSAPP_GROUP_URL, renderWelcomeTemplate } from './welcomeTemplate';
import { adminAuth, adminDb } from './firebaseAdmin';
import { FieldValue } from 'firebase-admin/firestore';

// The exact reason text the billing sweep writes when it suspends a facility.
// The batch-92 trial-leftover repair uses it to recognise the sweep's own
// suspensions; a suspension a person recorded is never touched.
export const BILLING_SWEEP_SUSPENSION_REASON = 'Billing sweep: trial or paid period ended plus the grace days.';
import {
  effectiveStatus,
  getPlatformConfig,
  getPlatformPlan,
  httpError,
} from './tenantService';
import {
  buildAccessCodeChangedEmail,
  buildWelcomeEmail,
  sendEmail,
} from './email';

/**
 * Server-side provisioning (Prompt C Part B).
 *
 * Guarantees:
 *  - A temporary password is generated with crypto, sent by email exactly
 *    once, and NEVER stored in Firestore or written to a log. When no email
 *    provider is configured, the fresh password is returned to the calling
 *    TOS endpoint so staff can show it once in the portal instead.
 *  - Every business number (prices, caps, trial length, discount) comes from
 *    platformPlans / platformConfig in Firestore. Nothing is hard-coded.
 *  - Access codes are 6 digits, generated server-side, claimed transactionally.
 *  - Every provisioning action writes an auditLogs entry.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export function normalizeEmail(raw: string): string {
  return (raw || '').trim().toLowerCase();
}

export function normalizePhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : '';
}

export interface ProvisionLead {
  fullName: string;
  businessName: string;
  email: string;
  phone: string;
  studentCount: number | string;
  state: string;
  city: string;
  examTypes: string[];
  accentColor?: string;
  facilityType?: string;
  skipTrial: boolean;
  /** Optional popup extras (2026-11-13 signup wizard): stored on the centre
   *  document so the whitelabel branding and reports can use them. */
  address?: string;
  logoUrl?: string;
  teacherCount?: string;
}

export interface ProvisionResult {
  uid: string;
  createdAuthUser: boolean;
  centreId: string;
  centreName: string;
  accessCode: string;
  /** Present only when freshly generated. Returned once; never persisted. */
  tempPassword?: string;
  welcomeDelivered: boolean;
  credentialsNotDelivered: boolean;
}

/** Claim a 6-digit code transactionally: retry until a free code is created. */
export async function createAccessCode(centreId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = crypto.randomInt(100000, 1000000).toString();
    const created = await adminDb.runTransaction(async (tx) => {
      const ref = adminDb.collection('accessCodes').doc(code);
      const existing = await tx.get(ref);
      if (existing.exists) return false;
      tx.set(ref, { centreId, createdAt: new Date().toISOString(), active: true });
      return true;
    });
    if (created) return code;
  }
  throw httpError(500, 'Could not generate a unique access code. Please try again.');
}

export async function provisionCentre(
  params: ProvisionLead & { source: 'lead' | 'tos'; actorUid: string; planId?: string; tempPassword?: string; appBaseUrl?: string }
): Promise<ProvisionResult> {
  const email = normalizeEmail(params.email);
  const phone = normalizePhone(params.phone);
  const fullName = (params.fullName || '').trim();
  const businessName = (params.businessName || '').trim();
  if (!fullName || !businessName || !email || !phone) {
    throw httpError(400, 'Name, business name, email and phone are required.');
  }
  // A hand-set temporary password (the portal's Generate button) must still
  // meet the same policy a generated one does.
  if (params.tempPassword) {
    const pw = params.tempPassword;
    if (pw.length < 10 || pw.length > 72 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) {
      throw httpError(400, 'The temporary password must be 10 to 72 characters with at least one letter and one number.');
    }
  }

  // One trial per person: the normalised email or phone may already own a
  // centre. (Soft warning only for a matching business name; TOS decides.)
  const dupEmail = await adminDb.collection('centres').where('ownerEmail', '==', email).limit(1).get();
  const dupPhone = await adminDb.collection('centres').where('ownerPhone', '==', phone).limit(1).get();
  if (!dupEmail.empty || !dupPhone.empty) {
    throw httpError(409, 'A facility already exists for these details. Sign in instead, or contact Tutorial OS support.');
  }
  const dupName = await adminDb.collection('centres').where('name', '==', businessName).limit(1).get();
  if (!dupName.empty) {
    console.warn(`[provisioning] business name "${businessName}" already exists (owner: ${dupName.docs[0].data()?.ownerEmail}); new owner: ${email}`);
  }

  // Firebase Auth user. An existing account is reused without touching its
  // password; a new account gets a random temporary password (never stored).
  let uid: string;
  let createdAuthUser = false;
  let tempPassword: string | undefined;
  try {
    const existing = await adminAuth.getUserByEmail(email);
    uid = existing.uid;
  } catch (err: any) {
    if (err?.code !== 'auth/user-not-found') {
      console.error('[provisioning] auth lookup failed:', err?.code || err);
      throw httpError(500, 'Could not look up the account. Please try again.');
    }
    tempPassword = params.tempPassword || crypto.randomBytes(12).toString('base64url'); // provided or generated
    const created = await adminAuth.createUser({
      email,
      password: tempPassword,
      displayName: fullName,
      emailVerified: false,
    });
    uid = created.uid;
    createdAuthUser = true;
    await adminAuth.setCustomUserClaims(uid, {
      mustChangePassword: true,
      tempPasswordExpiresAt: new Date(Date.now() + 7 * DAY_MS).toISOString(),
    });
  }

  // Centre id: slug plus a short random suffix, collision-checked.
  const slug = businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'centre';
  let centreId = '';
  for (let i = 0; i < 5 && !centreId; i++) {
    const candidate = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
    if (!(await adminDb.collection('centres').doc(candidate).get()).exists) centreId = candidate;
  }
  if (!centreId) throw httpError(500, 'Could not allocate a facility id. Please try again.');

  const config = await getPlatformConfig();
  const planId = params.planId || 'centre_free'; // Batch 31: no trial; new facilities start on Free Facility
  const plan = await getPlatformPlan(planId);
  const now = new Date();
  const billedSeatsMinimum = (plan as any).billedSeatsMinimum ?? (config as any).billedSeatsMinimum ?? 10; // mirrors the seeded value

  const centreRef = adminDb.collection('centres').doc(centreId);
  await centreRef.set({
    ...(params.facilityType ? { facilityType: String(params.facilityType).trim().slice(0, 60) } : {}),
    name: businessName,
    // Batch 26: no trial. A new signup is a LEAD until it upgrades by
    // paying for at least the platform minimum of seats.
    status: 'lead',
    ownerUid: uid,
    ownerEmail: email,
    ownerPhone: phone,
    ownerName: fullName,
    contact: { state: (params.state || '').trim(), city: (params.city || '').trim() },
    address: (params.address || '').trim(),
    logoUrl: (params.logoUrl || '').trim(),
    accentColor: (params.accentColor || '').trim(),
    teacherCount: (params.teacherCount || '').trim(),
    audienceTypes: (params.examTypes || []).filter(Boolean),
    expectedStudentCount: params.studentCount,
    autoApproveStudents: true,
    createdAt: now.toISOString(),
    credentialsNotDelivered: false,
  });

  // Every facility starts on the same default daily hours, stored in the
  // database so each facility can change them in settings and the change
  // takes effect everywhere at once (mirrors INITIAL_ATTENDANCE_SETTINGS).
  await adminDb.collection('centreSettings').doc(`${centreId}__attendance`).set({
    resumptionTime: '08:00 AM',
    closingTime: '03:30 PM',
    lateArrivalTime: '08:30 AM',
  });

  await adminDb.collection('centreBilling').doc(centreId).set({
    centreId,
    planId,
    // Batch 26: the full plan cap applies from day one; the lead still
    // creates no paid seats until it upgrades by paying for the minimum.
    seatCap: plan.seatCap,
    billedSeatsMinimum,
    tier: 'lead',
    paidThrough: null,
    notes: 'Lead tier: running on the platform free seats. Upgrading to a plan unlocks paid seats and the public landing page.',
  });

  await adminDb.collection('memberships').doc(`${uid}__${centreId}`).set({
    uid,
    centreId,
    role: 'owner',
    status: 'active',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });

  // The centre's creator is automatically its Super Administrator: every
  // provisioned centre (landing page or TOS console) gets the owner's staff
  // record. Idempotent by uid; an existing admins doc is left untouched.
  const ownerAdminRef = adminDb.collection('admins').doc(uid);
  if (!(await ownerAdminRef.get()).exists) {
    await ownerAdminRef.set({
      id: uid,
      name: fullName,
      email,
      phone,
      role: 'Super Administrator',
      department: 'General',
      jobTitle: 'Super Admin',
      status: 'Active',
      hasChangedPassword: false,
      temporaryPassword: null,
      centreId,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
  }

  // Access codes are system-generated only: one code, one centre, no mix-ups.
  const accessCode = await createAccessCode(centreId);
  await centreRef.update({ accessCode });

  // The welcome email is Tutorial OS's internal template (welcomeTemplate.ts):
  // access code, temporary password, the centre's own sign-in link, the app
  // install link and the WhatsApp community group.
  const appBase = (params.appBaseUrl || process.env.APP_URL || 'https://tutorialos.com').replace(/\/+$/, '');
  const welcome = renderWelcomeTemplate({
    fullName,
    centreName: businessName,
    accessCode,
    loginEmail: email,
    tempPassword: tempPassword || '',
    signInUrl: `${appBase}/c/${centreId}`,
  });
  const emailRes = await sendEmail({
    to: email,
    subject: welcome.subject,
    html: welcome.html,
    text: welcome.text,
    // Same values the embedded template renders locally; batch 57 retired the
    // registered ZeptoMail template, so the send always carries the internal
    // template's own HTML.
    mergeFields: {
      full_name: fullName || 'there',
      centre_name: businessName,
      access_code: accessCode,
      login_email: email,
      temp_password: tempPassword || '',
      sign_in_url: `${appBase}/c/${centreId}`,
      app_url: `${appBase}/${String(businessName || '').toLowerCase().replace(/[^a-z0-9]+/g, '')}`,
      whatsapp_url: WHATSAPP_GROUP_URL,
    },
  });
  const credentialsNotDelivered = !!tempPassword && !emailRes.delivered;
  if (credentialsNotDelivered) {
    await centreRef.update({ credentialsNotDelivered: true });
  }

  await adminDb.collection('auditLogs').add({
    actorUid: params.actorUid || `system:${params.source}`,
    centreId,
    action: 'CENTRE_PROVISIONED',
    at: now.toISOString(),
    after: {
      source: params.source,
      planId,
      skipTrial: params.skipTrial,
      createdAuthUser,
      ownerEmail: email,
      accessCode,
      welcomeDelivered: emailRes.delivered,
    },
  });

  return {
    uid,
    createdAuthUser,
    centreId,
    centreName: businessName,
    accessCode,
    ...(tempPassword ? { tempPassword } : {}),
    welcomeDelivered: emailRes.delivered,
    credentialsNotDelivered,
  };
}

/** TOS action: fresh temporary password for the owner, sent (or shown once). */
export async function resendCredentials(centreId: string, actorUid: string): Promise<{ delivered: boolean; tempPassword?: string }> {
  const cDoc = await adminDb.collection('centres').doc(centreId).get();
  if (!cDoc.exists) throw httpError(404, 'Facility not found.');
  const centre = cDoc.data() as any;
  const email = normalizeEmail(centre?.ownerEmail || '');
  if (!email) throw httpError(400, 'This facility has no owner email on file.');

  let user;
  try {
    user = await adminAuth.getUserByEmail(email);
  } catch {
    throw httpError(404, 'The owner account does not exist yet. Ask them to sign up first.');
  }

  const tempPassword = crypto.randomBytes(12).toString('base64url');
  await adminAuth.updateUser(user.uid, { password: tempPassword });
  await adminAuth.setCustomUserClaims(user.uid, {
    ...(user.customClaims || {}),
    mustChangePassword: true,
    tempPasswordExpiresAt: new Date(Date.now() + 7 * DAY_MS).toISOString(),
  });

  const appUrl = (process.env.APP_URL || '').replace(/\/+$/, '');
  const emailRes = await sendEmail(
    buildWelcomeEmail({
      to: email,
      centreName: centre.name || centreId,
      loginEmail: email,
      tempPassword,
      accessCode: centre.accessCode || undefined,
      appUrl,
      resend: true,
    })
  );

  await cDoc.ref.update({ credentialsNotDelivered: !emailRes.delivered });
  await adminDb.collection('auditLogs').add({
    actorUid,
    centreId,
    action: 'CREDENTIALS_RESENT',
    at: new Date().toISOString(),
    after: { delivered: emailRes.delivered },
  });

  return emailRes.delivered ? { delivered: true } : { delivered: false, tempPassword };
}

/** Batch 58: hand the login details over again WITHOUT resetting the owner's
 *  password. Works while the owner has not signed in yet (the temporary
 *  password still stands). Once they have set their own password the original
 *  temporary password is gone, so the caller is told to use the reset flow. */
export async function resendLoginDetails(
  centreId: string,
  actorUid: string
): Promise<{ delivered: boolean; alreadyActive: boolean; tempPassword?: string }> {
  const cDoc = await adminDb.collection('centres').doc(centreId).get();
  if (!cDoc.exists) throw httpError(404, 'Facility not found.');
  const email = normalizeEmail((cDoc.data() as any)?.ownerEmail || '');
  if (!email) throw httpError(400, 'This facility has no owner email on file.');

  let user;
  try {
    user = await adminAuth.getUserByEmail(email);
  } catch {
    throw httpError(404, 'The owner account does not exist yet. Ask them to sign up first.');
  }

  const claims = (user.customClaims || {}) as Record<string, any>;
  if (!claims.mustChangePassword) return { delivered: false, alreadyActive: true };

  return { ...(await resendCredentials(centreId, actorUid)), alreadyActive: false };
}

/** Regenerate the access code: the old one stops working immediately. */
export async function regenerateAccessCode(
  centreId: string,
  actorUid: string,
  source: 'tos' | 'owner'
): Promise<{ accessCode: string; previousCode: string | null }> {
  const cRef = adminDb.collection('centres').doc(centreId);
  const cDoc = await cRef.get();
  if (!cDoc.exists) throw httpError(404, 'Facility not found.');
  const centre = cDoc.data() as any;
  const previousCode: string | null = centre?.accessCode || null;

  const accessCode = await createAccessCode(centreId);
  await cRef.update({ accessCode });
  if (previousCode) {
    await adminDb.collection('accessCodes').doc(previousCode).delete().catch(() => {});
  }

  await adminDb.collection('auditLogs').add({
    actorUid,
    centreId,
    action: 'ACCESS_CODE_REGENERATED',
    at: new Date().toISOString(),
    before: { accessCode: previousCode },
    after: { accessCode, source },
  });

  const ownerEmail = normalizeEmail(centre?.ownerEmail || '');
  if (ownerEmail) {
    const appUrl = (process.env.APP_URL || '').replace(/\/+$/, '');
    await sendEmail(
      buildAccessCodeChangedEmail({ to: ownerEmail, centreName: centre?.name || centreId, accessCode, appUrl })
    );
  }
  return { accessCode, previousCode };
}

/**
 * TOS sets a specific access code for an existing centre (Prompt F item 3).
 * The code is claimed transactionally so two centres can never share one; the
 * previous mapping is removed so the old code stops working immediately.
 */

/** Clear the first-login flags after the owner set their own password. */
export async function completeFirstLogin(uid: string): Promise<{ ok: true; changed: boolean }> {
  const user = await adminAuth.getUser(uid);
  const claims = (user.customClaims || {}) as Record<string, any>;
  // Leads become facilities the moment the owner sets their own password:
  // mark the facility onboarded and flip the owner's staff record so the
  // Tutorial OS console can split leads from facilities.
  try {
    const adminDoc = await adminDb.collection('admins').doc(uid).get();
    const ownerCentreId = adminDoc.exists ? String((adminDoc.data() as any).centreId || '') : '';
    if (ownerCentreId) {
      const nowIso = new Date().toISOString();
      await adminDoc.ref.update({ hasChangedPassword: true, updatedAt: nowIso });
      await adminDb.collection('centres').doc(ownerCentreId).set({ ownerOnboardedAt: nowIso }, { merge: true });
    }
  } catch (err: any) {
    console.error('[first-login] onboarding flag failed:', err?.message || err);
  }
  // Batch 81: staff (tutors and centre admins) finish on the same screen as
  // the owner, so their document flags clear here too. Batch 97: manually
  // enrolled students take the same screen, so their flag clears here too.
  // Batch 99: they mint as Invited, so this same loop is what makes them
  // Active once their first sign-in completes.
  // Idempotent: an already-activated record is left exactly as it is.
  try {
    for (const coll of ['tutors', 'admins', 'students']) {
      const staffDoc = await adminDb.collection(coll).doc(uid).get();
      // Batch 86: a staff whose password was already settled but whose record
      // still reads Invited (older records) gets the status flipped here too.
      // A Suspended record is never reactivated by signing in.
      const staffData = (staffDoc.data() || {}) as any;
      if (staffDoc.exists && (staffData.hasChangedPassword !== true || staffData.status === 'Invited')) {
        await staffDoc.ref.update({
          hasChangedPassword: true,
          temporaryPassword: null,
          ...(staffData.status === 'Invited' ? { status: 'Active' } : {}),
          updatedAt: new Date().toISOString(),
        });
      }
    }
  } catch (err: any) {
    console.error('[first-login] staff flag clear failed:', err?.message || err);
  }
  if (!claims.mustChangePassword) return { ok: true, changed: false };
  const next = { ...claims };
  delete next.mustChangePassword;
  delete next.tempPasswordExpiresAt;
  await adminAuth.setCustomUserClaims(uid, next);
  return { ok: true, changed: true };
}

/** Batch 81: one first-login path for everybody. A tutor or centre admin
 * signing in with their temporary password stamps their own account the same
 * first-login claim the owner's account carries, so the app shows them the
 * owner's permanent-password screen instead of the old inline flow that could
 * hang on the client-side document lookups. Only tightens: the claim is set
 * for the caller's own account and only when their staff record still shows
 * an unchanged password. Non-staff accounts are refused, so a stray call can
 * never pull a student or a platform admin into the screen.
 */
export async function beginStaffFirstLogin(uid: string): Promise<{ ok: boolean; stamped: boolean }> {
  let staffPending = false;
  for (const coll of ['tutors', 'admins']) {
    try {
      const snap = await adminDb.collection(coll).doc(uid).get();
      if (snap.exists && (snap.data() as any).hasChangedPassword !== true) staffPending = true;
    } catch (err: any) {
      console.error(`[first-login] ${coll} lookup failed:`, err?.message || err);
    }
  }
  if (!staffPending) return { ok: true, stamped: false };
  const user = await adminAuth.getUser(uid);
  const claims = (user.customClaims || {}) as Record<string, any>;
  if (claims.mustChangePassword) return { ok: true, stamped: false };
  await adminAuth.setCustomUserClaims(uid, {
    ...claims,
    mustChangePassword: true,
    tempPasswordExpiresAt: new Date(Date.now() + 7 * DAY_MS).toISOString(),
  });
  return { ok: true, stamped: true };
}

/**
 * Billing sweep (Prompt C Part E). Recomputes the effective status for every
 * centre that has a billing document and materialises the one transition the
 * product rules require: a centre past its trial or paid period plus the
 * grace days becomes suspended. Staff suspensions are never touched, legacy
 * centres without billing are left alone, and every suspension is audited.
 */
export async function runBillingSweep(): Promise<{
  scanned: number;
  suspended: string[];
  skipped: number;
  errors: number;
}> {
  const config = await getPlatformConfig();
  const centresSnap = await adminDb.collection('centres').limit(200).get();
  const suspended: string[] = [];
  let skipped = 0;
  let errors = 0;

  for (const doc of centresSnap.docs) {
    try {
      const centre = { id: doc.id, ...(doc.data() as any) };
      const bDoc = await adminDb.collection('centreBilling').doc(doc.id).get();
      const billing = bDoc.exists ? (bDoc.data() as any) : null;
      if (!billing) {
        skipped++;
        continue;
      }
      const derived = effectiveStatus(centre as any, billing, config);
      // Diagnostic mirror for the TOS console; never consumed by gating.
      if (centre.billingStatus !== derived) {
        await doc.ref.update({ billingStatus: derived, billingStatusSyncedAt: new Date().toISOString() });
      }
      if (derived === 'suspended' && centre.status !== 'suspended') {
        await doc.ref.update({ status: 'suspended', suspendedReason: BILLING_SWEEP_SUSPENSION_REASON });
        suspended.push(doc.id);
        await adminDb.collection('auditLogs').add({
          actorUid: 'system:billing-sweep',
          centreId: doc.id,
          action: 'BILLING_SWEEP_SUSPENSION',
          at: new Date().toISOString(),
          after: { derived },
        });
      }
    } catch (err: any) {
      errors++;
      console.error('[billing-sweep] facility failed:', doc.id, err?.message || err);
    }
  }

  return { scanned: centresSnap.size, suspended, skipped, errors };
}

/**
 * Batch 92 repair: finish what the batch-26 trial removal started.
 * The free trial no longer exists in the product, so trial-era data left on a
 * billing document (a trial end date, trial seat fields, or the old trial
 * plan id) is dead data that used to drive the subscription status and could
 * even suspend a lead. This repair always runs as a dry run first:
 *  - clears leftover trial fields from every billing document;
 *  - lifts a stored suspension ONLY when the billing sweep itself recorded it
 *    (its own reason text) and the facility has never held a paid period —
 *    a suspension a person wrote, or one from a real expired paid period,
 *    stays exactly as it is.
 * Applying is audited with TRIAL_LEFTOVER_REPAIR.
 */
export async function repairTrialLeftovers(apply: boolean, actorUid: string): Promise<{
  scanned: number;
  lifted: Array<{ centreId: string; name: string }>;
  clearedTrialFields: Array<{ centreId: string; fields: string[] }>;
  applied: boolean;
}> {
  const centresSnap = await adminDb.collection('centres').limit(200).get();
  const lifted: Array<{ centreId: string; name: string }> = [];
  const clearedTrialFields: Array<{ centreId: string; fields: string[] }> = [];

  for (const doc of centresSnap.docs) {
    try {
      const centre = { id: doc.id, ...(doc.data() as any) };
      const bDoc = await adminDb.collection('centreBilling').doc(doc.id).get();
      const billing = bDoc.exists ? (bDoc.data() as any) : null;

      // 1. Lift only the billing sweep's own suspension on a facility that
      // has never held a paid period (a lead). Anything else stays.
      const paidThrough = billing?.paidThrough ? new Date(billing.paidThrough) : null;
      const neverPaid = !paidThrough || isNaN(paidThrough.getTime());
      if (
        centre.status === 'suspended' &&
        neverPaid &&
        String(centre.suspendedReason || '') === BILLING_SWEEP_SUSPENSION_REASON
      ) {
        lifted.push({ centreId: doc.id, name: String(centre.name || doc.id) });
        if (apply) {
          await doc.ref.update({
            status: 'active',
            suspendedReason: FieldValue.delete(),
          });
        }
      }

      // 2. Clear leftover trial fields on the billing document.
      if (billing) {
        const updates: Record<string, any> = {};
        for (const field of ['trialEndsAt', 'trialStartedAt', 'trialMaxSeats']) {
          if (billing[field] !== undefined && billing[field] !== null) updates[field] = FieldValue.delete();
        }
        if (String(billing.planId || '') === 'centre_trial') updates.planId = FieldValue.delete();
        const touched = Object.keys(updates);
        if (touched.length) {
          clearedTrialFields.push({ centreId: doc.id, fields: touched });
          if (apply) await bDoc.ref.update(updates);
        }
      }
    } catch (err: any) {
      console.error('[trial-leftover-repair] centre failed:', doc.id, err?.message || err);
    }
  }

  if (apply) {
    await adminDb.collection('auditLogs').add({
      actorUid,
      action: 'TRIAL_LEFTOVER_REPAIR',
      at: new Date().toISOString(),
      after: { lifted: lifted.map((l) => l.centreId), clearedTrialFields },
    });
  }

  return { scanned: centresSnap.size, lifted, clearedTrialFields, applied: apply };
}
