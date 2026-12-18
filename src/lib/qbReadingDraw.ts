// Batch 337: the approved reading text is one shared pool of questions. The
// helpers are pure and dependency-free so every reader of the bank can share
// one definition of the rules instead of growing its own. Serving rules:
// student practice serves the whole pool (batch 341's revision, mixed pools
// included); the daily mocks and the admin/tutor assessment picker each draw
// a random 10 of it per activity.
export const READING_TEXT_DRAW = 10;

export function isUseOfEnglishSubject(subject: unknown): boolean {
  return String(subject || '').trim().toLowerCase() === 'use of english';
}

export function isReadingTextTopic(topic: unknown): boolean {
  return String(topic || '').trim().toLowerCase() === 'reading text';
}

// One random draw of the reading-text pool: shuffled fresh every call so two
// activities never present the same ten on purpose, capped at the draw size.
export function drawReadingText<T>(rows: T[], count: number = READING_TEXT_DRAW): T[] {
  const pool = (rows || []).slice();
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, Math.max(0, count));
}
