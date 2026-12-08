/**
 * Batch 224: the client side of the server-sliced attendance, results and
 * payments reads.
 *
 * The admin and tutor portals used to keep the facility's whole attendance
 * history, whole results collection and whole payment book alive through the
 * central listeners, so every session streamed everything and the read bill
 * grew with every school day. Each view now asks the server for exactly the
 * slice it shows: one attendance date, one exam's results, one student's
 * payment history and cheap summaries for the money numbers. Results live in
 * this module's cache per exam, so scrolling between exams does not re-read
 * them until a change invalidates the cache.
 */
import { useEffect, useState } from 'react';
import type { AttendanceLog, PaymentRecord, StudentResult } from '../types';

const authHeaders = async (user: any): Promise<Record<string, string>> => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${await user.getIdToken()}`,
});

async function fetchJson(user: any, path: string) {
  const res = await fetch(path, { headers: await authHeaders(user) });
  if (!res.ok) {
    let message = 'Could not reach the server.';
    try {
      const body = await res.json();
      if (body?.error) message = String(body.error);
    } catch { /* keep the default message */ }
    throw new Error(message);
  }
  return res.json();
}

/* ------------------------------------------------------------------ */
/* Shared notify machinery                                             */
/* ------------------------------------------------------------------ */

const listeners = new Set<() => void>();
let version = 0;
const notify = () => {
  version += 1;
  listeners.forEach((l) => l());
};
const dayKey = (centreId: string, date: string) => `day:${centreId || 'none'}:${date}`;
const examKey = (centreId: string, examId: string) => `exam:${centreId || 'none'}:${examId}`;
const rsumKey = (centreId: string) => `rsum:${centreId || 'none'}`;
const psumKey = (centreId: string) => `psum:${centreId || 'none'}`;
const spayKey = (centreId: string, studentId: string) => `spay:${centreId || 'none'}:${studentId}`;

/* ------------------------------------------------------------------ */
/* Attendance: one date at a time                                      */
/* ------------------------------------------------------------------ */

interface AttendanceDayCache {
  logs: AttendanceLog[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
}
const dayCaches = new Map<string, AttendanceDayCache>();
const emptyDay = (): AttendanceDayCache => ({ logs: [], loading: false, loaded: false, error: null });

export async function ensureAttendanceDay(user: any, centreId: string, date: string, force = false): Promise<void> {
  if (!user || !centreId || !date) return;
  const key = dayKey(centreId, date);
  const cache = dayCaches.get(key);
  if (cache?.loading) return;
  if (!force && cache?.loaded) return;
  dayCaches.set(key, { ...emptyDay(), loading: true });
  notify();
  try {
    const data = await fetchJson(
      user,
      `/api/centre/attendance-day?centreId=${encodeURIComponent(centreId)}&date=${encodeURIComponent(date)}`
    );
    const logs: AttendanceLog[] = Array.isArray(data.logs) ? data.logs : [];
    dayCaches.set(key, { logs, loading: false, loaded: true, error: null });
  } catch (err: any) {
    dayCaches.set(key, { ...emptyDay(), loaded: true, error: String(err?.message || 'Could not load attendance.') });
  }
  notify();
}

/** Drop cached attendance so the next render asks the server again. One
 * date may be named (a clock-in invalidates today only); none clears all. */
export function invalidateAttendanceDay(date?: string) {
  for (const key of Array.from(dayCaches.keys())) {
    if (date && !key.endsWith(`:${date}`)) continue;
    dayCaches.set(key, emptyDay());
  }
  notify();
}

export function useAttendanceDay(centreId: string | null | undefined, date: string, user: any) {
  const key = dayKey(centreId || '', date);
  const [snap, setSnap] = useState<AttendanceDayCache>(() => dayCaches.get(key) || emptyDay());
  useEffect(() => {
    const sync = () => setSnap(dayCaches.get(key) || emptyDay());
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, [key]);
  useEffect(() => {
    if (!centreId || !user || !date) return;
    if (!snap.loaded || snap.error) ensureAttendanceDay(user, centreId, date, !!snap.error);
  }, [centreId, user, date, snap.loaded, snap.error]);
  return snap;
}

/* ------------------------------------------------------------------ */
/* Results: one exam's results at a time                               */
/* ------------------------------------------------------------------ */

interface ExamResultsCache {
  results: StudentResult[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
}
const examCaches = new Map<string, ExamResultsCache>();
const emptyExam = (): ExamResultsCache => ({ results: [], loading: false, loaded: false, error: null });
const examFetches = new Set<string>();

/** Ask the server for every exam id the view still lacks, in groups of ten. */
export async function ensureExamResults(user: any, centreId: string, examIds: string[]): Promise<void> {
  if (!user || !centreId || !examIds.length) return;
  const missing = examIds.filter((id) => {
    const cache = examCaches.get(examKey(centreId, id));
    return !cache || (!cache.loaded && !cache.loading && !examFetches.has(examKey(centreId, id)));
  });
  if (missing.length === 0) return;
  for (let i = 0; i < missing.length; i += 10) {
    const chunk = missing.slice(i, i + 10);
    for (const id of chunk) {
      examCaches.set(examKey(centreId, id), { ...emptyExam(), loading: true });
      examFetches.add(examKey(centreId, id));
    }
    notify();
    try {
      const data = await fetchJson(
        user,
        `/api/centre/results-by-exams?centreId=${encodeURIComponent(centreId)}&examIds=${encodeURIComponent(chunk.join(','))}`
      );
      const results: StudentResult[] = Array.isArray(data.results) ? data.results : [];
      const byExam = new Map<string, StudentResult[]>();
      for (const r of results) {
        if (!r.examId) continue;
        const list = byExam.get(r.examId) || [];
        list.push(r);
        byExam.set(r.examId, list);
      }
      for (const id of chunk) {
        examCaches.set(examKey(centreId, id), {
          results: byExam.get(id) || [],
          loading: false,
          loaded: true,
          error: null,
        });
        examFetches.delete(examKey(centreId, id));
      }
    } catch (err: any) {
      for (const id of chunk) {
        examCaches.set(examKey(centreId, id), {
          ...emptyExam(),
          loaded: true,
          error: String(err?.message || 'Could not load results.'),
        });
        examFetches.delete(examKey(centreId, id));
      }
    }
    notify();
  }
}

/** Drop every cached exam result so the next render asks the server again. */
export function invalidateExamResults() {
  examCaches.forEach((_v, key) => examCaches.set(key, emptyExam()));
  invalidateResultsSummary();
  notify();
}

export function useExamResults(centreId: string | null | undefined, examIds: string[], user: any) {
  const examKeyStr = (examIds || []).join(',');
  const [, setTick] = useState(0);
  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, []);
  useEffect(() => {
    if (!centreId || !user) return;
    ensureExamResults(user, centreId, examIds || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centreId, user, examKeyStr]);
  const byExam: Record<string, StudentResult[]> = {};
  let loading = false;
  let error: string | null = null;
  for (const id of examIds || []) {
    const cache = examCaches.get(examKey(centreId || '', id));
    if (cache) {
      byExam[id] = cache.results;
      if (cache.loading) loading = true;
      if (cache.error && !error) error = cache.error;
    } else {
      byExam[id] = [];
      loading = true;
    }
  }
  return { byExam, loading, error };
}

/* ------------------------------------------------------------------ */
/* Results summary: the dashboard's top performers                     */
/* ------------------------------------------------------------------ */

interface ResultsSummaryCache {
  topPerformers: StudentResult[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
}
const rsumCaches = new Map<string, ResultsSummaryCache>();
const emptyRsum = (): ResultsSummaryCache => ({ topPerformers: [], loading: false, loaded: false, error: null });

export async function ensureResultsSummary(user: any, centreId: string, force = false): Promise<void> {
  if (!user || !centreId) return;
  const key = rsumKey(centreId);
  const cache = rsumCaches.get(key);
  if (cache?.loading) return;
  if (!force && cache?.loaded) return;
  rsumCaches.set(key, { ...emptyRsum(), loading: true });
  notify();
  try {
    const data = await fetchJson(user, `/api/centre/results-summary?centreId=${encodeURIComponent(centreId)}`);
    rsumCaches.set(key, {
      topPerformers: Array.isArray(data.topPerformers) ? data.topPerformers : [],
      loading: false,
      loaded: true,
      error: null,
    });
  } catch (err: any) {
    rsumCaches.set(key, { ...emptyRsum(), loaded: true, error: String(err?.message || 'Could not load the top performers.') });
  }
  notify();
}

export function invalidateResultsSummary() {
  rsumCaches.forEach((_v, key) => rsumCaches.set(key, emptyRsum()));
  notify();
}

export function useResultsSummary(centreId: string | null | undefined, user: any) {
  const key = rsumKey(centreId || '');
  const [snap, setSnap] = useState<ResultsSummaryCache>(() => rsumCaches.get(key) || emptyRsum());
  useEffect(() => {
    const sync = () => setSnap(rsumCaches.get(key) || emptyRsum());
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, [key]);
  useEffect(() => {
    if (!centreId || !user) return;
    if (!snap.loaded || snap.error) ensureResultsSummary(user, centreId, !!snap.error);
  }, [centreId, user, snap.loaded, snap.error]);
  return snap;
}

/* ------------------------------------------------------------------ */
/* Payments: the money summary and one student's history               */
/* ------------------------------------------------------------------ */

interface PaymentsSummaryCache {
  totalCollected: number;
  pendingPayments: PaymentRecord[];
  byStudent: Record<string, PaymentRecord[]> | null;
  rosterLoaded: boolean;
  loading: boolean;
  loaded: boolean;
  error: string | null;
}
const psumCaches = new Map<string, PaymentsSummaryCache>();
const emptyPsum = (): PaymentsSummaryCache => ({
  totalCollected: 0,
  pendingPayments: [],
  byStudent: null,
  rosterLoaded: false,
  loading: false,
  loaded: false,
  error: null,
});

export async function ensurePaymentsSummary(user: any, centreId: string, withRoster = false, force = false): Promise<void> {
  if (!user || !centreId) return;
  const key = psumKey(centreId);
  const cache = psumCaches.get(key);
  if (cache?.loading) return;
  if (!force && cache?.loaded && (cache.rosterLoaded || !withRoster)) return;
  psumCaches.set(key, { ...emptyPsum(), loading: true });
  notify();
  try {
    const data = await fetchJson(
      user,
      `/api/centre/payments-summary?centreId=${encodeURIComponent(centreId)}${withRoster ? '&withRoster=1' : ''}`
    );
    psumCaches.set(key, {
      totalCollected: Number(data.totalCollected) || 0,
      pendingPayments: Array.isArray(data.pendingPayments) ? data.pendingPayments : [],
      byStudent: data.byStudent && typeof data.byStudent === 'object' ? data.byStudent : null,
      rosterLoaded: withRoster,
      loading: false,
      loaded: true,
      error: null,
    });
  } catch (err: any) {
    psumCaches.set(key, { ...emptyPsum(), loaded: true, error: String(err?.message || 'Could not load the payment summary.') });
  }
  notify();
}

/** Drop every cached payment read so the next render asks the server again. */
export function invalidatePayments() {
  psumCaches.forEach((_v, key) => psumCaches.set(key, emptyPsum()));
  spayCaches.forEach((_v, key) => spayCaches.set(key, emptySpay()));
  notify();
}

export function usePaymentsSummary(centreId: string | null | undefined, user: any, withRoster = false) {
  const key = psumKey(centreId || '');
  const [snap, setSnap] = useState<PaymentsSummaryCache>(() => psumCaches.get(key) || emptyPsum());
  useEffect(() => {
    const sync = () => setSnap(psumCaches.get(key) || emptyPsum());
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, [key]);
  useEffect(() => {
    if (!centreId || !user) return;
    const needsRoster = withRoster && !snap.rosterLoaded;
    if (!snap.loaded || snap.error || needsRoster) ensurePaymentsSummary(user, centreId, withRoster, !!snap.error);
  }, [centreId, user, withRoster, snap.loaded, snap.error, snap.rosterLoaded]);
  return snap;
}

interface StudentPaymentsCache {
  payments: PaymentRecord[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
}
const spayCaches = new Map<string, StudentPaymentsCache>();
const emptySpay = (): StudentPaymentsCache => ({ payments: [], loading: false, loaded: false, error: null });

export async function ensureStudentPayments(user: any, centreId: string, studentId: string, force = false): Promise<void> {
  if (!user || !centreId || !studentId) return;
  const key = spayKey(centreId, studentId);
  const cache = spayCaches.get(key);
  if (cache?.loading) return;
  if (!force && cache?.loaded) return;
  spayCaches.set(key, { ...emptySpay(), loading: true });
  notify();
  try {
    const data = await fetchJson(
      user,
      `/api/centre/payments-student?centreId=${encodeURIComponent(centreId)}&studentId=${encodeURIComponent(studentId)}`
    );
    spayCaches.set(key, {
      payments: Array.isArray(data.payments) ? data.payments : [],
      loading: false,
      loaded: true,
      error: null,
    });
  } catch (err: any) {
    spayCaches.set(key, { ...emptySpay(), loaded: true, error: String(err?.message || 'Could not load the payment history.') });
  }
  notify();
}

export function invalidateStudentPayments(studentId?: string) {
  for (const key of Array.from(spayCaches.keys())) {
    if (studentId && !key.endsWith(`:${studentId}`)) continue;
    spayCaches.set(key, emptySpay());
  }
  notify();
}

export function useStudentPayments(centreId: string | null | undefined, studentId: string, user: any) {
  const key = spayKey(centreId || '', studentId || '');
  const [snap, setSnap] = useState<StudentPaymentsCache>(() => spayCaches.get(key) || emptySpay());
  useEffect(() => {
    const sync = () => setSnap(spayCaches.get(key) || emptySpay());
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, [key]);
  useEffect(() => {
    if (!centreId || !user || !studentId) return;
    if (!snap.loaded || snap.error) ensureStudentPayments(user, centreId, studentId, !!snap.error);
  }, [centreId, user, studentId, snap.loaded, snap.error]);
  return snap;
}
