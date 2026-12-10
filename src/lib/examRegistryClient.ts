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
      // Batch 261: the registry serves each subject as {name, department}
      // (normalizeExamSubjects' shape), not a bare string. Stringifying the
      // object turned every entry into "[OBJECT OBJECT]", so the composers'
      // matched subject lists came out empty while the Subjects page (which
      // reads s.name directly) counted the same registry fine. Read the name
      // off the object; bare strings still pass through.
      const raw = typeof s === 'string' ? s : String(s?.name ?? s?.NAME ?? '');
      const up = raw.trim().toUpperCase();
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
          // Batch 261: same object-aware name read as registrySubjectsForExam;
          // stringifying the entry pushed "[OBJECT OBJECT]" into the merged
          // chip's list and dropped the real NECO subjects from it. Keep the
          // entry's own shape (objects stay objects) and dedupe by name.
          const raw = typeof s === 'string' ? s : String(s?.name ?? s?.NAME ?? '');
          const up = raw.trim().toUpperCase();
          if (!up) return;
          const have = ((waec as any).subjects || []).some((x: any) => {
            const xr = typeof x === 'string' ? x : String(x?.name ?? x?.NAME ?? '');
            return xr.trim().toUpperCase() === up;
          });
          if (!have) (waec as any).subjects.push(s);
        });
      }
      return;
    }
    if (name === 'WAEC') { out.push({ ...(doc as any), name: 'WAEC & NECO' }); return; }
    out.push({ ...(doc as any), name: String(doc?.name || '') });
  });
  return out;
}


// Batch 263: resolve the registry exam a facility programme plays. The
// programme's NAME is what the facility sees and picked, so when it matches a
// registry exam exactly (JAMB, NECO, WAEC...) it wins over the stored
// category: a programme named NECO that still carries category JAMB must draw
// the NECO registry (English Language), not JAMB's (Use of English). Falls
// back to the category, then to the raw category-or-name, so the "no subjects
// in the registry" states behave as before.
export function programmeRegistryExamName(list: any[], p: { name?: string; category?: string } | null | undefined): string {
  if (!p) return '';
  const name = String(p.name || '').trim();
  if (name && registrySubjectsForExam(list, name).length > 0) return name;
  const category = String(p.category || '').trim();
  if (category && registrySubjectsForExam(list, category).length > 0) return category;
  return String(p.category || p.name || '');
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

// Batch 266: essay support reads the registry by the programme's NAME, not
// its stored category. A programme named NECO that still carries category
// JAMB was dropped from the Essay-mode programme dropdown by the old
// category filter, which left the dropdown with no options at all (the
// silent dropdown the facility reported). Resolve the programme's registry
// exam first (the same name-first resolution the subject directory uses) and
// read its question type: an exam whose type is mcq-only does not do essay;
// theory, both, or an unset type does. With no registry entry matching at
// all, fall back to the category list (JAMB is the known MCQ-only exam).
const MCQ_ONLY_CATEGORY_FALLBACK = ['JAMB'];

export function programmeSupportsEssay(list: any[], p: { name?: string; category?: string } | null | undefined): boolean {
  if (!p) return false;
  const name = programmeRegistryExamName(list, p);
  const keys = examKeysForProgramme(name);
  const entry = (list || []).find((doc: any) => {
    const cands = [doc?.id, doc?.name]
      .map((x) => String(x || '').trim().toLowerCase().replace(/^exam-/, ''));
    return cands.some((c) => keys.includes(c));
  });
  if (entry) {
    const qt = String((entry as any)?.questionType || '').trim().toLowerCase();
    if (qt) return qt !== 'mcq';
    // Batch 270: the public registry serves only id/name/subject counts and
    // the subject list; it carries no questionType at all, so the qt check
    // above can never decide and the old code fell through to the
    // programme's STORED category, which for this facility's NECO cohort is
    // still the stale "JAMB". The resolved registry NAME is the trustworthy
    // read: a programme that resolved to NECO or WAEC does essay, one that
    // resolved to JAMB does not. The stored category stays the fallback only
    // for a programme that matched no registry entry at all.
    const resolved = String((entry as any)?.name || '').trim().toUpperCase();
    return !MCQ_ONLY_CATEGORY_FALLBACK.includes(resolved);
  }
  const category = String(p.category || '').trim().toUpperCase();
  return !MCQ_ONLY_CATEGORY_FALLBACK.includes(category);
}
