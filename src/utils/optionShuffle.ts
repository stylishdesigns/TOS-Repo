/**
 * Batch 331: the answer-spread repair helpers.
 *
 * The seeded bank and the first generated imports landed the correct answer
 * on one letter far too often (Physics: 396 of 400 on A; Mathematics: 355 of
 * 480 on A), so the letter itself gave the answer away. These helpers move
 * each question's correct option text under a fresh letter without touching
 * the question text, the explanation, the year or the difficulty. Nothing
 * else on the question changes.
 *
 * Two questions are left alone on purpose: one whose options reference the
 * other options ("all of the above", "none of these" break when their
 * position moves), and one carrying two identical option texts (the correct
 * text could not be tracked across the shuffle).
 */

export interface ShuffleOption { key: string; text: string; }

const SELF_REF_OPTION = /\b(all|none)\s+of\s+(the\s+)?(above|these)\b/i;

export function hasSelfRefOption(options: unknown): boolean {
  if (!Array.isArray(options)) return false;
  return options.some((o) => SELF_REF_OPTION.test(String((o as ShuffleOption)?.text ?? '')));
}

export function hasDuplicateOptionTexts(options: unknown): boolean {
  if (!Array.isArray(options)) return false;
  const texts = options.map((o) => String((o as ShuffleOption)?.text ?? '').trim().toLowerCase());
  return new Set(texts).size !== texts.length;
}

/**
 * Fisher-Yates over the option texts. Seeded by the question id at the call
 * site, so the same question always shuffles the same way and the run can be
 * replayed. Returns null when the question must be left alone.
 */
export function shuffleMcqOptions(
  options: ShuffleOption[],
  correct: string,
  rng: () => number,
): { options: ShuffleOption[]; correct: string } | null {
  if (!Array.isArray(options) || options.length !== 4) return null;
  if (hasSelfRefOption(options) || hasDuplicateOptionTexts(options)) return null;
  const texts = options.map((o) => String(o.text));
  for (let i = texts.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = texts[i]; texts[i] = texts[j]; texts[j] = t;
  }
  const shuffled = options.map((o, i) => ({ key: String(o.key), text: texts[i] }));
  const correctText = String(options.find((x) => String(x.key) === String(correct))?.text ?? '');
  const winner = shuffled.find((o) => o.text === correctText);
  if (!winner) return null;
  return { options: shuffled, correct: winner.key };
}

/** FNV-1a over a string, as a 32-bit seed. */
export function hashSeed(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Small deterministic PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Batch 945: a question handed to the balance-aware repair. */
export interface ShuffleCandidate { id: string; options: ShuffleOption[]; correct: string; }

/** Batch 945: what the balance-aware repair plans for one question. */
export interface BalancedAssignment {
  id: string;
  options: ShuffleOption[];
  correct: string;
  changed: boolean;
}

/**
 * Batch 945: the balance-aware repair. The seeded FY shuffle picks each
 * question's new letter from a per-question rng, so one unlucky id family
 * can keep the answer clustered (Physics came back A-heavy through two
 * seeded runs). This walks a deterministically shuffled candidate order and
 * hands out target letters round-robin, then rotates each question's option
 * texts so the correct text lands on its target letter. Round-robin makes
 * the final spread exactly even (one count of slack at most) for ANY id
 * family, shuffled order keeps the assignment from tracking the bank's own
 * id order, and rotation is a clean permutation so no option text is lost
 * or duplicated. A question whose target already holds its correct text is
 * reported changed=false: it keeps its options untouched and stays out of
 * the write plan, while still counting toward the spread at that letter.
 * Questions with anything other than four options, or whose correct key
 * matches no option, are dropped here; the route counts them as skips.
 */
export function balancedShuffleAssign(
  candidates: ShuffleCandidate[],
  runSeed: string,
): BalancedAssignment[] {
  const order = candidates.filter((c) => {
    if (!Array.isArray(c.options) || c.options.length !== 4) return false;
    return c.options.some((o) => String(o.key) === String(c.correct));
  });
  const rng = mulberry32(hashSeed(runSeed));
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  return order.map((c, i) => {
    const k = c.options.findIndex((o) => String(o.key) === String(c.correct));
    const target = i % 4;
    const d = (target - k + 4) % 4;
    const texts = c.options.map((o) => String(o.text));
    const rotated = d > 0 ? texts.map((_, pos) => texts[(pos - d + 4) % 4]) : texts;
    const options = c.options.map((o, pos) => ({ key: String(o.key), text: rotated[pos] }));
    return { id: c.id, options, correct: String(c.options[target].key), changed: d > 0 };
  });
}
