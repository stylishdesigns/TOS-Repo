// Batch 918: pure helpers for the exam countdown splash. No React here: the
// day math, the once-a-day marker and the programme matching are plain
// functions so the batch tests exercise them without a DOM.

const SHOWN_KEY = 'tos:exam-countdown-shown';

export const examKeyOf = (raw: unknown): string =>
  String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export const examCandidateKeysOf = (key: string): string[] => {
  // The shared legacy key answers for both halves, exactly like the
  // practice-bank rule: only 'waec_neco' expands.
  if (key === 'waec_neco') return ['waec', 'neco', 'waec_neco'];
  return [key];
};

/** Today as YYYY-MM-DD on the device's own clock. */
export const todayKey = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

export const readShownDay = (): string => {
  try { return localStorage.getItem(SHOWN_KEY) || ''; } catch { return ''; }
};

export const markShownDay = (day: string): void => {
  try { localStorage.setItem(SHOWN_KEY, day); } catch { /* private mode */ }
};

/** Whole days between the device's today and the exam's start day. The exam's
 * own day answers 0; a past day answers negative. A malformed date answers
 * NaN so the row drops instead of lying. */
export const daysUntil = (date: string, now = new Date()): number => {
  const parts = String(date || '').split('-').map((x) => Number(x));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return NaN;
  const start = new Date(parts[0], parts[1] - 1, parts[2]);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((start.getTime() - today.getTime()) / 86400000);
};

/** Does one of the student's registered exam programmes name this exam? The
 * registry name matches a programme's id or name exactly, WAEC and NECO
 * answer for the shared legacy key, and a programme that names its exam with
 * extras ('JAMB 5 Months') still counts for the exam's countdown. A student
 * registered for nothing matches nothing. */
export const matchesStudentProgrammes = (examName: string, programmes: unknown): boolean => {
  const list = Array.isArray(programmes) ? programmes : [];
  if (list.length === 0) return false;
  const examKeys = examCandidateKeysOf(examKeyOf(examName));
  return list.some((p: any) => {
    const ids = [p?.programmeId, p?.programmeName, p?.name].map((x) => examKeyOf(x)).filter(Boolean);
    return ids.some((id) => {
      const cand = examCandidateKeysOf(id);
      if (cand.some((k) => examKeys.includes(k))) return true;
      return examKeys.some((k) => id === k || id.startsWith(`${k}_`) || id.endsWith(`_${k}`));
    });
  });
};

export interface CountdownRow { name: string; date: string; days: number; }

/** The splash's rows: every dated exam the student registered for, soonest
 * first. Past start days drop off; the exam's own day rides as days = 0 so
 * the splash can greet it as today. */
export const countdownRows = (
  exams: unknown,
  programmes: unknown,
  now = new Date(),
): CountdownRow[] =>
  (Array.isArray(exams) ? exams : [])
    .map((e: any) => ({ name: String(e?.name || ''), date: String(e?.date || ''), days: daysUntil(e?.date, now) }))
    .filter((r) => r.name && Number.isFinite(r.days) && r.days >= 0)
    .filter((r) => matchesStudentProgrammes(r.name, programmes))
    .sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
