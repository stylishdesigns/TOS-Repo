/**
 * Batch 222: the client side of the server-paged student directory.
 *
 * The admin portal used to render the directory from the central `students`
 * listener, which streams the facility's whole collection every time. The
 * directory now asks the server for bounded pages instead (25 records at a
 * time, with the server carrying the cursor). Pages are cached per facility
 * in this module, so opening the page again does not re-read anything until
 * a change invalidates the cache.
 */
import { useEffect, useState } from 'react';
import type { Student } from '../types';

export const STUDENTS_PAGE_SIZE = 25;

export interface StudentsSummary {
  total: number;
}

interface StudentsPageCache {
  students: Student[];
  nextCursor: string | null;
  summary: StudentsSummary | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  loaded: boolean;
}

const caches = new Map<string, StudentsPageCache>();
const listeners = new Set<() => void>();
let version = 0;

const emptyCache = (): StudentsPageCache => ({
  students: [],
  nextCursor: null,
  summary: null,
  loading: false,
  loadingMore: false,
  error: null,
  loaded: false,
});

const keyOf = (centreId: string) => `centre:${centreId || 'none'}`;

const setCache = (centreId: string, patch: Partial<StudentsPageCache>) => {
  const key = keyOf(centreId);
  const current = caches.get(key) || emptyCache();
  caches.set(key, { ...current, ...patch });
  version += 1;
  listeners.forEach((l) => l());
};

/** Drop every cached page so the next render asks the server again. */
export function invalidateStudentsPageCache(centreId?: string | null) {
  if (centreId) {
    setCache(centreId, { ...emptyCache() });
    return;
  }
  caches.forEach((_v, key) => {
    const cid = key.slice('centre:'.length);
    caches.set(key, emptyCache());
  });
  version += 1;
  listeners.forEach((l) => l());
}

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

async function fetchPage(user: any, centreId: string, cursor: string | null) {
  const params = new URLSearchParams({ centreId, pageSize: String(STUDENTS_PAGE_SIZE) });
  if (cursor) params.set('cursor', cursor);
  const data = await fetchJson(user, `/api/centre/students-page?${params.toString()}`);
  const students: Student[] = Array.isArray(data.students) ? data.students : [];
  const nextCursor: string | null = data.nextCursor || null;
  return { students, nextCursor };
}

async function fetchSummary(user: any, centreId: string): Promise<StudentsSummary | null> {
  try {
    const data = await fetchJson(user, `/api/centre/students-summary?centreId=${encodeURIComponent(centreId)}`);
    return { total: Number(data.total) || 0 };
  } catch {
    // The header numbers fall back to the loaded pages when this fails.
    return null;
  }
}

/** Load page one for a facility if nothing is cached yet (or force a reload). */
export async function ensureStudentsPage(user: any, centreId: string, force = false): Promise<void> {
  if (!user || !centreId) return;
  const cache = caches.get(keyOf(centreId));
  if (cache?.loading) return;
  if (!force && cache?.loaded) return;
  setCache(centreId, { ...emptyCache(), loading: true });
  try {
    const [page, summary] = await Promise.all([fetchPage(user, centreId, null), fetchSummary(user, centreId)]);
    setCache(centreId, {
      students: page.students,
      nextCursor: page.nextCursor,
      summary,
      loading: false,
      loaded: true,
      error: null,
    });
  } catch (err: any) {
    setCache(centreId, { loading: false, loaded: true, error: String(err?.message || 'Could not load students.') });
  }
}

/** Append the next server page to the cached list. */
export async function loadMoreStudents(user: any, centreId: string): Promise<void> {
  const cache = caches.get(keyOf(centreId));
  if (!cache?.loaded || cache.loadingMore || !cache.nextCursor) return;
  setCache(centreId, { loadingMore: true, error: null });
  try {
    const page = await fetchPage(user, centreId, cache.nextCursor);
    const existing = caches.get(keyOf(centreId));
    setCache(centreId, {
      students: [...(existing?.students || []), ...page.students],
      nextCursor: page.nextCursor,
      loadingMore: false,
      error: null,
    });
  } catch (err: any) {
    setCache(centreId, { loadingMore: false, error: String(err?.message || 'Could not load the next page.') });
  }
}

/** Subscribe-and-snapshot hook the directory renders from. */
export function useStudentsPageData(centreId: string | null | undefined, user: any) {
  const [snapshot, setSnapshot] = useState<StudentsPageCache>(() => {
    if (!centreId) return emptyCache();
    return caches.get(keyOf(centreId)) || emptyCache();
  });

  useEffect(() => {
    if (!centreId) return;
    const sync = () => setSnapshot(caches.get(keyOf(centreId)) || emptyCache());
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, [centreId]);

  useEffect(() => {
    if (!centreId || !user) return;
    if (!snapshot.loaded || snapshot.error) ensureStudentsPage(user, centreId, !!snapshot.error);
  }, [centreId, user, snapshot.loaded, snapshot.error]);

  const loadMore = () => { if (centreId && user) loadMoreStudents(user, centreId); };
  const reload = () => { if (centreId && user) ensureStudentsPage(user, centreId, true); };

  return { ...snapshot, loadMore, reload };
}
