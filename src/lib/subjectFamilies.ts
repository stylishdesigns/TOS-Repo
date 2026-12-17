/**
 * Batch 249: subject families — exam bodies that list the SAME subject
 * under two different names. JAMB calls it "Principles of Accounts" while
 * WAEC and NECO call it "Financial Accounting"; JAMB calls the English
 * paper "Use of English" while WAEC and NECO call it "English Language".
 * They are the same subjects with different labels, so the student video
 * library (and study materials) file both names under one family: one
 * dropdown entry carrying the slashed label, one match key, so a student
 * registered under either name watches the same lessons.
 *
 * The family key is what the matching compares on both sides (server scope,
 * server subject query and the screen's own filter), so the stored subject's
 * case or name variant can never filter a student's own videos out again.
 */

export interface SubjectFamily {
  /** Stable machine key used as the match key for every member. */
  key: string;
  /** The slashed label the student sees in the dropdown and on cards. */
  label: string;
  /** The canonical name the library files the lessons under. */
  primary: string;
  /** Every registry name that belongs to this one subject. */
  members: string[];
}

export const SUBJECT_FAMILIES: SubjectFamily[] = [
  {
    key: 'accounting',
    label: 'FINANCIAL ACCOUNTING / PRINCIPLES OF ACCOUNTS',
    primary: 'FINANCIAL ACCOUNTING',
    members: ['FINANCIAL ACCOUNTING', 'PRINCIPLES OF ACCOUNTS'],
  },
  {
    key: 'english',
    label: 'ENGLISH LANGUAGE / USE OF ENGLISH',
    primary: 'ENGLISH LANGUAGE',
    members: ['ENGLISH LANGUAGE', 'USE OF ENGLISH'],
  },
  {
    key: 'mathematics',
    label: 'MATHEMATICS / GENERAL MATHEMATICS',
    primary: 'MATHEMATICS',
    members: ['MATHEMATICS', 'GENERAL MATHEMATICS'],
  },
];

/** The family a subject name belongs to, by member name or by the slashed
 *  label itself (a dropdown selection arrives as the label). */
export const subjectFamilyOf = (name: unknown): SubjectFamily | null => {
  const v = String(name || '').trim().toUpperCase();
  if (!v) return null;
  for (const f of SUBJECT_FAMILIES) {
    if (f.members.includes(v)) return f;
    if (f.label.toUpperCase() === v) return f;
  }
  return null;
};

/** The canonical name: a family member collapses to the family primary,
 *  everything else keeps its uppercased name. */
export const canonicalVideoSubjectName = (name: unknown): string => {
  const f = subjectFamilyOf(name);
  if (f) return f.primary;
  return String(name || '').trim().toUpperCase();
};

/** The match key: one key per family, the lowercased canonical name
 *  otherwise. Comparing keys on both sides is what makes "either name,
 *  either case" match the same lessons. */
export const subjectKey = (name: unknown): string => {
  const f = subjectFamilyOf(name);
  if (f) return `family:${f.key}`;
  // Batch 939: name variants are the same subject. The registry writes
  // "Literature in English" while the TOS admin form's own subject list
  // says "Literature-in-English", and the old key treated those as two
  // different subjects, so a student registered under one name could
  // never see materials filed under the other. The key now folds every
  // punctuation run into a single space before the lowercase compare, so
  // hyphens, slashes and dots stop splitting one subject in two.
  return canonicalVideoSubjectName(name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
};

/** The slashed display label for a family member, empty otherwise. */
export const familyLabelOf = (name: unknown): string => subjectFamilyOf(name)?.label || '';
