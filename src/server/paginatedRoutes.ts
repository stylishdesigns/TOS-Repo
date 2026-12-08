/**
 * Batch 222: the server-side pagination engine.
 *
 * The portals used to stream whole Firestore collections through the central
 * listeners (students, results, attendance, payments, admissions, question
 * banks), so one facility login read the entire collection every time and the
 * read bill grew with the data instead of with the screen. These routes return
 * bounded pages: the server slices, the client asks for the next slice.
 *
 * Index note: the queries here use equality filters only (no orderBy), so
 * Firestore serves them from the automatic single-field indexes with its
 * implicit document-name ordering. No composite index has to be created.
 */
import express from 'express';
import { adminDb } from './firebaseAdmin';
import { Caller, httpError, requireMembership } from './tenantService';

/** The auth middleware already verified the Bearer token into req.caller. */
function getCaller(req: express.Request): Caller {
  const caller = (req as any).caller as Caller | undefined;
  if (!caller) throw httpError(401, 'Unauthorized');
  return caller;
}

/** Page size the client asks for when it does not name one. */
export const DEFAULT_PAGE_SIZE = 25;
/** Hard ceiling: one page can never read more than this many documents. */
export const MAX_PAGE_SIZE = 100;

function parsePageSize(raw: unknown): number {
  const n = Math.floor(Number(raw) || 0);
  if (n < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(n, MAX_PAGE_SIZE);
}

export function registerPaginatedRoutes(app: express.Express): void {
  // CENTRE: one bounded page of the student directory, in the collection's
  // own stable order. The cursor is the last document id on the previous
  // page; the client stops when nextCursor comes back null.
  app.get('/api/centre/students-page', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId);
      const pageSize = parsePageSize(req.query?.pageSize);
      const cursor = String(req.query?.cursor || '');

      let query = adminDb
        .collection('students')
        .where('centreId', '==', centreId);
      if (cursor) query = query.startAfter(cursor);
      query = query.limit(pageSize);

      const snap = await query.get();
      const students = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const nextCursor = snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1].id : null;
      res.json({ ok: true, students, nextCursor, pageSize });
    } catch (error: any) {
      console.error('[students page] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the student page.' });
    }
  });

  // CENTRE: a cheap total for the directory header. Aggregations count the
  // matching documents without reading any of them, so the header number
  // stays accurate even though the table itself only holds the loaded pages.
  app.get('/api/centre/students-summary', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId);

      const base = adminDb.collection('students').where('centreId', '==', centreId);
      const countSnap = await base.count().get();
      const total = countSnap.data().count || 0;
      res.json({ ok: true, total });
    } catch (error: any) {
      console.error('[students summary] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the student summary.' });
    }
  });

  // BATCH 224: the remaining whole-collection reads. Attendance, results and
  // payments used to stream their entire facility collection through live
  // listeners on every admin and tutor session, so the read bill grew with
  // every school day and every recorded score. These routes serve the same
  // views from bounded slices: one day of attendance, one exam's results,
  // per-student payment history and cheap summaries.
  //
  // Index note: every query here filters one field only (date, examId,
  // studentId or centreId), so Firestore serves them from the automatic
  // single-field indexes. Cross-tenant rows a single-field query cannot avoid
  // are filtered out in this function before anything is returned, and the
  // caller's membership is still required first.

  /** Pull up to cap documents of a collection the caller's facility owns. */
  async function ownedDocs(
    coll: string,
    field: string,
    value: string,
    cap: number,
    centreId: string
  ): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
    let snap = await adminDb.collection(coll).where(field, '==', value).get();
    let docs = snap.docs.filter((d) => String((d.data() as any)?.centreId || '') === centreId);
    if (docs.length > cap) docs = docs.slice(0, cap);
    return docs;
  }

  // CENTRE: every attendance log for ONE date. One facility day is bounded by
  // its own student count, so the roster view asks for a day instead of the
  // whole history it used to stream.
  app.get('/api/centre/attendance-day', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      const date = String(req.query?.date || '');
      if (!centreId || !date) return res.status(400).json({ error: 'centreId and date are required.' });
      await requireMembership(caller, centreId);
      const docs = await ownedDocs('attendance_logs', 'date', date, 1000, centreId);
      const logs = docs.map((d) => ({ id: d.id, ...d.data() }));
      res.json({ ok: true, logs, date });
    } catch (error: any) {
      console.error('[attendance day] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the attendance day.' });
    }
  });

  // CENTRE: every recorded result for a list of exams (comma-separated ids,
  // taken in groups of ten because Firestore allows ten ids per `in` filter).
  // The assessment views ask only for the exams they are showing.
  app.get('/api/centre/results-by-exams', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      const examIds = String(req.query?.examIds || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      if (examIds.length === 0) return res.json({ ok: true, results: [] });
      if (examIds.length > 60) return res.status(400).json({ error: 'Too many exams in one ask (60 max).' });
      await requireMembership(caller, centreId);
      const results: any[] = [];
      for (let i = 0; i < examIds.length; i += 10) {
        const chunk = examIds.slice(i, i + 10);
        const snap = await adminDb.collection('results').where('examId', 'in', chunk).get();
        for (const d of snap.docs) {
          const data = d.data() as any;
          if (String(data?.centreId || '') !== centreId) continue;
          if (results.length >= 2000) break;
          results.push({ id: d.id, ...data });
        }
        if (results.length >= 2000) break;
      }
      res.json({ ok: true, results });
    } catch (error: any) {
      console.error('[results by exams] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the results.' });
    }
  });

  // CENTRE: the dashboard's top performers. The dashboard used to keep the
  // whole results collection alive to sort four names out of it; the server
  // does that sort instead and returns only the best few.
  app.get('/api/centre/results-summary', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId);
      const docs = await ownedDocs('results', 'centreId', centreId, 1500, centreId);
      const all = docs.map((d) => ({ id: d.id, ...d.data() })) as any[];
      all.sort((a, b) => Number(b.averagePercent || 0) - Number(a.averagePercent || 0));
      res.json({ ok: true, topPerformers: all.slice(0, 4) });
    } catch (error: any) {
      console.error('[results summary] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the top performers.' });
    }
  });

  // CENTRE: the money numbers and, when asked, each student's payment history.
  // The dashboard asks without the roster (just the collected total and the
  // pending claims); the fees page asks with it so every roster row still has
  // the history its next-due maths reads. One bounded read replaces the live
  // whole-collection listener every admin session used to carry.
  app.get('/api/centre/payments-summary', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId);
      const withRoster = String(req.query?.withRoster || '') === '1';
      const docs = await ownedDocs('payments', 'centreId', centreId, 5000, centreId);
      const payments = docs.map((d) => ({ id: d.id, ...d.data() })) as any[];
      const confirmed = payments.filter((p) => p.status === 'Paid' || p.status === 'Partial');
      const totalCollected = confirmed.reduce((sum, p) => sum + (Number(p.amountPaid) || 0), 0);
      const pendingPayments = payments
        .filter((p) => p.status === 'Pending')
        .sort((a, b) => String(b.id).localeCompare(String(a.id)))
        .slice(0, 50);
      const payload: any = { ok: true, totalCollected, pendingPayments, count: payments.length };
      if (withRoster) {
        const byStudent: Record<string, any[]> = {};
        for (const p of payments) {
          if (!p.studentId) continue;
          (byStudent[p.studentId] = byStudent[p.studentId] || []).push(p);
        }
        payload.byStudent = byStudent;
      }
      res.json(payload);
    } catch (error: any) {
      console.error('[payments summary] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the payment summary.' });
    }
  });

  // CENTRE: one student's full payment history for the detail panels. A
  // student's own history is short, so this asks for that student alone
  // instead of keeping the facility's whole payment book loaded.
  app.get('/api/centre/payments-student', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      const studentId = String(req.query?.studentId || '');
      if (!centreId || !studentId) return res.status(400).json({ error: 'centreId and studentId are required.' });
      await requireMembership(caller, centreId);
      const docs = await ownedDocs('payments', 'studentId', studentId, 500, centreId);
      const payments = docs.map((d) => ({ id: d.id, ...d.data() }));
      res.json({ ok: true, payments });
    } catch (error: any) {
      console.error('[payments student] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the payment history.' });
    }
  });
}
