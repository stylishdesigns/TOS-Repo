/**
 * Batch 56: a facility's exam programmes gate what its portals serve.
 *
 * The centre document carries audienceTypes: the exam programmes picked at
 * signup (pre-selected from the facility-type registry, editable in the exam
 * chips). Whatever the facility picked decides which platform content its
 * portals show. The gate maps each TOS mock exam type to the programmes it
 * serves, so:
 *   - a JAMB mock reaches only facilities that prepare students for JAMB;
 *   - a WAEC/NECO mock reaches facilities that prepare for WAEC or NECO
 *     (one mock serves both exams);
 *   - a centre that records no programmes (older facilities) is ungated, the
 *     same fallback the student practice tab already uses, so nobody's
 *     calendar empties out because a field is missing.
 * Student practice filters the same way client-side (StudentPractice.tsx);
 * video resources filter by the student's own programme (batch 42). This
 * module puts the same rule on the mock routes, server-side.
 */
export function programmesForMockExam(examType: unknown): string[] {
  const et = String(examType || '').trim().toLowerCase();
  if (et === 'jamb') return ['jamb'];
  if (et === 'waec_neco') return ['waec', 'neco'];
  return [];
}

/** The predicate for one centre, or null when the centre records no
 * programmes and therefore sees everything. */

/**
 * Batch 923: the exam-programme chips a facility's admin mock tab shows.
 * The chips are the facility's CURRENT exam programmes, so a programme the
 * owner removed on the Exam Programs page leaves the toggle instead of
 * lingering from the signup list: the active programme tracks (status
 * Active) name the chips. A facility that never built tracks keeps its
 * signup list, the same fallback the mock gate uses, so nothing empties
 * out because an old field is missing.
 */
export function programmeChipsFor(audienceTypes: unknown, tracks: Array<{ status?: unknown; name?: unknown }>): string[] {
  const names = (Array.isArray(tracks) ? tracks : [])
    .filter((t) => String(t?.status || '') === 'Active')
    .map((t) => String(t?.name || '').trim())
    .filter(Boolean);
  if (names.length) return Array.from(new Set(names));
  return (Array.isArray(audienceTypes) ? audienceTypes : [])
    .map((x) => String(x || '').trim())
    .filter(Boolean);
}
/**
 * Batch 320: does one exam programme own a mock's exam type? The student
 * programme picker asks this every time a student sitting more than one
 * programme opens the mock tab: the day's mock belongs to exactly one exam
 * programme, and the pick scopes everything (the week strip, the subjects,
 * the subject cap, the start) to that one programme, so each programme's
 * mocks are sat and read separately and never mix. The rule mirrors the
 * client's matchesStudentProgrammes (examCountdown, batch 918), which itself
 * mirrors the batch-184 candidate rule: the shared legacy key answers for
 * both halves (only 'waec_neco' expands), and a programme that names its
 * exam with extras ('JAMB 5 Months') still matches. A blank side never
 * matches, so a mock without an exam type matches nothing.
 */
export function examMatchesProgramme(examType: unknown, programme: unknown): boolean {
  const norm = (v: unknown): string =>
    String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const expand = (key: string): string[] => (key === 'waec_neco' ? ['waec', 'neco', 'waec_neco'] : [key]);
  const examKeys = expand(norm(examType));
  if (!examKeys[0]) return false;
  const p = (programme && typeof programme === 'object')
    ? (programme as { programmeId?: unknown; programmeName?: unknown; name?: unknown })
    : {};
  // Batch 923: the programme may arrive as the chip's plain name (the
  // section's ?programme= pick, a programme id string) as well as the
  // registered programme object; both read through the same tolerance.
  const ids = [
    p.programmeId,
    p.programmeName,
    p.name,
    typeof programme === 'string' ? programme : '',
  ].map((x) => norm(x)).filter(Boolean);
  if (!ids.length) return false;
  return ids.some((id) => {
    const cand = expand(id);
    if (cand.some((k) => examKeys.includes(k))) return true;
    // Batch 923: the tolerance reads both ways, so an exam key carrying the
    // programme's extras ('jamb_5_months') still matches the plain 'JAMB'
    // programme, the mirror of the extras-on-programme case.
    return examKeys.some((k) =>
      id === k
      || id.startsWith(`${k}_`) || id.endsWith(`_${k}`)
      || k.startsWith(`${id}_`) || k.endsWith(`_${id}`)
    );
  });
}

export function centreMockGate(audienceTypes: unknown): ((examType: string) => boolean) | null {
  const list = Array.isArray(audienceTypes)
    ? (audienceTypes as unknown[]).map((t) => String(t).trim().toLowerCase()).filter(Boolean)
    : [];
  if (!list.length) return null;
  // Batch 923: the facility check reads the same tolerance in BOTH
  // directions, so a programme that names its exam with extras ('JAMB 5
  // Months') and a mock whose exam key carries the programme's extras
  // ('jamb_5_months') both match the facility that runs that exam. The
  // legacy combined key still expands through examMatchesProgramme.
  return (examType: string) =>
    list.some((p) => examMatchesProgramme(examType, p) || examMatchesProgramme(p, examType));
}

/**
 * Batch 926: mocks move to one document per day per exam programme, so
 * JAMB, WAEC and IJMB can all hold mocks on the same day and run all year.
 * The exam key is the programme a mock belongs to, normalised the same way
 * examMatchesProgramme reads it, and a new mock's document id carries the
 * key so one day holds one document per programme:
 *   legacy:  mock-<YYYY-MM-DD>            (keeps working exactly as is)
 *   new:     mock-<YYYY-MM-DD>-<examKey>  (jamb, waec_neco, ijmb, ...)
 */
export function examKeyOf(examType: unknown): string {
  return String(examType ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function programmeMockIdFor(date: string, examType: unknown): string {
  const key = examKeyOf(examType);
  return key ? `mock-${date}-${key}` : `mock-${date}`;
}
