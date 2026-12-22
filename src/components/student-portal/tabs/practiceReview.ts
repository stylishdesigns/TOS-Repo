// Batch 168: shared shape for re-opening the post-submit review page for a
// past practice session (Analytics "Review" -> the practice screen).
export interface PracticeReviewRequest {
  sessionId: string;
  subject: string;
  topic: string;
  examType?: string;
  mode?: string;
  answered?: number;
  correct?: number;
  at?: number;
  /** question id -> the option letter the student chose. Sessions stored
   * before batch 168 carry none and cannot be reviewed. */
  answers?: Record<string, string>;
  /** Batch 1042: the session's full question list in its original order, so
   * the review shows every question of the session, the unanswered ones
   * included. Sessions stored before this carry none and fall back to the
   * answered keys. */
  questionIds?: string[];
  /** Batch 288: essays written in this session, as JSON per question id,
   * with the AI marks per essay and the flat marks each essay is graded
   * out of. Sessions without essays carry none. */
  essayAnswers?: Record<string, string>;
  essayMarks?: Record<string, number>;
  essayMaxMarks?: number;
  /** Batch 1040: the AI's per-part grades, so the review shows each part's
   * explanation under its answer. Sessions marked before this carry none. */
  essayGrades?: Record<string, { got: number; max: number; leaves: Array<{ key: string; got: number; max: number; feedback: string }> }>;
}
