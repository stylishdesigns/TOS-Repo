import express from 'express';
import { createHash } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from './firebaseAdmin';
import { Caller, httpError, requireMembership } from './tenantService';
import { sendAtMs, runPushSweep, sendPushNow } from './pushSender';
import { runCheckInReminderSweep } from './checkInReminders';
import { runSeatDaysSweep } from './seatDaysSweep';
import { sendEmail, emailProviderConfigured, WRAP } from './email';

// ============================================================================
// In-app notifications for the student portal.
//
// Every notification lives in the Firestore `notifications` collection:
//   { centreId, type, title, body, subjects?, audienceUid?, createdAt }
//   type: 'class' | 'material' | 'mock' | 'leaderboard' | 'welcome'
//   subjects: delivered only to students taking those subjects (empty = all)
//   audienceUid: delivered only to that one student (welcome notes)
// Each student's read position lives in `notificationReads/{centreId}__{uid}`.
// Writes go through the server only; the client just reads and marks read.
// ============================================================================

const STAFF_ROLES = ['owner', 'admin', 'tutor'];

function getCaller(req: express.Request): Caller {
  const caller = (req as any).caller as Caller | undefined;
  if (!caller) throw httpError(401, 'Unauthorized');
  return caller;
}

function cleanStr(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max);
}

// Member record timestamps reach here in several shapes: a plain ms number,
// an ISO string (provisioning writes), or a Firestore Timestamp. Turn any of
// them into milliseconds so the join-time comparisons are uniform.
function toMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isFinite(t) ? t : 0;
  }
  const v = value as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6);
  return 0;
}

function errStatus(e: unknown): number {
  const anyE = e as { status?: number; code?: number };
  return Number(anyE?.status || anyE?.code) || 500;
}

export async function pushNotification(input: {
  centreId: string;
  type: string;
  title: string;
  body: string;
  subjects?: string[];
  /** Programme-scoped delivery (broadcasts): students of other programmes never see it. */
  programmes?: string[];
  audienceUid?: string;
  /** Batch 266: the tutor the exam is attached to. An assessment (mock-type)
   *  notification shows in the staff feed only to this tutor. */
  tutorUid?: string;
  tutorId?: string;
}): Promise<void> {
  const doc: Record<string, unknown> = {
    centreId: cleanStr(input.centreId, 120),
    type: cleanStr(input.type, 20),
    title: cleanStr(input.title, 120),
    body: cleanStr(input.body, 400),
    createdAt: Date.now(),
  };
  const subjects = (input.subjects || []).map((s) => cleanStr(s, 60)).filter(Boolean);
  if (subjects.length) doc.subjects = subjects;
  const programmes = (input.programmes || []).map((x) => cleanStr(x, 120)).filter(Boolean);
  if (programmes.length) doc.programmes = programmes;
  if (input.audienceUid) doc.audienceUid = cleanStr(input.audienceUid, 128);
  // Batch 266: carry the attached tutor so the staff feed can gate the copy.
  const tutorUid = cleanStr(input.tutorUid, 128);
  if (tutorUid) doc.tutorUid = tutorUid;
  const tutorId = cleanStr(input.tutorId, 128);
  if (tutorId) doc.tutorId = tutorId;
  await adminDb.collection('notifications').add(doc);
}

async function getStudentDoc(uid: string) {
  const snap = await adminDb.collection('students').where('uid', '==', uid).limit(1).get();
  return snap.empty ? null : snap.docs[0];
}

function subjectsInclude(studentSubjects: unknown, needed: string[]): boolean {
  const mine = Array.isArray(studentSubjects)
    ? studentSubjects.map((s: unknown) => String(s).trim().toLowerCase())
    : [];
  if (!needed.length) return true;
  return needed.some((s) => mine.includes(s.trim().toLowerCase()));
}

export function registerNotificationRoutes(app: express.Express): void {
  // Staff (owner/admin/tutor) publish a notification for their centre.
  app.post('/api/notifications/push', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(req.body?.centreId, 120);
      if (!centreId) return res.status(400).json({ error: 'A facility id is required.' });
      const membership = await requireMembership(caller, centreId);
      const role = String((membership as any)?.role || '');
      if (!caller.tos && !STAFF_ROLES.includes(role)) {
        return res.status(403).json({ error: 'Only facility staff can send notifications.' });
      }
      const type = cleanStr(req.body?.type, 20);
      if (!['class', 'material', 'mock', 'leaderboard', 'welcome'].includes(type)) {
        return res.status(400).json({ error: 'Unknown notification type.' });
      }
      const title = cleanStr(req.body?.title, 120);
      const body = cleanStr(req.body?.body, 400);
      if (!title || !body) return res.status(400).json({ error: 'A title and body are required.' });
      await pushNotification({
        centreId, type, title, body,
        subjects: Array.isArray(req.body?.subjects) ? req.body.subjects : [],
        tutorUid: req.body?.tutorUid,
        tutorId: req.body?.tutorId,
      });
      return res.json({ ok: true });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not send the notification.' });
    }
  });

  // A student's notification feed: latest 60, filtered to their subjects.
  app.get('/api/student/notifications', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const student = stuSnap.data() as any;
      const centreId = cleanStr(student.centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, centreId);

      // A member starts from fresh notifications: anything published before
      // their own record exists never shows to them (batch 96). A record
      // saved without a timestamp predates this system and keeps its history.
      const joinedAt = toMs(student.createdAt);

      const [snap, readSnap] = await Promise.all([
        adminDb.collection('notifications').where('centreId', '==', centreId).orderBy('createdAt', 'desc').limit(60).get(),
        adminDb.collection('notificationReads').doc(`${centreId}__${caller.uid}`).get(),
      ]);
      const lastReadAt = Number(readSnap.data()?.lastReadAt) || 0;
      const items: Record<string, unknown>[] = [];
      let unread = 0;
      for (const d of snap.docs) {
        const v = d.data() as any;
        if (v.audienceUid && v.audienceUid !== caller.uid) continue;
        // Batch 268: a payment claim is an admin matter. The staff copy of
        // a payment item carries no audienceUid (it is the facility-wide
        // item); the student's own copy is the addressed one, so a payment
        // item without an audience never shows in a student feed.
        if (cleanStr(v.type, 20) === 'payment' && !v.audienceUid) continue;
        // The subject filter only bites when the student actually has
        // subjects saved: a student with none saved sees everything, never
        // just the welcome note (the Nov 19 bug where every class, material
        // and mock was hidden from them).
        const stuSubjects = Array.isArray(student.subjects) ? student.subjects : [];
        if (stuSubjects.length > 0 && !subjectsInclude(stuSubjects, Array.isArray(v.subjects) ? v.subjects : [])) continue;
        // Programme-scoped items (a broadcast sent to one programme) stay
        // hidden from students of other programmes; unscoped items show to all.
        if (Array.isArray(v.programmes) && v.programmes.length > 0
          && !v.programmes.map((x: unknown) => String(x)).includes(String(student.programmeName || ''))) continue;
        const at = Number(v.createdAt) || 0;
        if (joinedAt && at < joinedAt) continue;
        if (at > lastReadAt) unread += 1;
        items.push({
          id: d.id,
          type: cleanStr(v.type, 20),
          title: cleanStr(v.title, 120),
          body: cleanStr(v.body, 400),
          subjects: Array.isArray(v.subjects) ? v.subjects : [],
          programmes: Array.isArray(v.programmes) ? v.programmes : [],
          at,
        });
      }
      return res.json({ items, unread, lastReadAt });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not load notifications.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Web push (Nov 19): each signed-in member can allow notifications on a
  // device. The subscription is stored server-side in the `pushTokens`
  // collection, one document per member with one entry per device endpoint.
  // Only the server touches this collection (Admin SDK), so the Firestore
  // rules need no change for it.
  // ---------------------------------------------------------------------------
  const endpointHash = (endpoint: string): string =>
    createHash('sha256').update(endpoint).digest('hex').slice(0, 32);

  async function resolveMemberCentre(uid: string, userEmail?: string): Promise<{ centreId: string; role: string; joinedAt: number }> {
    const pick = (role: string) => (v: Record<string, any>) =>
      ({ centreId: cleanStr(v.centreId, 120), role, joinedAt: toMs(v.createdAt) });
    const [stu, tut, adm] = await Promise.all([
      adminDb.collection('students').where('uid', '==', uid).limit(1).get(),
      adminDb.collection('tutors').where('uid', '==', uid).limit(1).get(),
      adminDb.collection('admins').doc(uid).get(),
    ]);
    if (!stu.empty) {
      return pick('student')(stu.docs[0].data() as any);
    }
    if (!tut.empty) {
      return pick('tutor')(tut.docs[0].data() as any);
    }
    if (adm.exists) {
      const v = adm.data() as any;
      return { centreId: cleanStr(v.centreId, 120), role: cleanStr(v.role, 20) || 'admin', joinedAt: toMs(v.createdAt) };
    }
    // Batch 206: staff and student records written by the invite and
    // facility-entry paths can be keyed by the caller's uid without carrying
    // a `uid` field, or keyed by email outright, so the field queries above
    // miss them and the tutor feed read 403'd with "No facility is linked to
    // this account" for a tutor who signs in fine. Read the same records by
    // document id, then by email, before giving up. Read-only fallbacks; a
    // miss here stays a miss.
    const [stuById, tutById] = await Promise.all([
      adminDb.collection('students').doc(uid).get(),
      adminDb.collection('tutors').doc(uid).get(),
    ]);
    if (stuById.exists) return pick('student')(stuById.data() as any);
    if (tutById.exists) return pick('tutor')(tutById.data() as any);
    const email = cleanStr(userEmail, 200).toLowerCase();
    if (email) {
      const [stuByEmail, tutByEmail] = await Promise.all([
        adminDb.collection('students').where('email', '==', email).limit(1).get(),
        adminDb.collection('tutors').where('email', '==', email).limit(1).get(),
      ]);
      if (!stuByEmail.empty) return pick('student')(stuByEmail.docs[0].data() as any);
      if (!tutByEmail.empty) return pick('tutor')(tutByEmail.docs[0].data() as any);
    }
    return { centreId: '', role: '', joinedAt: 0 };
  }

  app.post('/api/push/subscribe', async (req, res) => {
    try {
      const caller = getCaller(req);
      const sub = (req.body?.subscription || {}) as Record<string, any>;
      const endpoint = cleanStr(sub.endpoint, 500);
      const p256dh = cleanStr(sub.keys?.p256dh, 200);
      const auth = cleanStr(sub.keys?.auth, 200);
      if (!endpoint.startsWith('https://') || !p256dh || !auth) {
        return res.status(400).json({ error: 'A valid push subscription is required.' });
      }
      const resolved = await resolveMemberCentre(caller.uid, caller.email);
      const centreId = cleanStr(req.body?.centreId, 120) || resolved.centreId;
      if (centreId) await requireMembership(caller, centreId);
      const now = Date.now();
      const ref = adminDb.collection('pushTokens').doc(caller.uid);
      // Firestore stores dotted keys in set() as literal field names, not
      // nested paths, so the device must live inside a real `devices` map.
      // Legacy literal "devices.<hash>" fields left by the earlier write are
      // folded in here, which repairs subscriptions saved before this fix.
      const prevSnap = await ref.get();
      const prev = (prevSnap.data() || {}) as Record<string, any>;
      const devices: Record<string, any> =
        prev.devices && typeof prev.devices === 'object' ? { ...prev.devices } : {};
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith('devices.') && v && typeof v === 'object') devices[k.slice(8)] = v;
      }
      devices[endpointHash(endpoint)] = { endpoint, keys: { p256dh, auth }, updatedAt: now };
      await ref.set(
        {
          uid: caller.uid,
          email: caller.email,
          ...(centreId ? { centreId } : {}),
          ...(resolved.role ? { role: resolved.role } : {}),
          devices,
          updatedAt: now,
        },
        { merge: true }
      );
      // Batch 113: one browser subscription belongs to one account at a time.
      // The same endpoint saved under an earlier account (the user switching
      // facilities on one device) kept that account's planner reminders
      // arriving here after they had moved on. When an account claims a
      // device, the endpoint is pulled out of every other account's device
      // list, so only the signed-in account's reminders can buzz it.
      const sameDevice = await adminDb
        .collection('pushTokens')
        .where(`devices.${endpointHash(endpoint)}.endpoint`, '==', endpoint)
        .get();
      for (const other of sameDevice.docs) {
        if (other.id === caller.uid) continue;
        const od = (other.data() || {}) as Record<string, any>;
        const omap: Record<string, any> = od.devices && typeof od.devices === 'object' ? { ...od.devices } : {};
        for (const [k, v] of Object.entries(od)) {
          if (k.startsWith('devices.') && v && typeof v === 'object') omap[k.slice(8)] = v;
        }
        delete omap[endpointHash(endpoint)];
        await other.ref.set({ devices: omap, updatedAt: now }, { merge: true });
      }
      return res.json({ ok: true });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not save this device for notifications.' });
    }
  });

  app.post('/api/push/unsubscribe', async (req, res) => {
    try {
      const caller = getCaller(req);
      const endpoint = cleanStr(req.body?.endpoint, 500);
      const ref = adminDb.collection('pushTokens').doc(caller.uid);
      if (!endpoint) {
        await ref.delete().catch(() => {});
        return res.json({ ok: true });
      }
      const snap = await ref.get();
      const raw = (snap.data() || {}) as Record<string, any>;
      const devices: Record<string, any> =
        raw.devices && typeof raw.devices === 'object' ? { ...raw.devices } : {};
      for (const [k, v] of Object.entries(raw)) {
        if (k.startsWith('devices.') && v && typeof v === 'object') devices[k.slice(8)] = v;
      }
      delete devices[endpointHash(endpoint)];
      await ref.set({ devices, updatedAt: Date.now() }, { merge: true });
      return res.json({ ok: true });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not remove this device.' });
    }
  });

  // Mark everything read for this student.
  app.post('/api/student/notifications/read', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const centreId = cleanStr((stuSnap.data() as any).centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, centreId);
      await adminDb.collection('notificationReads').doc(`${centreId}__${caller.uid}`)
        .set({ lastReadAt: Date.now(), uid: caller.uid }, { merge: true });
      return res.json({ ok: true });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not mark notifications read.' });
    }
  });

  // Manual trigger for the scheduled push sweep (staff only). The Netlify
  // scheduler only fires scheduled functions from production deploys, so on a
  // preview this route lets staff run the same sweep to test reminders.
  // ---------------------------------------------------------------------------
  // Tutor/staff notification feed (Nov 20): the same facility notification
  // history the student bell shows, resolved from the caller's facility
  // membership instead of a student record. Staff see everything
  // facility-wide; the audienceUid filter keeps individually-addressed items
  // private. Per-item read state stays in localStorage on the device, and
  // marking the feed read bumps the same notificationReads document.
  // ---------------------------------------------------------------------------
  app.get('/api/tutor/notifications', async (req, res) => {
    try {
      const caller = getCaller(req);
      const resolved = await resolveMemberCentre(caller.uid, caller.email);
      if (!resolved?.centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, resolved.centreId);

      // Same fresh-start rule for tutors and admins (batch 96): the feed
      // begins at the moment their own record was created, never before.
      const joinedAt = toMs(resolved.joinedAt);

      const [snap, readSnap] = await Promise.all([
        adminDb.collection('notifications').where('centreId', '==', resolved.centreId).orderBy('createdAt', 'desc').limit(60).get(),
        adminDb.collection('notificationReads').doc(`${resolved.centreId}__${caller.uid}`).get(),
      ]);
      const lastReadAt = Number(readSnap.data()?.lastReadAt) || 0;
      const items: Record<string, unknown>[] = [];
      let unread = 0;
      for (const d of snap.docs) {
        const v = d.data() as any;
        if (v.audienceUid && v.audienceUid !== caller.uid) continue;
        // Batch 268: a payment claim is an admin matter. Tutors stay out of
        // the money feed: the facility-wide copy rides only to owner and
        // admin roles; the student's own copy is audienceUid-addressed and
        // already skipped above.
        if (cleanStr(v.type, 20) === 'payment' && resolved.role === 'tutor') continue;
        // Batch 266: an assessment (mock-type) notification belongs to the
        // tutor the exam is attached to, not the whole staff room. A mock
        // item carrying no tutorUid/tutorId is a student-facing subject
        // broadcast and stays out of every staff feed.
        if (cleanStr(v.type, 20) === 'mock') {
          const owner = cleanStr(v.tutorUid, 128) || cleanStr(v.tutorId, 128);
          if (owner !== caller.uid) continue;
        }
        // Batch 1021: the tutor feed is strict. A tutor hears only what is
        // addressed to them (schedule notes, their welcome note) and the
        // assessments they are tagged to. Facility-wide broadcasts - class
        // and material items, announcements, leaderboard news - never reach
        // the tutor feed, so an untagged class or assessment is not even
        // visible to them. Admins keep the full feed: the admin bell reads
        // this same route for its history rows.
        if (resolved.role === 'tutor' && !v.audienceUid) continue;
        const at = Number(v.createdAt) || 0;
        if (joinedAt && at < joinedAt) continue;
        if (at > lastReadAt) unread += 1;
        items.push({
          id: d.id,
          type: cleanStr(v.type, 20),
          title: cleanStr(v.title, 120),
          body: cleanStr(v.body, 400),
          subjects: Array.isArray(v.subjects) ? v.subjects : [],
          programmes: Array.isArray(v.programmes) ? v.programmes : [],
          at,
        });
      }
      return res.json({ items, unread, lastReadAt });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not load notifications.' });
    }
  });

  app.post('/api/tutor/notifications/read', async (req, res) => {
    try {
      const caller = getCaller(req);
      const resolved = await resolveMemberCentre(caller.uid, caller.email);
      if (!resolved?.centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, resolved.centreId);
      await adminDb.collection('notificationReads').doc(`${resolved.centreId}__${caller.uid}`)
        .set({ lastReadAt: Date.now(), uid: caller.uid }, { merge: true });
      return res.json({ ok: true });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not mark notifications read.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Batch 194: the admin bell's read position travels with the account. The
  // seen markers for channel messages and timetable notes used to live only
  // in this browser's localStorage, so a fresh login or a new phone showed
  // every past notification as unread until the bell was opened once. They
  // now live beside lastReadAt in the same notificationReads document, so
  // every device starts from the real read position.
  // ---------------------------------------------------------------------------
  app.get('/api/bell/seen', async (req, res) => {
    try {
      const caller = getCaller(req);
      const resolved = await resolveMemberCentre(caller.uid, caller.email);
      if (!resolved?.centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, resolved.centreId);
      const readSnap = await adminDb.collection('notificationReads').doc(`${resolved.centreId}__${caller.uid}`).get();
      const data = readSnap.data() || {};
      return res.json({
        channelSeenAt: Number(data.channelSeenAt) || 0,
        scheduleSeenAt: Number(data.scheduleSeenAt) || 0,
        lastReadAt: Number(data.lastReadAt) || 0,
      });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not load the read position.' });
    }
  });

  app.post('/api/bell/seen', async (req, res) => {
    try {
      const caller = getCaller(req);
      const resolved = await resolveMemberCentre(caller.uid, caller.email);
      if (!resolved?.centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, resolved.centreId);
      const scope = cleanStr((req.body || {}).scope, 20);
      if (!['channels', 'schedules', 'all'].includes(scope)) {
        return res.status(400).json({ error: 'scope must be channels, schedules or all.' });
      }
      const now = Date.now();
      const patch: Record<string, unknown> = { uid: caller.uid };
      if (scope === 'channels' || scope === 'all') patch.channelSeenAt = now;
      if (scope === 'schedules' || scope === 'all') patch.scheduleSeenAt = now;
      await adminDb.collection('notificationReads').doc(`${resolved.centreId}__${caller.uid}`).set(patch, { merge: true });
      return res.json({ ok: true, at: now });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not save the read position.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Batch 176: schedule changes travel to the people they concern, on time.
  // An admin assigning or editing a class wakes the assigned tutor (bell +
  // device push); the tutor's verdict on a class (approved, postponement
  // requested with a proposed new time, rejected) wakes the facility's
  // admins; and the admin's verdict on a postponement goes back to the
  // tutor. The timetable itself is already live (Firestore snapshots), so
  // the bell and push are the "on time" half.
  // ---------------------------------------------------------------------------
  const SCHEDULE_KINDS = ['assigned', 'updated', 'accepted', 'postponed_request', 'rejected', 'postpone_approved', 'postpone_declined', 'admin_postponed', 'reinstated'];
  const TUTOR_DIRECTED = ['assigned', 'updated', 'postpone_approved', 'postpone_declined', 'admin_postponed', 'reinstated'];
  app.post('/api/schedule/notify', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(req.body?.centreId, 120);
      const slotId = cleanStr(req.body?.slotId, 160);
      const kind = cleanStr(req.body?.kind, 40);
      if (!centreId || !slotId) return res.status(400).json({ error: 'A facility id and a schedule entry are required.' });
      if (!SCHEDULE_KINDS.includes(kind)) return res.status(400).json({ error: 'Unknown schedule event.' });
      const membership = await requireMembership(caller, centreId);
      const role = String((membership as any)?.role || '');
      if (!STAFF_ROLES.includes(role)) {
        return res.status(403).json({ error: 'Only facility staff can send schedule notifications.' });
      }
      const slotSnap = await adminDb.collection('timetable').doc(slotId).get();
      const slot = (slotSnap.data() || {}) as Record<string, any>;
      if (String(slot.centreId || '') !== centreId) return res.status(404).json({ error: 'That schedule entry could not be found.' });

      const reason = cleanStr(req.body?.reason, 300);
      const proposedDate = cleanStr(req.body?.proposedDate, 10);
      const proposedTime = cleanStr(req.body?.proposedTime, 40);
      const subject = String(slot.subject || 'Class').trim();
      const day = String(slot.day || '').trim();
      const niceDate = (d: string) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '').trim());
        if (!m) return String(d || '');
        const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      };
      const when = [day, slot.date ? niceDate(String(slot.date)) : '', String(slot.time || '')].filter(Boolean).join(' ') || 'the scheduled time';
      const tutor = String(slot.tutorName || 'The tutor').trim();
      let title = '';
      let body = '';
      if (kind === 'assigned') {
        title = 'New class scheduled for you';
        body = `${subject} — ${when}. Open Schedule to approve it or request a change.`;
      } else if (kind === 'updated') {
        title = 'Class schedule changed';
        body = `${subject} — now ${when}.`;
      } else if (kind === 'accepted') {
        title = 'Class approved by tutor';
        body = `${tutor} approved ${subject} — ${when}.`;
      } else if (kind === 'postponed_request') {
        title = 'Postponement requested';
        body = `${tutor} asked to move ${subject} (${when}) to ${proposedDate ? niceDate(proposedDate) : 'another day'}${proposedTime ? ' at ' + proposedTime : ''}.${reason ? ' Reason: ' + reason : ''}`;
      } else if (kind === 'rejected') {
        title = 'Class rejected by tutor';
        body = `${tutor} declined ${subject} — ${when}.${reason ? ' Reason: ' + reason : ''}`;
      } else if (kind === 'postpone_approved') {
        title = 'Postponement approved';
        body = `${subject} now holds at ${[slot.date ? niceDate(String(slot.date)) : '', String(slot.time || '')].filter(Boolean).join(' ')}.`;
      } else if (kind === 'postpone_declined') {
        title = 'Postponement declined';
        body = `${subject} stays at ${when}.${reason ? ' Note: ' + reason : ''}`;
      } else if (kind === 'admin_postponed') {
        title = 'Class postponed';
        body = `${subject} — ${when} is postponed.${reason ? ' Reason: ' + reason : ''}`;
      } else {
        title = 'Class reinstated';
        body = `${subject} is back on — ${when}.${reason ? ' Note: ' + reason : ''}`;
      }
      title = title.slice(0, 120);
      body = body.slice(0, 400);

      // Recipients: tutor-directed events wake the assigned tutor; the
      // tutor's verdicts wake every admin of the facility. Tutors are
      // matched on their stored uid, falling back to the name the slot
      // carries for older entries.
      let uids: string[] = [];
      let tutorEmails: string[] = [];
      // Batch 191: when the alert reaches nobody, the response says why, so
      // the admin sees the reason instead of a silent miss.
      let deadEnd: string | null = null;
      if (TUTOR_DIRECTED.includes(kind)) {
        const tid = String(slot.tutorId || '').trim();
        const tname = String(slot.tutorName || '').trim().toLowerCase();
        const tSnap = await adminDb.collection('tutors').where('centreId', '==', centreId).limit(400).get();
        // Batch 179: a tutor doc keyed by uid may leave its uid field empty;
        // the doc id is then the uid itself (chat threads resolve tutors that
        // way), so an empty field never disqualifies a match.
        const matched = tSnap.docs.filter((d) => {
          const v = d.data() as Record<string, any>;
          const uid = String(v.uid || '').trim() || d.id;
          if (tid && (String(d.id) === tid || uid === tid)) return true;
          if (tname && String(v.name || '').trim().toLowerCase() === tname) return true;
          return false;
        });
        if (!matched.length) {
          // Batch 182: a miss is diagnosable, never silent.
          console.warn('[schedule/notify] no tutor matched', { centreId, slotId, kind, tutorId: tid, tutorName: tname, tutorDocs: tSnap.size });
          deadEnd = 'no tutor account matched this class';
        }
        uids = [];
        tutorEmails = [];
        // Batch 182: resolve the login uid for every matched tutor. A doc
        // with a uid field uses it; otherwise the tutor's email resolves the
        // Firebase Auth uid (a bare doc id can be an auto id nobody signs in
        // as), and only a uid-shaped doc id is trusted as a last resort.
        // Bell notes, push and email then all reach the assigned person.
        for (const d of matched) {
          const v = d.data() as Record<string, any>;
          const docUid = String(v.uid || '').trim();
          const mail = String(v.email || '').trim();
          let uid = docUid;
          if (!uid && mail.includes('@')) {
            try {
              const rec = await adminAuth.getUserByEmail(mail);
              if (rec?.uid) uid = rec.uid;
            } catch { /* no auth user with that email; the doc id is next */ }
          }
          if (!uid && /^[A-Za-z0-9_-]{20,128}$/.test(d.id)) uid = d.id;
          if (!uid) {
            console.warn('[schedule/notify] tutor uid unresolved', { centreId, docId: d.id, name: String(v.name || ''), email: mail });
            continue;
          }
          uids.push(uid);
          if (mail.includes('@')) tutorEmails.push(mail);
        }
        // Batch 179: every tutor-directed schedule event also emails the
        // assigned tutor. Fire and forget: mail never holds back the bell
        // note and push above.
        tutorEmails = matched
          .map((d) => String((d.data() as Record<string, any>).email || '').trim())
          .filter((e) => e.includes('@'));
        if (!uids.length && !deadEnd) {
          deadEnd = matched.length
            ? "the tutor's login could not be resolved (no email linked on the tutor profile)"
            : 'no tutor account matched this class';
        }
      } else {
        const aSnap = await adminDb.collection('admins').where('centreId', '==', centreId).limit(200).get();
        uids = aSnap.docs
          .map((d) => String((d.data() as Record<string, any>)?.uid || '').trim() || d.id)
          .filter(Boolean);
      }
      uids = Array.from(new Set(uids)).filter((u) => u !== caller.uid);
      for (const uid of uids) {
        // One bell note per person, addressed to them alone.
        await pushNotification({ centreId, type: 'schedule', title, body, audienceUid: uid });
      }
      if (uids.length) {
        await sendPushNow({ centreId, uids, title, body, tag: `sched-${slotId}-${kind}-${Date.now()}` });
      }
      // Batch 179: the tutor also gets the change by email, for every
      // tutor-directed event (scheduling, edits, postponements, approvals).
      // The tutor's own verdicts are addressed to the facility, so no mail
      // loops back to them.
      if (TUTOR_DIRECTED.includes(kind) && tutorEmails.length) {
        if (!emailProviderConfigured()) {
          console.warn('[schedule/notify] tutor email skipped: no mail provider configured', { centreId, kind });
        }
        for (const mailTo of Array.from(new Set(tutorEmails))) {
          void sendEmail({
            to: mailTo,
            subject: title,
            html: WRAP(title, body),
            text: `${title}\n\n${body}`,
          }).catch((err) => {
            // Batch 182: a failed email is diagnosable, never silent.
            console.error('[schedule/notify] tutor email failed:', mailTo, (err as Error)?.message || err);
          });
        }
      }
      return res.json({ ok: true, notified: uids.length, ...(deadEnd ? { deadEnd } : {}) });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not send the schedule notification.' });
    }
  });

  app.post('/api/push/send-due', async (req, res) => {
    try {
      const caller = getCaller(req);
      const resolved = await resolveMemberCentre(caller.uid, caller.email);
      if (!STAFF_ROLES.includes(resolved.role)) {
        return res.status(403).json({ error: 'Only facility staff can run the push sweep.' });
      }
      const result = await runPushSweep({ limit: 20 });
      const checkins = await runCheckInReminderSweep();
      const seatdays = await runSeatDaysSweep();
      return res.json({ ...result, checkInReminders: checkins, seatDays: seatdays });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not run the push sweep.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Planner-reminder push queue (Nov 19): when a member saves a reminder, the
  // client posts it here and the server stores one `pushQueue` document whose
  // sendAt is the reminder's Lagos wall-clock moment. The scheduled sender
  // (netlify/functions/push-sender.mts, every 10 minutes) turns due jobs into
  // real device notifications. Server-only collection: no rules change needed.
  // ---------------------------------------------------------------------------
  app.post('/api/push/queue', async (req, res) => {
    try {
      const caller = getCaller(req);
      const r = (req.body?.reminder || {}) as Record<string, any>;
      const id = cleanStr(r.id, 60);
      const date = cleanStr(r.date, 10);
      const time = cleanStr(r.time, 20);
      const title = cleanStr(r.title, 120);
      const kind = cleanStr(r.kind, 12);
      if (!id || !title) return res.status(400).json({ error: 'A reminder id and title are required.' });
      const sendAt = sendAtMs(date, time);
      if (!sendAt) return res.status(400).json({ error: 'A valid reminder date is required.' });
      // Batch 113: a reminder whose moment is already past never queues.
      // Past is past: it must not buzz now and must not sit in the queue for
      // a later sweep to trip over. Any stale job under the same id is
      // removed so a re-saved reminder starts clean.
      if (sendAt < Date.now() - 15 * 60 * 1000) {
        await adminDb.collection('pushQueue').doc(`prq_${id}`).delete().catch(() => {});
        await adminDb.collection('pushQueue').doc(`prq_${id}_pre`).delete().catch(() => {});
        return res.json({ ok: true, note: 'reminder time already passed; not queued' });
      }
      const resolved = await resolveMemberCentre(caller.uid, caller.email);
      const queuedAt = Date.now();
      await adminDb.collection('pushQueue').doc(`prq_${id}`).set(
        { id: `prq_${id}`, uid: caller.uid, date, time, title, kind, centreId: resolved.centreId, sendAt, sent: false, attempts: 0, createdAt: queuedAt },
        { merge: true }
      );
      // 10-minute heads-up (Nov 22): a second job ten minutes ahead of the
      // reminder, so the member gets an early nudge as well as the on-time
      // one. Queued only while its own moment is still ahead; once the
      // window has passed, any stale pre job is dropped instead.
      const preAt = sendAt - 10 * 60 * 1000;
      const preRef = adminDb.collection('pushQueue').doc(`prq_${id}_pre`);
      if (preAt > queuedAt + 30 * 1000) {
        await preRef.set(
          { id: `prq_${id}_pre`, uid: caller.uid, date, time, title, kind, centreId: resolved.centreId, sendAt: preAt, phase: 'pre', sent: false, attempts: 0, createdAt: queuedAt },
          { merge: true }
        );
      } else {
        await preRef.delete().catch(() => {});
      }
      return res.json({ ok: true });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not queue this reminder.' });
    }
  });

  app.post('/api/push/unqueue', async (req, res) => {
    try {
      const caller = getCaller(req);
      const id = cleanStr(req.body?.id, 60);
      if (!id) return res.status(400).json({ error: 'A reminder id is required.' });
      const ref = adminDb.collection('pushQueue').doc(`prq_${id}`);
      const snap = await ref.get();
      if (snap.exists && String((snap.data() as any).uid) === caller.uid) {
        await ref.delete().catch(() => {});
        // The heads-up job that rides the same reminder goes with it.
        const preRef = adminDb.collection('pushQueue').doc(`prq_${id}_pre`);
        const preSnap = await preRef.get().catch(() => null);
        if (preSnap && preSnap.exists && String((preSnap.data() as any).uid) === caller.uid) {
          await preRef.delete().catch(() => {});
        }
      }
      return res.json({ ok: true });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not remove this reminder from the queue.' });
    }
  });

  // One-time welcome note for a student, sent by the student's own client the
  // first time they land in the portal. Idempotent per student.
  app.post('/api/student/notifications/welcome', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const centreId = cleanStr((stuSnap.data() as any).centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, centreId);
      const existing = await adminDb.collection('notifications')
        .where('centreId', '==', centreId)
        .where('type', '==', 'welcome')
        .where('audienceUid', '==', caller.uid)
        .limit(1).get();
      if (!existing.empty) return res.json({ ok: true, already: true });
      const centreSnap = await adminDb.collection('centres').doc(centreId).get();
      const centre = (centreSnap.data() || {}) as any;
      const name = cleanStr(centre.name, 80) || 'your facility';
      let programmes = '';
      const progs = Array.isArray(centre.programmes) ? centre.programmes : [];
      const names = progs.map((p: unknown) => cleanStr(typeof p === 'object' && p ? (p as any).name : p, 60)).filter(Boolean);
      if (names.length) programmes = ` Programmes: ${names.slice(0, 6).join(', ')}.`;
      await pushNotification({
        centreId,
        type: 'welcome',
        title: `Welcome to ${name}`,
        body: `You have joined ${name}.${programmes} Your classes, study materials, mock exams and the daily leaderboard all live in this app.`,
        audienceUid: caller.uid,
      });
      return res.json({ ok: true });
    } catch (e) {
      return res.status(errStatus(e)).json({ error: (e as Error).message || 'Could not send the welcome notification.' });
    }
  });
}
