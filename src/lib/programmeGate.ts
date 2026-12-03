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

// BATCH 123: a programme deleted after a student registered used to leave a
// ghost pick behind that broke the student's academic details on both ends:
// the editor seeded it back into view and the save route rejected every save
// that carried it. Two forgiving helpers keep deleted programmes from ever
// reaching either surface.
export interface ProgrammeDocLike { id: string; name?: string; fee?: number | string }

// Client side: keep only the picks that still match one of the facility's
// live programme names, so the academic editor never seeds a deleted name.
export function liveProgrammePicks(
  picks: Array<{ programmeId?: string; programmeName?: string; subjects?: string[] }>,
  liveNames: string[]
): Array<{ programmeId: string; programmeName: string; subjects: string[] }> {
  const names = (liveNames || []).map((n) => String(n || '').trim().toLowerCase()).filter(Boolean);
  return (picks || [])
    .map((p) => ({
      programmeId: String(p?.programmeId || ''),
      programmeName: String(p?.programmeName || '').trim(),
      subjects: Array.isArray(p?.subjects) ? p.subjects.map(String) : [],
    }))
    .filter((p) => p.programmeName && names.includes(p.programmeName.toLowerCase()));
}

// Server side: resolve raw picks against the facility's live programme
// documents, matching by id first and then by name. Unmatched picks are
// dropped, never fatal.
export function resolveLiveProgrammePicks(
  raw: Array<any>,
  programmes: ProgrammeDocLike[]
): { resolved: Array<{ programmeId: string; programmeName: string; subjects: string[] }>; dropped: number } {
  const byId = new Map((programmes || []).map((p) => [String(p.id), p]));
  const byName = new Map((programmes || []).map((p) => [String(p.name || '').trim().toLowerCase(), p]));
  const resolved: Array<{ programmeId: string; programmeName: string; subjects: string[] }> = [];
  for (const entry of raw || []) {
    const pid = String(entry?.programmeId || '');
    const pname = String(entry?.programmeName || '').trim();
    if (!pid && !pname) continue;
    const prog = byId.get(pid) || byName.get(pname.toLowerCase());
    if (!prog) continue;
    resolved.push({
      programmeId: pid || String(prog.id),
      programmeName: String(prog.name || '').trim(),
      subjects: Array.isArray(entry?.subjects) ? entry.subjects.map(String) : [],
    });
  }
  return { resolved, dropped: (raw || []).length - resolved.length };
}
