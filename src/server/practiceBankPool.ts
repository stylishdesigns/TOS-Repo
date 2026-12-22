// Batch 1028: the practice-bank mock pool, defined once for every reader.
// The daily generator's hard pool, the WAEC/NECO cycle's draw and the manual
// mock draw all pull from the same shelf: published practice rows for one
// subject, MCQs only (a missing type reads as MCQ), assessment-only rows
// excluded. The separate mock bank retires (the user's call, Tue 22 Dec
// 2026), so these readers share one definition instead of two banks
// drifting apart.
// The registry names subjects in caps ('USE OF ENGLISH', 'BIOLOGY') while
// the bank's practice rows store the Title Case display name ('Use of
// English', 'Biology'), and Firestore equality is case-sensitive. The pool
// therefore matches on the canonical subjectKey (mapKey of the registry
// name), which every row carries, and only falls back to the display-name
// match when no keyed row exists, so a legacy row without a subject key
// still answers.
import { adminDb } from './firebaseAdmin';
import { httpError } from './tenantService';
import { mapKey } from './questionBankLibrary';

const QB_QUESTIONS = 'qbQuestions';
const QB_SCAN_CAP = 2000; // same windowed-read ceiling the bank uses

export interface PracticePoolRow {
  id: string;
  [key: string]: unknown;
}

async function poolRowsByField(field: 'subjectKey' | 'subject', value: string, examKeys: string[], difficulty?: 'hard' | 'easy'): Promise<PracticePoolRow[]> {
  let q: any = adminDb.collection(QB_QUESTIONS)
    .where('kind', '==', 'practice')
    .where('status', '==', 'published')
    .where(field, '==', value)
    .where('examType', 'in', examKeys.slice(0, 10));
  if (difficulty) q = q.where('difficulty', '==', difficulty);
  const snap = await q.get();
  return snap.docs
    .filter((d) => {
      const v = d.data() as Record<string, unknown>;
      return String(v.type || 'mcq') !== 'essay'
        && String(v.use || 'both') !== 'assessment';
    })
    .map((d) => ({ id: d.id, ...((d.data() || {}) as Record<string, unknown>) }) as PracticePoolRow);
}

export async function practicePoolRows(subject: string, examKeys: string[], difficulty?: 'hard' | 'easy'): Promise<PracticePoolRow[]> {
  const keyed = await poolRowsByField('subjectKey', mapKey(subject), examKeys, difficulty);
  const eligible = keyed.length > 0 ? keyed : await poolRowsByField('subject', subject, examKeys, difficulty);
  if (eligible.length > QB_SCAN_CAP) {
    throw httpError(413, `Too many practice questions for "${subject}" to pick from; trim the bank.`);
  }
  return eligible;
}

// Batch 1028: how many published practice MCQs one subject offers a mock.
// Count aggregations, never doc reads: the bank's essays (any use) are
// subtracted, so assessment-only essays never inflate a subject's supply.
export async function countPracticeMcq(subject: string, examKeys: string[]): Promise<number> {
  const countAt = async (field: 'subjectKey' | 'subject', value: string): Promise<number> => {
    const total = await adminDb.collection(QB_QUESTIONS)
      .where('kind', '==', 'practice')
      .where('status', '==', 'published')
      .where(field, '==', value)
      .where('examType', 'in', examKeys.slice(0, 10))
      .count()
      .get();
    const essays = await adminDb.collection(QB_QUESTIONS)
      .where('kind', '==', 'practice')
      .where('status', '==', 'published')
      .where(field, '==', value)
      .where('examType', 'in', examKeys.slice(0, 10))
      .where('type', '==', 'essay')
      .count()
      .get();
    return total.data().count - essays.data().count;
  };
  const keyed = await countAt('subjectKey', mapKey(subject));
  return keyed > 0 ? keyed : await countAt('subject', subject);
}
