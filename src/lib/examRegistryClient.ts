// Batch 249: one shared map between facility exam programmes and the question
// bank's examType values, so a bank fetch draws the programme's own pool.
// WAEC and NECO share one pool (waec, neco and the combined waec_neco),
// JAMB draws only jamb, and BECE has no bank yet.

export function examKeysForProgramme(name: string): string[] {
  const key = String(name || '').trim().toUpperCase();
  if (key === 'WAEC' || key === 'NECO' || key === 'WAEC & NECO' || key === 'WAEC/NECO')
    return ['waec', 'neco', 'waec_neco'];
  if (key === 'BECE') return [];
  const slug = key.toLowerCase().replace(/\s+/g, '-');
  return slug ? [slug] : [];
}

export function bankQuestionMatchesExam(examType: string, keys: string[]): boolean {
  const t = String(examType || '').trim().toLowerCase();
  if (!t || !keys || keys.length === 0) return false;
  return keys.includes(t);
}

export function registrySubjectsForExam(list: any[], name: string): string[] {
  const keys = examKeysForProgramme(name);
  if (keys.length === 0) return [];
  const out: string[] = [];
  (list || []).forEach((doc: any) => {
    // Batch 259: match the id OR the name, so both the authed registry and
    // the public one (whose ids carry an "exam-" prefix) find their exams.
    const cands = [doc?.id, doc?.name]
      .map((x) => String(x || '').trim().toLowerCase().replace(/^exam-/, ''));
    if (!cands.some((c) => keys.includes(c))) return;
    (Array.isArray(doc?.subjects) ? doc.subjects : []).forEach((s: any) => {
      const up = String(s || '').trim().toUpperCase();
      if (up && !out.includes(up)) out.push(up);
    });
  });
  return out;
}

export function collapseWaecNecoChips<T extends { name?: string; subjects?: string[] }>(exams: T[]): (T & { name: string })[] {
  const out: (T & { name: string })[] = [];
  (exams || []).forEach((doc: any) => {
    const name = String(doc?.name || '').trim().toUpperCase();
    if (name === 'NECO') {
      const waec = out.find((w: any) => String(w?.name || '').toUpperCase() === 'WAEC & NECO');
      if (waec && Array.isArray((doc as any)?.subjects)) {
        (doc as any).subjects.forEach((s: any) => {
          const up = String(s || '').toUpperCase();
          if (up && !((waec as any).subjects || []).some((x: any) => String(x || '').toUpperCase() === up)) (waec as any).subjects.push(up);
        });
      }
      return;
    }
    if (name === 'WAEC') { out.push({ ...(doc as any), name: 'WAEC & NECO' }); return; }
    out.push({ ...(doc as any), name: String(doc?.name || '') });
  });
  return out;
}

// Batch 259: the public registry endpoint answers for every signed-in user.
// The authed /api/tos/exam-types 403s for facility admins and tutors, which
// left the composers with an empty registry and no subjects to pick. The
// authed endpoint stays as a fallback for a failed public read.
export function loadExamRegistry(): Promise<any[]> {
  const parse = (data: any) => (Array.isArray(data) ? data : Array.isArray(data?.exams) ? data.exams : []);
  const authed = () => fetch('/api/tos/exam-types').then((r) => r.json()).then(parse);
  return fetch('/api/public/exam-registry')
    .then((r) => r.json())
    .then((data: any) => {
      const list = parse(data);
      return list.length > 0 ? list : authed();
    })
    .catch(authed);
}
