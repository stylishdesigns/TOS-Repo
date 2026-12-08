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
}
