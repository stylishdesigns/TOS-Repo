// ---------------------------------------------------------------------------
// mockEssayMath.ts: the pure math of batch 319's essay marking. No Firebase,
// no imports: the routes use it to shape and fold essay marks, and the batch
// tests unit-test it directly.
// ---------------------------------------------------------------------------

/** Case-insensitive subject key, so admin wording never blocks a match. */
export function normSubject(s: unknown): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** A mock key row's essay total. Batch 1039: every essay question carries
 *  exactly 10 marks in total (the user's ruling), so the stored marks on the
 *  frozen paper no longer decide; the marker and every fold read 10. */
export function essayMarksOf(_row?: { marks?: number }): number {
  return 10;
}

/** The slice of a key row the essay math reads (KeyItem satisfies this). */
export interface EssayKeyRow {
  id: string;
  subject?: string;
  topic?: string;
  marks?: number;
  type?: string;
  markingGuide?: string;
}

export interface EssayGradeRow {
  id: string;
  marksAwarded: number;
  essayMarks: number;
  feedback: string;
  missedPoints: string[];
}

/** The essay shape of one attempt's picked subjects, from the scoped key and
 *  the saved answers. Pure: the submit path and the release sweep's
 *  auto-submit both start from it. */
export function essayAttemptFields(scopedKey: EssayKeyRow[], savedAnswers: Record<string, any>): {
  essayRows: EssayKeyRow[];
  essayTotal: number;
  essayAnswered: number;
  anyText: boolean;
  zeroGrades: EssayGradeRow[];
} {
  const essayRows = (scopedKey || []).filter((k) => String((k as any).type || 'mcq') === 'essay');
  const essayTotal = essayRows.reduce((a, k) => a + essayMarksOf(k), 0);
  const answeredRows = essayRows.filter((k) => String(savedAnswers?.[String(k.id)]?.text || '').trim().length > 0);
  const zeroGrades: EssayGradeRow[] = essayRows.map((k) => ({
    id: String(k.id),
    marksAwarded: 0,
    essayMarks: essayMarksOf(k),
    feedback: 'Nothing was submitted for this essay.',
    missedPoints: [],
  }));
  return { essayRows, essayTotal, essayAnswered: answeredRows.length, anyText: answeredRows.length > 0, zeroGrades };
}

/** Fold marked essay rows into an attempt's MCQ score: the combined marks,
 *  the full-paper weight (MCQ questions count one mark each; essays carry
 *  their own totals), and per-subject / per-topic rows that now include the
 *  essay marks. Pure so the marking math is testable without Firestore. */
export function foldEssayMarks(mcq: { answered: number; correct: number; perSubject: any[]; perTopic: any[] }, grades: EssayGradeRow[], keyRows: EssayKeyRow[], mcqCount: number, essayAnswered: number, scoreScale: number): {
  essayScore: number;
  essayTotal: number;
  combined: number;
  answered: number;
  scaled: number;
  weightMarks: number;
  perSubject: Array<{ subject: string; correct: number; total: number }>;
  perTopic: Array<{ subject: string; topic: string; correct: number; total: number }>;
} {
  const keyById = new Map<string, EssayKeyRow>((keyRows || []).map((k) => [String(k.id), k]));
  const subj = new Map<string, { subject: string; correct: number; total: number }>();
  const topic = new Map<string, { subject: string; topic: string; correct: number; total: number }>();
  for (const r of Array.isArray(mcq.perSubject) ? mcq.perSubject : []) {
    subj.set(normSubject(r?.subject), { subject: String(r?.subject || 'General'), correct: Number(r?.correct ?? 0) || 0, total: Number(r?.total ?? 0) || 0 });
  }
  for (const r of Array.isArray(mcq.perTopic) ? mcq.perTopic : []) {
    topic.set(`${normSubject(r?.subject)}||${normSubject(r?.topic)}`, { subject: String(r?.subject || 'General'), topic: String(r?.topic || ''), correct: Number(r?.correct ?? 0) || 0, total: Number(r?.total ?? 0) || 0 });
  }
  let essayScore = 0;
  let essayTotal = 0;
  for (const g of grades || []) {
    const k = keyById.get(String(g.id));
    if (!k) continue;
    const total = essayMarksOf(k);
    const awarded = Math.max(0, Math.min(total, Number(g.marksAwarded) || 0));
    essayScore += awarded;
    essayTotal += total;
    const s = subj.get(normSubject(k.subject)) || { subject: String(k.subject || 'General'), correct: 0, total: 0 };
    s.correct += awarded;
    s.total += total;
    subj.set(normSubject(k.subject), s);
    const tKey = `${normSubject(k.subject)}||${normSubject(k.topic)}`;
    const t = topic.get(tKey) || { subject: String(k.subject || 'General'), topic: String(k.topic || ''), correct: 0, total: 0 };
    t.correct += awarded;
    t.total += total;
    topic.set(tKey, t);
  }
  const weightMarks = (Number(mcqCount) || 0) + essayTotal;
  const scale = Number.isFinite(scoreScale) && Number(scoreScale) > 0 ? Number(scoreScale) : 100;
  return {
    essayScore,
    essayTotal,
    combined: (Number(mcq.correct) || 0) + essayScore,
    answered: (Number(mcq.answered) || 0) + (Number(essayAnswered) || 0),
    scaled: weightMarks > 0 ? Math.round(((Number(mcq.correct) || 0) + essayScore) / weightMarks * scale) : 0,
    weightMarks,
    perSubject: [...subj.values()],
    perTopic: [...topic.values()],
  };
}
