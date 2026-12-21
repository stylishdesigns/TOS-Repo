// Batch 977: pure helpers for the WAEC/NECO MCQ seed doors. The staff
// mcq-seed route and the fo-db-proxy qb-mcq-seed door share one write path
// (seedMcqsForTopic in questionBankRoutes.ts); this module carries the pieces
// the test chain can exercise without Firestore or AI.

export const MCQ_SEED_EXAM = 'waec_neco';

/** One generated MCQ, straight out of the model's answer sheet. */
export interface ParsedMcq {
  text: string;
  options: { key: 'A' | 'B' | 'C' | 'D'; text: string }[];
  correct: 'A' | 'B' | 'C' | 'D' | '';
  explanation: string;
}

/**
 * Year and difficulty tags for a topic's generated set. The JAMB pattern the
 * owner approved (Tue 15 Dec 2026): one question per year 2007-2026, ten easy
 * then ten hard, so the first half of the set lands on the easy years and the
 * second half on the hard ones. The generator is told to write easier
 * questions first for exactly this reason.
 */
export const assignMcqTags = (count: number): { year: number; difficulty: 'easy' | 'hard' }[] => {
  const tags: { year: number; difficulty: 'easy' | 'hard' }[] = [];
  for (let i = 0; i < count; i++) {
    tags.push({
      year: Math.min(2007 + i, 2026),
      difficulty: i < 10 ? 'easy' : 'hard',
    });
  }
  return tags;
};

const textKey = (t: string): string => t.trim().toLowerCase().replace(/\s+/g, ' ');

/** Split the model's answer sheet into question blocks on the ### markers. */
export const splitMcqBlocks = (raw: string): string[] => {
  const withMarkers = String(raw || '');
  if (!withMarkers.trim()) return [];
  const parts = withMarkers
    .split(/^\s*###\s*$/m)
    .map((b) => b.trim())
    .filter(Boolean);
  // Fallback: a response that dropped the ### markers still splits on the
  // numbered question lines.
  if (parts.length === 1 && !/^1\s*[.:)]/m.test(parts[0]) === false) {
    const numbered = parts[0].split(/(?=(?:^|\n)\s*\d+\s*[.:)])/).map((b) => b.trim()).filter(Boolean);
    return numbered.length > parts.length ? numbered : parts;
  }
  return parts;
};

/** Parse one question block; the validator downstream refuses malformed ones. */
export const parseMcqBlock = (block: string): ParsedMcq | null => {
  const lines = String(block || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const textLines: string[] = [];
  const options: { key: 'A' | 'B' | 'C' | 'D'; text: string }[] = [];
  let correct: ParsedMcq['correct'] = '';
  let explanation = '';
  for (const line of lines) {
    const opt = line.match(/^([A-D])[.:)]\s*(.+)$/);
    if (opt) {
      if (options.length < 4) options.push({ key: opt[1] as 'A', text: opt[2].trim() });
      continue;
    }
    const ans = line.match(/^Answer:\s*([A-D])(?![A-Za-z])/i);
    if (ans) { correct = ans[1].toUpperCase() as 'A'; continue; }
    const exp = line.match(/^Explanation:\s*(.*)$/i);
    if (exp) { explanation = exp[1].trim() || explanation; continue; }
    textLines.push(line);
  }
  if (!textLines.length || options.length !== 4) return null;
  const text = textLines.join(' ').replace(/^\d+\s*[.:)]\s*/, '').trim();
  if (!text) return null;
  return { text, options, correct, explanation };
};

/** Is this parsed MCQ clean enough to save? */
export const validateMcq = (m: ParsedMcq | null): boolean => {
  if (!m) return false;
  if (!m.text || m.text.length > 4000) return false;
  if (m.options.length !== 4) return false;
  const keys = m.options.map((o) => o.key);
  if (keys.join('') !== 'ABCD') return false;
  if (m.options.some((o) => !o.text || o.text.length > 800)) return false;
  if (!['A', 'B', 'C', 'D'].includes(m.correct)) return false;
  if (!m.explanation || m.explanation.length > 4000) return false;
  return true;
};

/** The key that decides "already asked": question text, normalised. */
export const mcqTextKey = (text: string): string => textKey(String(text || ''));
