/**
 * Centralised subject lists per exam programme (batch 133). The TOS admin
 * maintains one subject list for every exam in the registry (each subject
 * tagged with its department), the public exam-registry read serves it, and
 * the facility's Subjects manager picks from it with a checklist instead of
 * typing subjects one by one. Pure logic, no React, so the test chain can
 * load it directly.
 */
export const SUBJECT_DEPARTMENTS = ['General', 'Science', 'Commercial', 'Arts'] as const;
export type SubjectDepartment = (typeof SUBJECT_DEPARTMENTS)[number];

export interface ExamSubject {
  name: string;
  department: SubjectDepartment;
  departments?: SubjectDepartment[];
  // Batch 307: pinned compulsory. The TOS admin pins a subject compulsory
  // for an exam; every student of that exam gets it auto-checked and locked
  // in every subject picker, whatever department they choose.
  compulsory?: boolean;
}

/** Longest registry lists (WAEC runs past 30 subjects) still fit whole. */
export const EXAM_SUBJECT_CAP = 60;

/**
 * Normalise a raw subjects array the same way on the server (writing the
 * registry) and in the console editor (drafting it). Names are trimmed,
 * capped at 60 characters, deduped case-insensitively (first spelling wins),
 * and an unknown or blank department falls back to General.
 */
/** Batch 301: validate and dedupe a raw tag list, falling back to the
 * single department (then General) when it is missing or empty. */
const normalizeTagList = (raw: unknown, fallback: SubjectDepartment): SubjectDepartment[] => {
  const tags: SubjectDepartment[] = [];
  for (const t of Array.isArray(raw) ? raw : []) {
    const tag = String(t ?? '').trim();
    if ((SUBJECT_DEPARTMENTS as readonly string[]).includes(tag) && !tags.includes(tag as SubjectDepartment)) {
      tags.push(tag as SubjectDepartment);
    }
  }
  return tags.length ? tags : [fallback];
};

export const normalizeExamSubjects = (raw: unknown): ExamSubject[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ExamSubject[] = [];
  for (const item of raw.slice(0, EXAM_SUBJECT_CAP)) {
    const obj = (item && typeof item === 'object' ? item : { name: item }) as Record<string, unknown>;
    // Batch 213: subject names always store uppercase, so every portal
    // reads the same casing straight from the registry.
    const name = String(obj.name ?? '').trim().toUpperCase().slice(0, 60);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const dept = String(obj.department ?? '').trim();
    const department: SubjectDepartment =
      (SUBJECT_DEPARTMENTS as readonly string[]).includes(dept) ? (dept as SubjectDepartment) : 'General';
    // Batch 301: the tag list. A subject can carry several departments
    // (economics = Commercial + Arts), so it reaches a student in any of
    // them; the single department field stays as the back-compat pointer
    // at the first tag, so older readers keep working.
    const departments = normalizeTagList(obj.departments, department);
    const compulsory = obj.compulsory === true;
    out.push({ name, department: departments.includes(department) ? department : departments[0], departments, ...(compulsory ? { compulsory: true } : {}) });
  }
  return out;
};

/**
 * Batch 301: the tags a subject carries. Multi-tag subjects (economics =
 * Commercial + Arts) serve every department in their list; General stays
 * the open-to-everyone tag, and a single-tag subject reads exactly as
 * before.
 */
export const subjectDepartments = (s: unknown): SubjectDepartment[] => {
  const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  const dept = String(obj.department ?? '').trim();
  const fallback: SubjectDepartment = (SUBJECT_DEPARTMENTS as readonly string[]).includes(dept)
    ? (dept as SubjectDepartment)
    : 'General';
  return normalizeTagList(obj.departments, fallback);
};

/**
 * Batch 301: a subject reaches a student when it is General (open to
 * everyone) or the student's own department is one of its tags.
 */
export const departmentOpensSubject = (s: unknown, studentDept?: string | null): boolean => {
  const tags = subjectDepartments(s);
  if (tags.includes('General')) return true;
  const dept = String(studentDept ?? '').trim();
  return !!dept && tags.includes(dept as SubjectDepartment);
};

/**
 * Batch 301: the one label a subject card shows. Facilities never see the
 * department list behind a multi-tag subject: it reads Combined; a General
 * subject reads General and a single-tag subject its own department.
 */
export const subjectTagLabel = (s: unknown): string => {
  const tags = subjectDepartments(s);
  if (tags.includes('General') || tags.length <= 1) return tags[0] || 'General';
  return 'Combined';
};

/**
 * Which registry subjects a facility's tick actually adds to their list: the
 * picked subjects the facility does not already have (matched by name,
 * case-insensitively), each carrying its registry department. Already-added
 * names are reported separately so the checklist can show them as Added.
 */
export const planSubjectAdds = (
  registrySubjects: ExamSubject[],
  existingNames: string[],
  pickedNames: string[],
): { toAdd: ExamSubject[]; already: string[] } => {
  const existingKeys = new Set(existingNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean));
  const toAdd: ExamSubject[] = [];
  const already: string[] = [];
  const queued = new Set<string>();
  // Batch 150: "already" is every registry subject the facility's saved list
  // holds, whatever was picked this session. Keying it to the picks made the
  // marks vanish on refresh (the bug the admin's screen recording caught): a
  // subject sitting on the list looked un-added until it was tapped.
  for (const subject of registrySubjects) {
    if (existingKeys.has(String(subject.name || '').trim().toLowerCase())) already.push(subject.name);
  }
  for (const picked of pickedNames) {
    const subject = registrySubjects.find((s) => s.name.toLowerCase() === String(picked || '').trim().toLowerCase());
    if (!subject) continue;
    if (existingKeys.has(subject.name.toLowerCase())) continue;
    // The same subject ticked twice (or picked under two spellings) is still
    // one add: the facility list must never end up with duplicates.
    if (queued.has(subject.name.toLowerCase())) continue;
    queued.add(subject.name.toLowerCase());
    toAdd.push(subject);
  }
  return { toAdd, already };
};

/** Batch 136: TOS's own default subject list for each launch exam programme:
 * the popular subjects that programme asks for, uppercased (the registry is
 * authored in uppercase), each tagged with its department so the console
 * editor and the facility picker can group them. The auto-fill keeps every
 * subject the admin already saved and only appends what is missing. */
const s = (name: string, department: SubjectDepartment): ExamSubject => ({ name, department });

const WAEC_DEFAULTS: ExamSubject[] = [
  s('ENGLISH LANGUAGE', 'General'), s('MATHEMATICS', 'General'), s('FURTHER MATHEMATICS', 'Science'),
  s('PHYSICS', 'Science'), s('CHEMISTRY', 'Science'), s('BIOLOGY', 'Science'),
  s('AGRICULTURAL SCIENCE', 'Science'), s('GEOGRAPHY', 'Science'), s('TECHNICAL DRAWING', 'Science'),
  s('FOOD AND NUTRITION', 'Science'), s('ECONOMICS', 'Commercial'), s('COMMERCE', 'Commercial'),
  s('FINANCIAL ACCOUNTING', 'Commercial'), s('BOOK KEEPING', 'Commercial'), s('MARKETING', 'Commercial'),
  s('OFFICE PRACTICE', 'Commercial'), s('GOVERNMENT', 'Arts'), s('CIVIC EDUCATION', 'General'),
  s('LITERATURE IN ENGLISH', 'Arts'), s('CHRISTIAN RELIGIOUS STUDIES', 'Arts'),
  s('ISLAMIC RELIGIOUS STUDIES', 'Arts'), s('HISTORY', 'Arts'), s('FRENCH', 'General'),
  s('HAUSA', 'General'), s('IGBO', 'General'), s('YORUBA', 'General'), s('ARABIC', 'General'),
  s('VISUAL ARTS', 'Arts'), s('MUSIC', 'Arts'), s('HOME MANAGEMENT', 'General'),
  s('COMPUTER STUDIES', 'General'), s('DATA PROCESSING', 'General'), s('PHYSICAL EDUCATION', 'General'),
];

export const DEFAULT_SUBJECT_LISTS: Record<string, ExamSubject[]> = {
  'exam-jamb': [
    s('USE OF ENGLISH', 'General'), s('MATHEMATICS', 'General'), s('PHYSICS', 'Science'),
    s('CHEMISTRY', 'Science'), s('BIOLOGY', 'Science'), s('AGRICULTURAL SCIENCE', 'Science'),
    s('GEOGRAPHY', 'Science'), s('ECONOMICS', 'Commercial'), s('COMMERCE', 'Commercial'),
    s('PRINCIPLES OF ACCOUNTS', 'Commercial'), s('GOVERNMENT', 'Arts'), s('LITERATURE IN ENGLISH', 'Arts'),
    s('CHRISTIAN RELIGIOUS STUDIES', 'Arts'), s('ISLAMIC RELIGIOUS STUDIES', 'Arts'), s('HISTORY', 'Arts'),
    s('FRENCH', 'General'), s('HAUSA', 'General'), s('IGBO', 'General'), s('YORUBA', 'General'),
    s('ARABIC', 'General'), s('VISUAL ARTS', 'Arts'), s('MUSIC', 'Arts'), s('HOME ECONOMICS', 'General'),
    s('COMPUTER STUDIES', 'General'), s('PHYSICAL AND HEALTH EDUCATION', 'General'),
  ],
  'exam-waec': WAEC_DEFAULTS,
  // NECO SSCE offers the same popular subjects as WAEC.
  'exam-neco': WAEC_DEFAULTS,
  'exam-ijmb': [
    s('MATHEMATICS', 'General'), s('PHYSICS', 'Science'), s('CHEMISTRY', 'Science'),
    s('BIOLOGY', 'Science'), s('GEOGRAPHY', 'Science'), s('ECONOMICS', 'Commercial'),
    s('ACCOUNTING', 'Commercial'), s('BUSINESS MANAGEMENT', 'Commercial'), s('GOVERNMENT', 'Arts'),
    s('LITERATURE IN ENGLISH', 'Arts'), s('CHRISTIAN RELIGIOUS STUDIES', 'Arts'),
    s('ISLAMIC RELIGIOUS STUDIES', 'Arts'), s('HISTORY', 'Arts'), s('SOCIOLOGY', 'Arts'),
    s('FRENCH', 'General'), s('ARABIC', 'General'), s('HAUSA', 'General'), s('IGBO', 'General'),
    s('YORUBA', 'General'),
  ],
  'exam-jupeb': [
    s('MATHEMATICS', 'General'), s('PHYSICS', 'Science'), s('CHEMISTRY', 'Science'),
    s('BIOLOGY', 'Science'), s('AGRICULTURAL SCIENCE', 'Science'), s('GEOGRAPHY', 'Science'),
    s('ECONOMICS', 'Commercial'), s('ACCOUNTING', 'Commercial'), s('BUSINESS STUDIES', 'Commercial'),
    s('GOVERNMENT', 'Arts'), s('LITERATURE IN ENGLISH', 'Arts'), s('CHRISTIAN RELIGIOUS STUDIES', 'Arts'),
    s('ISLAMIC RELIGIOUS STUDIES', 'Arts'), s('HISTORY', 'Arts'), s('SOCIOLOGY', 'Arts'),
    s('FRENCH', 'General'), s('ARABIC', 'General'), s('HAUSA', 'General'), s('IGBO', 'General'),
    s('YORUBA', 'General'), s('VISUAL ARTS', 'Arts'),
  ],
  'exam-bece': [
    s('ENGLISH LANGUAGE', 'General'), s('MATHEMATICS', 'General'), s('BASIC SCIENCE', 'Science'),
    s('BASIC TECHNOLOGY', 'Science'), s('AGRICULTURAL SCIENCE', 'Science'), s('SOCIAL STUDIES', 'General'),
    s('CIVIC EDUCATION', 'General'), s('BUSINESS STUDIES', 'Commercial'), s('COMPUTER STUDIES', 'General'),
    s('HOME ECONOMICS', 'General'), s('PHYSICAL AND HEALTH EDUCATION', 'General'),
    s('CULTURAL AND CREATIVE ARTS', 'Arts'), s('CHRISTIAN RELIGIOUS STUDIES', 'Arts'),
    s('ISLAMIC RELIGIOUS STUDIES', 'Arts'), s('FRENCH', 'General'), s('HAUSA', 'General'),
    s('IGBO', 'General'), s('YORUBA', 'General'),
  ],
  'exam-common-entrance': [
    s('ENGLISH LANGUAGE', 'General'), s('MATHEMATICS', 'General'), s('GENERAL PAPER', 'General'),
    s('VERBAL REASONING', 'General'), s('QUANTITATIVE REASONING', 'General'),
  ],
};

const DEFAULT_NAME_KEYS: Array<[string, string]> = [
  ['exam-jamb', 'jamb'], ['exam-waec', 'waec'], ['exam-neco', 'neco'], ['exam-ijmb', 'ijmb'],
  ['exam-jupeb', 'jupeb'], ['exam-bece', 'bece'], ['exam-common-entrance', 'common entrance'],
];

/** The default list for a registry exam: exact id match first, then the
 * programme name (a custom-registered "JAMB (UTME)" still matches JAMB).
 * Unknown exams get nothing, so the auto-fill never invents subjects. */
export const defaultSubjectsForExam = (examId?: string, examName?: string): ExamSubject[] => {
  if (examId && DEFAULT_SUBJECT_LISTS[examId]) return DEFAULT_SUBJECT_LISTS[examId];
  const name = String(examName || '').trim().toLowerCase();
  if (!name) return [];
  const hit = DEFAULT_NAME_KEYS.find(([, key]) => name === key || name.includes(key));
  return hit ? DEFAULT_SUBJECT_LISTS[hit[0]] : [];
};

/** Batch 136 auto-fill: everything the admin already saved stays first and
 * untouched; the default subjects they do not have yet (matched
 * case-insensitively) are appended. `added` is what the dry-run preview
 * shows, `kept` is what stays, and `merged` is exactly what a confirm PATCHes. */
export const mergeDefaultSubjects = (
  existing: unknown,
  defaults: ExamSubject[],
): { merged: ExamSubject[]; added: ExamSubject[]; kept: number } => {
  const current = normalizeExamSubjects(existing);
  const have = new Set(current.map((s) => s.name.toLowerCase()));
  const added = defaults.filter((s) => !have.has(s.name.toLowerCase()));
  const merged = [...current, ...added].slice(0, EXAM_SUBJECT_CAP);
  return { merged, added, kept: current.length };
};


/**
 * Batch 255: the registry is the master for a subject's department. When a
 * subject appears anywhere in the exam registry, its registry department is
 * the one every facility surface shows; the facility's own copy only fills in
 * for subjects the registry has never listed. First registry entry wins.
 */
export const registryDepartmentMap = (exams: unknown): Map<string, SubjectDepartment[]> => {
  const map = new Map<string, SubjectDepartment[]>();
  const list = Array.isArray(exams) ? exams : (exams as { exams?: unknown[] } | null)?.exams;
  for (const exam of Array.isArray(list) ? list : []) {
    for (const subject of Array.isArray((exam as { subjects?: unknown[] })?.subjects) ? (exam as { subjects?: unknown[] }).subjects : []) {
      const hit = normalizeExamSubjects([subject])[0];
      if (hit && !map.has(hit.name)) map.set(hit.name, hit.departments || [hit.department]);
    }
  }
  return map;
};

/**
 * Batch 307: the names pinned compulsory in an exam's subject list,
 * uppercased into a set so pickers can match a student's subjects by name.
 */
export const compulsorySubjectNames = (subjects: unknown): Set<string> => {
  const set = new Set<string>();
  for (const s of Array.isArray(subjects) ? subjects : []) {
    const obj = (s && typeof s === 'object' ? s : { name: s }) as Record<string, unknown>;
    if (obj.compulsory === true) {
      const name = String(obj.name ?? '').trim().toUpperCase();
      if (name) set.add(name);
    }
  }
  return set;
};

/**
 * Batch 1014: the minimum subject combination a student must hold before
 * their academic details save. The ruled numbers: JAMB needs 4 subjects,
 * WAEC and NECO need 9 each (the shared WAEC/NECO programme takes the same
 * 9). A programme whose exam has no minimum on file yet is ungated (0)
 * until its number is set.
 */
export const PROGRAMME_SUBJECT_MINIMUMS: Record<string, number> = {
  jamb: 4,
  waec: 9,
  neco: 9,
  waec_neco: 9,
};

/** The minimum for a programme name: a custom-registered "JAMB 5 Months"
 *  still matches JAMB, WASSCE counts as WAEC, and a WAEC+NECO programme
 *  answers for both. Unknown programmes return 0 (no minimum yet). */
export const programmeSubjectMinimum = (programmeName: string): number => {
  const name = String(programmeName || '').trim().toLowerCase();
  if (!name) return 0;
  const has = (k: string) => name.includes(k);
  if (has('jamb')) return PROGRAMME_SUBJECT_MINIMUMS.jamb;
  if (has('waec') && has('neco')) return PROGRAMME_SUBJECT_MINIMUMS.waec_neco;
  if (has('waec') || has('wassce')) return PROGRAMME_SUBJECT_MINIMUMS.waec;
  if (has('neco')) return PROGRAMME_SUBJECT_MINIMUMS.neco;
  return 0;
};

/** The note that tells a student why the save stands: the programme is
 *  short of its minimum and how many subjects to add. Null when the count
 *  is fine or the programme carries no minimum. */
export const subjectShortfallNote = (programmeName: string, picked: number): string | null => {
  const min = programmeSubjectMinimum(programmeName);
  const count = Math.max(0, Number(picked) || 0);
  if (min <= 0 || count >= min) return null;
  const label = String(programmeName || '').trim() || 'This programme';
  return `${label} needs at least ${min} subject${min === 1 ? '' : 's'} in your combination. You have picked ${count} — add ${min - count} more.`;
};


/** BATCH 1017: the subjects a student is actually registered for. The saved
 *  exam-programme combinations are the truth the academic details editor
 *  writes; the flat legacy subjects list is only the fallback for records
 *  that carry no programmes. Assessment visibility reads this, so a subject
 *  dropped from the combination stops showing its assessments immediately
 *  and a subject the combination never held never shows one. Matching is
 *  case-insensitive on purpose: subject names are compared by uppercased
 *  name everywhere in the app. */
export const effectiveStudentSubjects = (student: any): string[] => {
  const programmes = Array.isArray(student?.programmes) ? student.programmes : [];
  const union: string[] = [];
  for (const p of programmes) {
    const subs = Array.isArray(p?.subjects) ? p.subjects : [];
    for (const sub of subs) {
      const v = String(sub || '').trim();
      if (v && !union.some((u) => u.toUpperCase() === v.toUpperCase())) union.push(v);
    }
  }
  if (union.length > 0) return union;
  const flat = Array.isArray(student?.subjects) ? student.subjects : [];
  const out: string[] = [];
  for (const sub of flat) {
    const v = String(sub || '').trim();
    if (v && !out.some((u) => u.toUpperCase() === v.toUpperCase())) out.push(v);
  }
  return out;
};
