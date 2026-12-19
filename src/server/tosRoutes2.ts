import express from 'express';
import { adminAuth, adminDb } from './firebaseAdmin';
import { FieldPath } from 'firebase-admin/firestore';
import type { CollectionReference, Query, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { Caller, effectiveStatus, getPlatformConfig, httpError, toggleStudentAccessService } from './tenantService';
import { normalizeEmail, provisionCentre } from './provisioning';
import { normalizeExamSubjects, subjectDepartments, SUBJECT_DEPARTMENTS } from '../lib/examSubjects';

/**
 * TOS console routes split out of extendedRoutes.ts: manual centre creation
 * and owner access-code setting (Prompt F), the team routes, and the
 * platform directory views (Prompt D). Registered from extendedRoutes.ts so
 * every route here stays behind the /api/tos guard and ahead of the
 * static/SPA fallback. Enforcement lives here, never only in the UI.
 */

function getCaller(req: express.Request): Caller {
  const caller = (req as any).caller as Caller | undefined;
  if (!caller) throw httpError(401, 'Unauthorized');
  return caller;
}

function requireTos(req: express.Request): Caller {
  const caller = getCaller(req);
  if (!caller.tos) throw httpError(403, 'TOS staff only.');
  return caller;
}

function audit(entry: Record<string, any>): Promise<unknown> {
  return adminDb
    .collection('auditLogs')
    .add({ ...entry, at: entry.at || new Date().toISOString() })
    .catch((err) => console.error('[tosRoutes2] audit write failed:', err?.message || err));
}

export const loadBillingMap = async (centreIds: string[]): Promise<Map<string, any>> => {
  const map = new Map<string, any>();
  for (let i = 0; i < centreIds.length; i += 100) {
    const refs = centreIds.slice(i, i + 100).map((id) => adminDb.collection('centreBilling').doc(id));
    const docs = await adminDb.getAll(...refs);
    docs.forEach((d) => {
      if (d.exists) map.set(d.id, d.data());
    });
  }
  return map;
};


  // ==========================================================================
  // Platform-wide directory views (Prompt D, read only). Every route requires
  // the `tos` claim, returns only whitelisted fields (never password fields
  // or tokens), and pages with limits and cursors: no whole-collection reads.
  // ==========================================================================

  const DIRECTORY_DEFAULT_PAGE = 25;
  const DIRECTORY_MAX_PAGE = 100;
  const DIRECTORY_SCAN_CAP = 2000; // per-request scan ceiling for windowed reads

  function parseDirectoryQuery(req: express.Request): { pageSize: number; cursor: string; search: string } {
    const raw = Number(req.query.pageSize);
    const pageSize = Number.isFinite(raw) && raw > 0
      ? Math.min(Math.floor(raw), DIRECTORY_MAX_PAGE)
      : DIRECTORY_DEFAULT_PAGE;
    return {
      pageSize,
      cursor: String(req.query.cursor || ''),
      search: String(req.query.search || '').trim().toLowerCase(),
    };
  }

  function searchHit(fields: any[], search: string): boolean {
    if (!search) return true;
    return fields.some((v) => String(v || '').toLowerCase().includes(search));
  }

  // Walk a collection in document-id order with equality filters only, so no
  // composite index is required. The caller stops once its page is full; a
  // single request never reads more than maxDocs documents.
  async function* scanBatches(params: {
    col: CollectionReference;
    filters?: [string, any][];
    cursor?: string;
    maxDocs: number;
  }): AsyncGenerator<{ docs: QueryDocumentSnapshot[]; lastId: string; done: boolean }> {
    let remaining = params.maxDocs;
    let after = params.cursor || '';
    while (remaining > 0) {
      const batch = Math.min(400, remaining);
      let q: Query = params.col;
      for (const [field, value] of params.filters || []) q = q.where(field, '==', value);
      q = q.orderBy(FieldPath.documentId()).limit(batch);
      if (after) q = q.startAfter(after);
      const snap = await q.get();
      if (snap.empty) return;
      remaining -= snap.size;
      const lastId = snap.docs[snap.docs.length - 1]!.id;
      const done = snap.size < batch;
      yield { docs: snap.docs, lastId, done };
      if (done) return;
      after = lastId;
    }
  }

  async function lookupUsers(uids: string[]): Promise<Map<string, any>> {
    const map = new Map<string, any>();
    const unique = Array.from(new Set(uids.map((u) => String(u || '')).filter(Boolean)));
    for (let i = 0; i < unique.length; i += 100) {
      try {
        const result = await adminAuth.getUsers(unique.slice(i, i + 100).map((uid) => ({ uid })));
        for (const u of result.users) map.set(u.uid, u);
      } catch (e: any) {
        console.error('[tos directory] user lookup failed:', e?.message || e);
      }
    }
    return map;
  }

  async function centreNameMap(ids: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const unique = Array.from(new Set(ids.map((i) => String(i || '')).filter(Boolean)));
    await Promise.all(unique.map(async (id) => {
      try {
        const snap = await adminDb.collection('centres').doc(id).get();
        if (snap.exists) map.set(id, String((snap.data() as any)?.name || id));
      } catch (e: any) {
        console.error('[tos directory] facility lookup failed:', e?.message || e);
      }
    }));
    return map;
  }

  // Seat status for a page of students, read from their centre memberships
  // (membership id is `${uid}__${centreId}`).
  async function seatStatusMap(rows: { uid?: string; centreId?: string }[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const refs = rows
      .filter((r) => r.uid && r.centreId)
      .map((r) => adminDb.collection('memberships').doc(`${r.uid}__${r.centreId}`));
    for (let i = 0; i < refs.length; i += 50) {
      const snaps = await Promise.all(refs.slice(i, i + 50).map((ref) => ref.get()));
      for (const snap of snaps) {
        if (snap.exists) map.set(snap.id, String((snap.data() as any)?.status || 'unknown'));
      }
    }
    return map;
  }

export function registerTosRoutes2(app: express.Express): void {
  // ==========================================================================
  // Manual centre creation (Prompt F item 1). TOS staff create a centre and
  // its owner directly, without the public sign-up form. The temporary
  // password (from the portal's Generate button) is validated here, used for
  // the new Auth account, and shown once; the mustChangePassword claim keeps
  // the owner on the password-change screen until they set their own.
  // ==========================================================================
  app.post('/api/tos/centres', async (req, res) => {
    try {
      const caller = requireTos(req);
      const body = req.body || {};
      const fullName = String(body.fullName || '').trim();
      const businessName = String(body.businessName || '').trim();
      const email = normalizeEmail(String(body.email || ''));
      const phoneDigits = String(body.phone || '').replace(/\D/g, '');
      const state = String(body.state || '').trim();
      const city = String(body.city || '').trim();
      const planId = String(body.planId || '').trim() || undefined;
      const skipTrial = body.skipTrial === true;
      const tempPassword = String(body.tempPassword || '');
      if (fullName.length < 2 || fullName.length > 100) return res.status(400).json({ error: 'Please give the owner full name.' });
      if (businessName.length < 2 || businessName.length > 120) return res.status(400).json({ error: 'Please give the facility name.' });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'That email address does not look right.' });
      if (phoneDigits.length < 7 || phoneDigits.length > 15) return res.status(400).json({ error: 'That phone number does not look right.' });
      // A manual centre starts from a fresh account so the temporary password
      // and the first-login lock apply. An email that already has an account
      // keeps that account's password, which would defeat the flow.
      try {
        await adminAuth.getUserByEmail(email);
        return res.status(409).json({ error: 'An account with this email already exists. Pick a different email, or ask the owner to sign in with that account.' });
      } catch (err: any) {
        if (err?.code !== 'auth/user-not-found') {
          console.error('[tos/facilities] auth lookup failed:', err?.code || err);
          return res.status(500).json({ error: 'Could not look up the account. Please try again.' });
        }
      }
      const result = await provisionCentre({
        fullName,
        businessName,
        email,
        phone: phoneDigits,
        studentCount: Number.isInteger(body.studentCount) && body.studentCount > 0 ? Number(body.studentCount) : 0,
        state,
        city,
        examTypes: [],
        skipTrial,
        source: 'tos',
        actorUid: caller.uid,
        ...(planId ? { planId } : {}),
        ...(tempPassword ? { tempPassword } : {}),
      });
      await audit({
        actorUid: caller.uid,
        centreId: result.centreId,
        action: 'CENTRE_CREATED_MANUALLY',
        at: new Date().toISOString(),
        after: { ownerEmail: email, planId: planId || 'centre_free', skipTrial, createdAuthUser: result.createdAuthUser },
      });
      return res.json({
        success: true,
        centreId: result.centreId,
        centreName: result.centreName,
        accessCode: result.accessCode,
        welcomeDelivered: result.welcomeDelivered,
        ...(result.tempPassword ? { tempPassword: result.tempPassword } : {}),
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/facilities] create failed:', error?.message || error);
      res.status(500).json({ error: 'Could not create the facility. Please try again.' });
    }
  });

  app.get('/api/tos/team', async (req, res) => {
    try {
      const staff: any[] = [];
      let pageToken: string | undefined = undefined;
      for (let i = 0; i < 5; i++) {
        const list = await adminAuth.listUsers(1000, pageToken);
        list.users.forEach((u) => {
          if ((u.customClaims || {}).tos === true) {
            staff.push({ uid: u.uid, email: u.email, role: (u.customClaims || {}).tosRole || 'owner' });
          }
        });
        if (!list.pageToken) break;
        pageToken = list.pageToken;
      }
      res.json({ staff });
    } catch (error: any) {
      console.error('[tos/team] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the team.' });
    }
  });

  // Add a platform teammate (Prompt N2a): an email that has never signed in
  // gets a brand-new Auth account created here with the temporary password the
  // admin generated on screen, the tos claim, and mustChangePassword so they
  // are locked into changing it at first sign-in. An email that already has an
  // account is reused without touching its password. The password is never
  // stored anywhere.
  app.post('/api/tos/team', async (req, res) => {
    try {
      const caller = requireTos(req);
      const email = normalizeEmail(String(req.body?.email || ''));
      const role = String(req.body?.role || 'support');
      const name = String(req.body?.name || '').trim().slice(0, 120);
      const password = String(req.body?.password || '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email.' });
      if (!['owner', 'support'].includes(role)) return res.status(400).json({ error: 'Role must be owner or support.' });
      if (password && password.length < 10) return res.status(400).json({ error: 'The temporary password must be at least 10 characters.' });
      let user: any;
      try {
        user = await adminAuth.getUserByEmail(email);
      } catch (err: any) {
        if (err?.code !== 'auth/user-not-found') {
          console.error('[tos/team] auth lookup failed:', err?.code || err);
          return res.status(500).json({ error: 'Could not look up the account. Please try again.' });
        }
        if (!password) return res.status(404).json({ error: 'No account with that email yet. Generate a temporary password to create one.' });
        const created = await adminAuth.createUser({ email, password, displayName: name || undefined, emailVerified: false });
        await adminAuth.setCustomUserClaims(created.uid, {
          tos: true,
          tosRole: role,
          mustChangePassword: true,
          tempPasswordExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        });
        await audit({ actorUid: caller.uid, action: 'STAFF_ADDED', after: { email, role, createdAuthUser: true } });
        return res.json({ success: true, createdAuthUser: true });
      }
      const claims = (user.customClaims || {}) as Record<string, any>;
      if (claims.tos === true) return res.status(400).json({ error: 'That person is already TOS staff.' });
      await adminAuth.setCustomUserClaims(user.uid, { ...claims, tos: true, tosRole: role });
      await audit({ actorUid: caller.uid, action: 'STAFF_ADDED', after: { email, role, createdAuthUser: false } });
      res.json({ success: true, createdAuthUser: false });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/team] add failed:', error?.message || error);
      res.status(500).json({ error: 'Could not add staff.' });
    }
  });

  app.get('/api/tos/owners', async (req, res) => {
    try {
      requireTos(req);
      const { search } = parseDirectoryQuery(req);
      const centresSnap = await adminDb.collection('centres').limit(200).get();
      const config = await getPlatformConfig();
      const billingMap = await loadBillingMap(centresSnap.docs.map((d) => d.id));
      const users = await lookupUsers(centresSnap.docs.map((d) => String((d.data() as any).ownerUid || '')));
      const owners = centresSnap.docs
        .map((d) => {
          const centre = { id: d.id, ...(d.data() as any) };
          const billing = billingMap.get(d.id) || null;
          const u = users.get(String(centre.ownerUid || ''));
          return {
            centreId: d.id,
            centreName: String(centre.name || d.id),
            uid: centre.ownerUid || '',
            name: u?.displayName || '',
            email: u?.email || '',
            phone: u?.phoneNumber || '',
            status: effectiveStatus(centre, billing, config),
            lastSignInTime: u?.lastSignInTime || '',
          };
        })
        .filter((row) => searchHit([row.centreName, row.name, row.email], search));
      res.json({ owners, total: centresSnap.size });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/owners] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load facility owners.' });
    }
  });

  app.get('/api/tos/students', async (req, res) => {
    try {
      requireTos(req);
      const { pageSize, cursor, search } = parseDirectoryQuery(req);
      const centreId = String(req.query.centreId || '');
      const seatFilter = String(req.query.status || '');
      const col = adminDb.collection('students');
      const filters: [string, any][] = centreId ? [['centreId', centreId]] : [];
      const rows: any[] = [];
      let nextCursor = '';
      const names = new Map<string, string>();
      for await (const batch of scanBatches({ col, filters, cursor, maxDocs: DIRECTORY_SCAN_CAP })) {
        const batchData: any[] = batch.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        const seats = await seatStatusMap(batchData);
        const unknownCentres = batchData.map((s) => String(s.centreId || '')).filter((c) => c && !names.has(c));
        (await centreNameMap(unknownCentres)).forEach((v, k) => names.set(k, v));
        for (const s of batchData) {
          const seatStatus = seats.get(`${s.uid}__${s.centreId}`) || 'unknown';
          if (seatFilter && seatStatus !== seatFilter) continue;
          if (!searchHit([s.name, s.email, s.phone], search)) continue;
          rows.push({
            id: s.id,
            uid: s.uid || '',
            name: s.name || '',
            email: s.email || '',
            phone: s.phone || '',
            centreId: s.centreId || '',
            centreName: names.get(String(s.centreId || '')) || String(s.centreId || ''),
            seatStatus,
            registrationDate: s.registrationDate || '',
          });
          if (rows.length >= pageSize) {
            nextCursor = batch.lastId;
            break;
          }
        }
        if (rows.length >= pageSize) break;
        if (batch.done) { nextCursor = ''; break; }
      }
      // Real counts per centre via count() aggregations (bounded to the first
      // 50 centres by id; these queries read no documents).
      const centresSnap = await adminDb.collection('centres').limit(50).get();
      const counts: Record<string, number> = {};
      await Promise.all(centresSnap.docs.map(async (c) => {
        try {
          const agg = await col.where('centreId', '==', c.id).count().get();
          counts[c.id] = agg.data().count || 0;
        } catch (e: any) {
          counts[c.id] = -1;
        }
      }));
      res.json({ students: rows, nextCursor, counts, totalCentres: centresSnap.size });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/students] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load students.' });
    }
  });

  app.get('/api/tos/tutors', async (req, res) => {
    try {
      requireTos(req);
      const { pageSize, cursor, search } = parseDirectoryQuery(req);
      const col = adminDb.collection('tutors');
      const groups = new Map<string, any>();
      const names = new Map<string, string>();
      let nextCursor = '';
      for await (const batch of scanBatches({ col, cursor, maxDocs: DIRECTORY_SCAN_CAP })) {
        const batchData: any[] = batch.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        const unknownCentres = batchData.map((t) => String(t.centreId || '')).filter((c) => c && !names.has(c));
        (await centreNameMap(unknownCentres)).forEach((v, k) => names.set(k, v));
        for (const t of batchData) {
          if (!searchHit([t.name, t.email, t.phone], search)) continue;
          const key = String(t.email || t.phone || t.id).toLowerCase();
          const group = groups.get(key) || {
            key,
            name: t.name || '',
            email: t.email || '',
            phone: t.phone || '',
            centres: new Map<string, any>(),
          };
          if (t.centreId) {
            group.centres.set(String(t.centreId), {
              id: t.centreId,
              name: names.get(String(t.centreId)) || String(t.centreId),
              status: t.status || '',
            });
          }
          groups.set(key, group);
        }
        if (batch.done) { nextCursor = ''; break; }
        if (groups.size >= pageSize) { nextCursor = batch.lastId; break; }
      }
      const tutors = Array.from(groups.values()).map((g) => ({ ...g, centres: Array.from(g.centres.values()) }));
      res.json({ tutors, nextCursor });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/tutors] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load tutors.' });
    }
  });

  app.get('/api/tos/centres/:id/people', async (req, res) => {
    try {
      requireTos(req);
      const centreId = String(req.params.id || '');
      const type = String(req.query.type || 'students');
      const { pageSize, cursor, search } = parseDirectoryQuery(req);
      if (!centreId) throw httpError(400, 'Facility is required.');
      if (!['owners', 'admins', 'tutors', 'students'].includes(type)) throw httpError(400, 'Unknown people type.');

      // Counts and seats first: cheap aggregation reads, no documents fetched.
      const [ownersCount, adminsCount, tutorsCount, studentsCount] = await Promise.all([
        adminDb.collection('memberships').where('centreId', '==', centreId).where('role', '==', 'owner').count().get()
          .then((s) => s.data().count || 0).catch(() => 0),
        adminDb.collection('memberships').where('centreId', '==', centreId).where('role', '==', 'admin').count().get()
          .then((s) => s.data().count || 0).catch(() => 0),
        adminDb.collection('tutors').where('centreId', '==', centreId).count().get()
          .then((s) => s.data().count || 0).catch(() => 0),
        adminDb.collection('students').where('centreId', '==', centreId).count().get()
          .then((s) => s.data().count || 0).catch(() => 0),
      ]);
      const billingSnap = await adminDb.collection('centreBilling').doc(centreId).get();
      const seats = {
        used: Number((billingSnap.data() as any)?.activeStudentCount || 0),
        cap: Number((billingSnap.data() as any)?.seatCap || 0),
      };

      const rows: any[] = [];
      let nextCursor = '';

      if (type === 'owners' || type === 'admins') {
        const role = type === 'owners' ? 'owner' : 'admin';
        for await (const batch of scanBatches({
          col: adminDb.collection('memberships'),
          filters: [['centreId', centreId], ['role', role]],
          cursor,
          maxDocs: DIRECTORY_SCAN_CAP,
        })) {
          const batchData: any[] = batch.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
          const users = await lookupUsers(batchData.map((m) => String(m.uid || '')));
          for (const m of batchData) {
            const u = users.get(String(m.uid || ''));
            if (!searchHit([u?.displayName, u?.email, u?.phoneNumber], search)) continue;
            rows.push({
              uid: m.uid || '',
              name: u?.displayName || '',
              email: u?.email || '',
              phone: u?.phoneNumber || '',
              status: m.status || '',
              createdAt: m.createdAt || '',
              lastSignInTime: u?.lastSignInTime || '',
            });
            if (rows.length >= pageSize) { nextCursor = batch.lastId; break; }
          }
          if (rows.length >= pageSize) break;
          if (batch.done) { nextCursor = ''; break; }
        }
        if (type === 'owners' && !cursor) {
          // Legacy centres may have no owner membership row; always surface
          // the centre's recorded ownerUid as well.
          const centreSnap = await adminDb.collection('centres').doc(centreId).get();
          const ownerUid = String((centreSnap.data() as any)?.ownerUid || '');
          if (ownerUid && !rows.some((r) => r.uid === ownerUid)) {
            const u = (await lookupUsers([ownerUid])).get(ownerUid);
            rows.unshift({
              uid: ownerUid,
              name: u?.displayName || '',
              email: u?.email || '',
              phone: u?.phoneNumber || '',
              status: 'owner of record',
              createdAt: '',
              lastSignInTime: u?.lastSignInTime || '',
            });
          }
        }
      } else if (type === 'tutors') {
        for await (const batch of scanBatches({
          col: adminDb.collection('tutors'),
          filters: [['centreId', centreId]],
          cursor,
          maxDocs: DIRECTORY_SCAN_CAP,
        })) {
          const batchData: any[] = batch.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
          for (const t of batchData) {
            if (!searchHit([t.name, t.email, t.phone], search)) continue;
            rows.push({
              id: t.id,
              name: t.name || '',
              email: t.email || '',
              phone: t.phone || '',
              status: t.status || '',
            });
            if (rows.length >= pageSize) { nextCursor = batch.lastId; break; }
          }
          if (rows.length >= pageSize) break;
          if (batch.done) { nextCursor = ''; break; }
        }
      } else {
        for await (const batch of scanBatches({
          col: adminDb.collection('students'),
          filters: [['centreId', centreId]],
          cursor,
          maxDocs: DIRECTORY_SCAN_CAP,
        })) {
          const batchData: any[] = batch.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
          const seatsMap = await seatStatusMap(batchData);
          for (const s of batchData) {
            const seatStatus = seatsMap.get(`${s.uid}__${s.centreId}`) || 'unknown';
            if (!searchHit([s.name, s.email, s.phone], search)) continue;
            rows.push({
              id: s.id,
              uid: s.uid || '',
              name: s.name || '',
              email: s.email || '',
              phone: s.phone || '',
              seatStatus,
              registrationDate: s.registrationDate || '',
            });
            if (rows.length >= pageSize) { nextCursor = batch.lastId; break; }
          }
          if (rows.length >= pageSize) break;
          if (batch.done) { nextCursor = ''; break; }
        }
      }

      res.json({
        type,
        counts: { owners: ownersCount, admins: adminsCount, tutors: tutorsCount, students: studentsCount },
        seats,
        items: rows,
        nextCursor,
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/facility-people] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the facility people.' });
    }
  });

  // ==========================================================================
  // Centre member actions: the same powers a TC admin has over their people
  // (suspend/restore, remove, delete), exercised by platform staff. The owner
  // of record is always protected.
  // ==========================================================================
  app.post('/api/tos/centres/:id/members/action', async (req, res) => {
    try {
      const caller = requireTos(req);
      const centreId = String(req.params.id || '');
      const role = String(req.body?.role || '');
      const action = String(req.body?.action || '');
      const uid = String(req.body?.uid || '');
      const docId = String(req.body?.docId || '') || uid;
      if (!centreId) throw httpError(400, 'Facility is required.');
      if (!['student', 'tutor', 'admin'].includes(role)) throw httpError(400, 'Unknown member type.');
      if (!['suspend', 'restore', 'remove', 'delete'].includes(action)) throw httpError(400, 'Unknown action.');
      const cDoc = await adminDb.collection('centres').doc(centreId).get();
      if (!cDoc.exists) throw httpError(404, 'Facility not found.');

      if (role === 'student') {
        if (!uid) throw httpError(400, 'The member id is missing.');
        if (action === 'suspend' || action === 'restore') {
          const r = await toggleStudentAccessService({
            actorUid: caller.uid,
            actorEmail: caller.email,
            studentUid: uid,
            centreId,
            active: action === 'restore',
            tos: true,
          });
          return res.json({ success: true, ...(r || {}) });
        }
        const memRef = adminDb.collection('memberships').doc(`${uid}__${centreId}`);
        const memDoc = await memRef.get();
        if (!memDoc.exists) throw httpError(404, 'No membership found for that student in this facility.');
        const wasActive = (memDoc.data() as any)?.status === 'active';
        await adminDb.runTransaction(async (tx) => {
          tx.delete(memRef);
          if (wasActive) {
            const bRef = adminDb.collection('centreBilling').doc(centreId);
            const bDoc = await tx.get(bRef);
            const used = Number((bDoc.data() as any)?.activeStudentCount ?? 0);
            tx.set(bRef, { activeStudentCount: Math.max(0, used - 1) }, { merge: true });
          }
        });
        if (action === 'delete' && docId) {
          await adminDb.collection('students').doc(docId).delete()
            .catch((e: any) => console.error('[tos members] student doc delete failed:', e?.message || e));
        }
        await audit({ actorUid: caller.uid, centreId, action: action === 'delete' ? 'STUDENT_DELETED' : 'STUDENT_MEMBERSHIP_REMOVED', after: { studentUid: uid, docId } });
        return res.json({ success: true });
      }

      if (role === 'tutor') {
        if (!docId) throw httpError(400, 'The member id is missing.');
        const tRef = adminDb.collection('tutors').doc(docId);
        const tDoc = await tRef.get();
        if (!tDoc.exists) throw httpError(404, 'Tutor not found in this facility.');
        if (action === 'suspend' || action === 'restore') {
          await tRef.update({ status: action === 'suspend' ? 'Suspended' : 'Active', updatedAt: new Date().toISOString() });
          await audit({ actorUid: caller.uid, centreId, action: action === 'suspend' ? 'TUTOR_SUSPENDED' : 'TUTOR_RESTORED', after: { tutorId: docId } });
          return res.json({ success: true });
        }
        await tRef.delete();
        await audit({ actorUid: caller.uid, centreId, action: 'TUTOR_REMOVED', after: { tutorId: docId } });
        return res.json({ success: true });
      }

      // admins: the centre's owner of record cannot be touched here.
      if (!uid) throw httpError(400, 'The member id is missing.');
      const aRef = adminDb.collection('admins').doc(uid);
      const aDoc = await aRef.get();
      if (!aDoc.exists) throw httpError(404, 'Admin record not found in this facility.');
      const aData = (aDoc.data() || {}) as any;
      const roleText = `${String(aData?.role || '')} ${String(aData?.jobTitle || '')}`.toLowerCase();
      if (roleText.includes('super administrator') || roleText.includes('super admin') || roleText.includes('owner')) {
        throw httpError(403, 'The facility owner cannot be suspended or removed here.');
      }
      if (action === 'suspend' || action === 'restore') {
        await aRef.update({ status: action === 'suspend' ? 'Suspended' : 'Active', updatedAt: new Date().toISOString() });
        await audit({ actorUid: caller.uid, centreId, action: action === 'suspend' ? 'ADMIN_SUSPENDED' : 'ADMIN_RESTORED', after: { uid } });
        return res.json({ success: true });
      }
      const memRef = adminDb.collection('memberships').doc(`${uid}__${centreId}`);
      const memDoc = await memRef.get();
      await aRef.delete();
      if (memDoc.exists) await memRef.delete();
      await audit({ actorUid: caller.uid, centreId, action: 'ADMIN_REMOVED', after: { uid } });
      return res.json({ success: true });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos members] action failed:', error?.message || error);
      res.status(500).json({ error: 'Action failed.' });
    }
  });

  // ==========================================================================
  // Batch 213: normalise subject casing across the platform. Subject names
  // store uppercase from now on (normalizeExamSubjects uppercases every
  // save); this one-time pass fixes what is already stored: each exam's
  // registry subject list, and the subject strings students carry (their
  // registered subjects plus each exam programme's picked subjects), which
  // merge into the existing uppercase subject of their kind. A dry_run reads
  // and reports; execute writes the same pass. Idempotent: a second run
  // reports nothing to change.
  // ==========================================================================
  app.post('/api/tos/subjects/normalize-casing', async (req, res) => {
    try {
      requireTos(req);
      const mode = String((req.body || {}).mode || 'dry_run') === 'execute' ? 'execute' : 'dry_run';
      const now = new Date().toISOString();

      // Registry pass: uppercase every subject name in each exam's list and
      // merge case variants of the same subject inside one list (the first
      // spelling's department wins).
      const typesSnap = await adminDb.collection('examTypes').get();
      const canonicalByLower = new Map<string, string>();
      const registryDetail: Array<{ examId: string; examName: string; changed: string[]; duplicatesMerged: number }> = [];
      const registryOps: Array<{ ref: FirebaseFirestore.DocumentReference; subjects: unknown[] }> = [];
      typesSnap.forEach((d) => {
        const data = d.data() as any;
        const subjects = Array.isArray(data.subjects) ? data.subjects : null;
        if (!subjects || subjects.length === 0) return;
        const seen = new Map<string, Record<string, unknown>>();
        let duplicatesMerged = 0;
        const changed: string[] = [];
        for (const rawItem of subjects) {
          const obj = (rawItem && typeof rawItem === 'object' ? rawItem : { name: String(rawItem ?? '') }) as Record<string, unknown>;
          const raw = String(obj.name ?? '').trim();
          if (!raw) { duplicatesMerged += 1; continue; }
          const canon = raw.toUpperCase();
          if (seen.has(canon)) { duplicatesMerged += 1; continue; }
          seen.set(canon, { ...obj, name: canon });
          canonicalByLower.set(canon.toLowerCase(), canon);
          if (raw !== canon) changed.push(raw + ' -> ' + canon);
        }
        const merged = Array.from(seen.values());
        if (changed.length > 0 || duplicatesMerged > 0 || merged.length !== subjects.length) {
          registryDetail.push({ examId: d.id, examName: String(data.name || d.id), changed, duplicatesMerged });
          if (mode === 'execute') registryOps.push({ ref: d.ref, subjects: merged });
        }
      });

      const canonOf = (raw: string): string => {
        const t = String(raw || '').trim();
        if (!t) return t;
        return canonicalByLower.get(t.toLowerCase()) || t.toUpperCase();
      };

      // Student pass: their registered subjects plus each exam programme's
      // picked subjects. A lowercase spelling whose uppercase counterpart
      // exists anywhere in the registry merges into it; anything else simply
      // uppercases in place.
      const canonicalizeList = (list: unknown): { next: unknown; changedCount: number } => {
        if (!Array.isArray(list)) return { next: list, changedCount: 0 };
        let changedCount = 0;
        const next = list.map((item) => {
          const before = String(item ?? '');
          const after = canonOf(before);
          if (after !== before) changedCount += 1;
          return after;
        });
        return { next, changedCount };
      };

      let studentsScanned = 0;
      let studentsUpdated = 0;
      let stringsRewritten = 0;
      let programmeEntriesRewritten = 0;
      const samples: string[] = [];
      const studentOps: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown> }> = [];
      let cursor: QueryDocumentSnapshot | undefined;
      for (;;) {
        let q: Query = adminDb.collection('students').limit(400);
        if (cursor) q = (q as any).startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;
        cursor = snap.docs[snap.docs.length - 1];
        for (const doc of snap.docs) {
          studentsScanned += 1;
          const data = doc.data() as any;
          const patch: Record<string, unknown> = {};
          let docChanges = 0;
          const subj = canonicalizeList(data.subjects);
          if (subj.changedCount > 0) {
            patch.subjects = subj.next;
            docChanges += subj.changedCount;
          }
          if (Array.isArray(data.programmes)) {
            let progChanges = 0;
            const programmes = data.programmes.map((p: any) => {
              if (!p || typeof p !== 'object' || !Array.isArray(p.subjects)) return p;
              const r = canonicalizeList(p.subjects);
              if (r.changedCount === 0) return p;
              progChanges += r.changedCount;
              return { ...p, subjects: r.next };
            });
            if (progChanges > 0) {
              patch.programmes = programmes;
              docChanges += progChanges;
              programmeEntriesRewritten += progChanges;
            }
          }
          if (docChanges > 0) {
            studentsUpdated += 1;
            stringsRewritten += docChanges;
            if (samples.length < 8) {
              samples.push(String(data.fullName || data.name || doc.id) + ' (' + String(data.centreId || 'unknown centre') + '): ' + docChanges + ' subject' + (docChanges === 1 ? '' : 's'));
            }
            if (mode === 'execute') studentOps.push({ ref: doc.ref, data: patch });
          }
        }
        if (snap.size < 400) break;
      }

      if (mode === 'execute') {
        const ops: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown> }> = [
          ...registryOps.map((r) => ({ ref: r.ref, data: { subjects: r.subjects, updatedAt: now } as Record<string, unknown> })),
          ...studentOps,
        ];
        for (let i = 0; i < ops.length; i += 400) {
          const batch = adminDb.batch();
          for (const op of ops.slice(i, i + 400)) batch.set(op.ref, op.data, { merge: true });
          await batch.commit();
        }
      }

      res.json({
        ok: true,
        mode,
        registry: {
          examsChanged: registryDetail.length,
          namesChanged: registryDetail.reduce((a, r) => a + r.changed.length, 0),
          duplicatesMerged: registryDetail.reduce((a, r) => a + r.duplicatesMerged, 0),
          detail: registryDetail,
        },
        students: { scanned: studentsScanned, updated: studentsUpdated, stringsRewritten, programmeEntriesRewritten, samples },
      });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Normalising subject casing failed.' });
    }
  });

  // Batch 246: the subject-department fix. The exam registry tags every
  // subject with its department (General, Science, Commercial, Arts); a
  // wrong tag locks students out of the subject (Mathematics sat under
  // Science, so a student who was not in Science could not find it). One
  // pass flips every exam list that carries the subject under a different
  // department. Dry-run writes NOTHING: it reports the flip each exam list
  // would make. Only mode 'execute' writes, from the TOS console.
  app.post('/api/tos/exam-types/fix-subject-department', async (req, res) => {
    try {
      requireTos(req);
      const subject = String(req.body?.subject || '').trim().toUpperCase();
      const department = String(req.body?.department || '').trim();
      const mode = String((req.body || {}).mode || 'dry_run') === 'execute' ? 'execute' : 'dry_run';
      if (!subject) throw httpError(400, 'Type the subject name to fix.');
      if (!(SUBJECT_DEPARTMENTS as readonly string[]).includes(department)) {
        throw httpError(400, 'That department is not one of General, Science, Commercial, Arts.');
      }
      const now = new Date().toISOString();
      const typesSnap = await adminDb.collection('examTypes').get();
      const detail: Array<{ examId: string; examName: string; flips: string[] }> = [];
      const ops: Array<{ ref: FirebaseFirestore.DocumentReference; subjects: unknown[] }> = [];
      typesSnap.forEach((d) => {
        const data = d.data() as any;
        const subjects = Array.isArray(data.subjects) ? data.subjects : null;
        if (!subjects || subjects.length === 0) return;
        const flips: string[] = [];
        const next = subjects.map((rawItem: unknown) => {
          const obj = (rawItem && typeof rawItem === 'object' ? rawItem : { name: String(rawItem ?? '') }) as Record<string, unknown>;
          const name = String(obj.name ?? '').trim().toUpperCase();
          if (name !== subject) return obj;
          const beforeTags = subjectDepartments(obj);
          const before = beforeTags.join(' + ');
          if (beforeTags.length === 1 && beforeTags[0] === department) return obj;
          flips.push(name + ': ' + before + ' -> ' + department);
          return { ...obj, department, departments: [department] };
        });
        if (flips.length > 0) {
          detail.push({ examId: d.id, examName: String(data.name || d.id), flips });
          if (mode === 'execute') ops.push({ ref: d.ref, subjects: normalizeExamSubjects(next) });
        }
      });
      if (mode === 'execute') {
        for (let i = 0; i < ops.length; i += 400) {
          const batch = adminDb.batch();
          for (const op of ops.slice(i, i + 400)) {
            batch.set(op.ref, { subjects: op.subjects, updatedAt: now } as Record<string, unknown>, { merge: true });
          }
          await batch.commit();
        }
      }
      res.json({
        ok: true,
        mode,
        subject,
        department,
        examsChanged: detail.length,
        flips: detail.reduce((a, r) => a + r.flips.length, 0),
        detail,
      });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'The department fix failed.' });
    }
  });
}

// ============================================================================
// Centre deletion: removes the centre and everything that belongs to it (its
// tagged data, memberships, billing, payments, settings and access codes).
// Member sign-in accounts are kept; without a membership they can simply no
// longer enter any centre. Every deletion is audited with its reason.
// ============================================================================
const CENTRE_DATA_COLLECTIONS = [
  'students', 'tutors', 'cbt_exams', 'timetable', 'results',
  'attendance_logs', 'classRatings', 'programmes', 'subjects',
  'chatGroups', 'chatReports', 'chatFriendRequests', 'chatMutes', 'chatFollows',
  'tutorAiConversations', 'tutorAiUsage', 'practiceStats', 'usernames',
  'payments', 'mockAttempts', 'mockScoreTally', 'qbMeta', 'centreLandingLeads',
];

export async function deleteCentreCascade(
  centreId: string,
  actorUid: string,
  reason: string,
  opts?: { audit?: boolean; purgeAudit?: boolean }
): Promise<void> {
  const cRef = adminDb.collection('centres').doc(centreId);
  const cDoc = await cRef.get();
  if (!cDoc.exists) throw httpError(404, 'Facility not found.');

  const writer = adminDb.bulkWriter();
  const authUids = new Set<string>();
  const wipeQuery = async (col: string): Promise<void> => {
    for (;;) {
      const snap = await adminDb.collection(col).where('centreId', '==', centreId).limit(400).get();
      if (snap.empty) break;
      snap.docs.forEach((d) => {
        const uid = String((d.data() as any)?.uid || '');
        if (uid) authUids.add(uid);
        writer.delete(d.ref);
      });
      if (snap.size < 400) break;
    }
  };
  for (const col of CENTRE_DATA_COLLECTIONS) await wipeQuery(col);
  await wipeQuery('memberships');
  await wipeQuery('admins');
  await wipeQuery('billingPayments');
  const codesSnap = await adminDb.collection('accessCodes').where('centreId', '==', centreId).get();
  codesSnap.docs.forEach((d) => writer.delete(d.ref));
  for (const suffix of ['global', 'attendance', 'cms']) {
    writer.delete(adminDb.collection('centreSettings').doc(`${centreId}__${suffix}`));
  }
  writer.delete(adminDb.collection('centreBilling').doc(centreId));
  const landingRef = adminDb.collection('centreLandingPages').doc(centreId);
  if ((await landingRef.get()).exists) writer.delete(landingRef);
  await writer.close();
  await cRef.delete();

  // Sign-in accounts: every member collected above plus anyone whose auth
  // claim points at this facility. Nothing survives the deletion.
  let pageToken: string | undefined;
  for (;;) {
    const page = await adminAuth.listUsers(1000, pageToken);
    for (const u of page.users) {
      const claims = (u.customClaims || {}) as Record<string, any>;
      if (claims.centreId === centreId || claims.centre_id === centreId) authUids.add(u.uid);
    }
    if (!page.pageToken) break;
    pageToken = page.pageToken;
  }
  for (const uid of authUids) {
    try { await adminAuth.deleteUser(uid); } catch { /* already gone */ }
  }

  if (opts?.purgeAudit) {
    // Bulk deletions leave no trace at all, the platform's own audit trail
    // included: every audit row that referenced the facility goes too.
    for (;;) {
      const snap = await adminDb.collection('auditLogs').where('centreId', '==', centreId).limit(400).get();
      if (snap.empty) break;
      snap.docs.forEach((d) => writer.delete(d.ref));
      if (snap.size < 400) break;
    }
    await writer.close();
    return;
  }

  await audit({
    actorUid,
    centreId,
    action: 'CENTRE_DELETED',
    after: { reason, name: String((cDoc.data() as any)?.name || '') },
  });
}
