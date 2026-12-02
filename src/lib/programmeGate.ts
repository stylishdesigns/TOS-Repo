// Batch 121: the subject-completeness gate is gone. Practice and mocks are
// always open for every registered programme, so the shared helper keeps only
// the picks lookup the subject scoping still needs.
export function programmePicksOf(student: any, name: string): string[] {
  const match = ((student?.programmes || []) as any[]).find(
    (p) => String(p?.programmeName || '').trim().toLowerCase() === String(name || '').trim().toLowerCase()
  );
  return match && Array.isArray(match.subjects)
    ? match.subjects.map((s: any) => String(s).trim()).filter(Boolean)
    : [];
}
