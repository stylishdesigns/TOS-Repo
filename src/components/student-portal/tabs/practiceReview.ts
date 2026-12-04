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
}
