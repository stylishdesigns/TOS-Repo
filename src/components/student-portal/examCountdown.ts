// Batch 918: pure helpers for the exam countdown splash. No React here: the
// day math, the once-a-day marker and the programme matching are plain
// functions so the batch tests exercise them without a DOM.

const SHOWN_KEY = 'tos:exam-countdown-shown';
// Batch 995: a tutor or centre admin watches a different countdown from the
// same device, so they keep their own marker and neither surface can use up
// the other's morning.
const SHOWN_KEY_STAFF = 'tos:exam-countdown-shown:staff';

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

export const shownKeyFor = (audience?: string): string =>
  audience === 'staff' ? SHOWN_KEY_STAFF : SHOWN_KEY;

export const readShownDay = (key: string = SHOWN_KEY): string => {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
};

export const markShownDay = (day: string, key: string = SHOWN_KEY): void => {
  try { localStorage.setItem(key, day); } catch { /* private mode */ }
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

/** Batch 995: the splash is animated, so each row carries the number it is
 * replacing as well as the one it lands on. Yesterday's countdown read one day
 * more than today's, so `from` is today's days-left plus one and `to` is
 * today's: the old number slides off to the left, the new one slides in from
 * the right, and an arrow sits between them. An exam whose papers start today
 * keeps from === to === 0 and the splash greets it as today instead. */
export interface CountdownMove { name: string; date: string; from: number; to: number; }

export const countdownMoves = (
  exams: unknown,
  programmes: unknown,
  now = new Date(),
): CountdownMove[] =>
  countdownRows(exams, programmes, now).map((r) => ({
    name: r.name,
    date: r.date,
    from: r.days + 1,
    to: r.days,
  }));

/** Batch 995: what a TUTOR or a CENTRE ADMIN's countdown counts. They watch
 * the exams their facility runs, so the facility's own programme records are
 * the registration: each programme answers for the exam its category or name
 * carries, and a facility that registered nothing sees no countdown. An
 * archived programme is no longer one the facility runs. */
export const centreProgrammeList = (
  programmes: unknown,
): Array<{ programmeId: string; programmeName: string; name: string }> =>
  (Array.isArray(programmes) ? programmes : [])
    .filter((p: any) => p && String(p?.status || '') !== 'Archived')
    .map((p: any) => ({
      programmeId: String(p?.category || p?.code || ''),
      programmeName: String(p?.name || ''),
      name: String(p?.name || ''),
    }));
