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
  const ids = [p.programmeId, p.programmeName, p.name].map((x) => norm(x)).filter(Boolean);
  return ids.some((id) => {
    const cand = expand(id);
    if (cand.some((k) => examKeys.includes(k))) return true;
    return examKeys.some((k) => id === k || id.startsWith(`${k}_`) || id.endsWith(`_${k}`));
  });
}

export function centreMockGate(audienceTypes: unknown): ((examType: string) => boolean) | null {
  const list = Array.isArray(audienceTypes)
    ? (audienceTypes as unknown[]).map((t) => String(t).trim().toLowerCase()).filter(Boolean)
    : [];
  if (!list.length) return null;
  const set = new Set(list);
  return (examType: string) => programmesForMockExam(examType).some((p) => set.has(p));
}
