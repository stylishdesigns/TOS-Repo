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
}

/** Longest registry lists (WAEC runs past 30 subjects) still fit whole. */
export const EXAM_SUBJECT_CAP = 60;

/**
 * Normalise a raw subjects array the same way on the server (writing the
 * registry) and in the console editor (drafting it). Names are trimmed,
 * capped at 60 characters, deduped case-insensitively (first spelling wins),
 * and an unknown or blank department falls back to General.
 */
export const normalizeExamSubjects = (raw: unknown): ExamSubject[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ExamSubject[] = [];
  for (const item of raw.slice(0, EXAM_SUBJECT_CAP)) {
    const obj = (item && typeof item === 'object' ? item : { name: item }) as Record<string, unknown>;
    const name = String(obj.name ?? '').trim().slice(0, 60);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const dept = String(obj.department ?? '').trim();
    const department: SubjectDepartment =
      (SUBJECT_DEPARTMENTS as readonly string[]).includes(dept) ? (dept as SubjectDepartment) : 'General';
    out.push({ name, department });
  }
  return out;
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
  for (const picked of pickedNames) {
    const subject = registrySubjects.find((s) => s.name.toLowerCase() === String(picked || '').trim().toLowerCase());
    if (!subject) continue;
    if (existingKeys.has(subject.name.toLowerCase())) {
      already.push(subject.name);
      continue;
    }
    // The same subject ticked twice (or picked under two spellings) is still
    // one add: the facility list must never end up with duplicates.
    if (queued.has(subject.name.toLowerCase())) continue;
    queued.add(subject.name.toLowerCase());
    toAdd.push(subject);
  }
  return { toAdd, already };
};
