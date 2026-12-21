// The automated mock cycle, piece 2 (batch 334): the daily generator's pure
// logic. JAMB first: every day one all-subject paper, questions drawn hard
// only from the shared practice bank, and Use of English keeps its sectional
// order. The rules the user set:
//  - one mock per day for JAMB, every subject on the registry inside it,
//    each subject `perSubject` questions (40) and Use of English `english`
//    (60);
//  - the draw only ever touches hard-tagged practice questions, never the
//    easy ones and never a second mock bank;
//  - Use of English keeps the paper's real anatomy: comprehension first,
//    then the cloze passage, then the approved reading text, then lexis and
//    structure (interpretation, antonyms, synonyms, sentence completion),
//    then oral forms; questions shuffle inside a section, never across one;
//  - a passage's questions stay together with their passage;
//  - neighbouring days draw different windows over the bank, so two days
//    share as few questions as the bank's size allows.
//
// No imports at all, so the batch tests run this file directly through tsx.

export interface EnglishSectionWant { key: string; want: number; }

// The JAMB Use of English paper's real anatomy, as the user confirmed it
// against the official syllabus and their remix books: Section A
// comprehension 25 (one passage, five questions; one cloze passage, ten; the
// approved reading text, ten), Section B lexis and structure 25 (sentence
// interpretation, antonyms, synonyms, sentence completion), Section C oral
// forms 10.
export const ENGLISH_WANTS: EnglishSectionWant[] = [
  { key: 'comprehension', want: 5 },
  { key: 'cloze', want: 10 },
  { key: 'readingText', want: 10 },
  { key: 'interpretation', want: 5 },
  { key: 'antonyms', want: 5 },
  { key: 'synonyms', want: 5 },
  { key: 'completion', want: 10 },
  { key: 'oral', want: 10 },
];

export const ENGLISH_TOTAL = ENGLISH_WANTS.reduce((n, w) => n + w.want, 0);

// Bucket keywords, checked in this order: the reading text before the
// comprehension, so a topic naming both lands in the reading text, and the
// cloze before the comprehension, so "cloze passage" never reads as a plain
// passage. The approved reading text carries the book's own names too, since
// the bank may tag it by title rather than by section.
const ENGLISH_BUCKET_PATTERNS: Array<[string, string[]]> = [
  ['readingText', ['reading text', 'approved text', 'approved reading', 'the life changer', 'wounds to wings']],
  ['cloze', ['cloze']],
  ['comprehension', ['comprehension', 'passage']],
  ['interpretation', ['interpretation']],
  ['antonyms', ['antonym']],
  ['synonyms', ['synonym']],
  ['completion', ['completion']],
  ['oral', ['oral', 'vowel', 'consonant', 'rhyme', 'stress', 'emphatic', 'diphthong']],
];

export function normLabel(v: unknown): string {
  return String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Where a Use of English question sits in the paper: the first bucket whose
// keyword appears in the question's topic or class, else the tail.
export function englishBucketOf(topic: unknown, klass?: unknown): string {
  const hay = normLabel(`${String(topic ?? '')} ${String(klass ?? '')}`);
  if (!hay) return 'tail';
  for (const [key, patterns] of ENGLISH_BUCKET_PATTERNS) {
    if (patterns.some((p) => hay.includes(p))) return key;
  }
  return 'tail';
}

// The paper order, tail last: anything the bank tags in a way the buckets do
// not recognise still rides the paper, at the end.
export const ENGLISH_SECTION_ORDER: string[] = [...ENGLISH_WANTS.map((w) => w.key), 'tail'];

// The anatomy scaled to the settings' Use of English total. At 60 the split
// is the exact paper; other totals scale proportionally with the rounding
// drift settled on the last section.
export function scaledEnglishWants(total: number): EnglishSectionWant[] {
  const t = Math.max(1, Math.round(Number(total) || ENGLISH_TOTAL));
  const out = ENGLISH_WANTS.map((w) => ({ key: w.key, want: Math.max(1, Math.round((w.want * t) / ENGLISH_TOTAL)) }));
  let sum = out.reduce((n, w) => n + w.want, 0);
  let i = out.length - 1;
  while (sum > t && i >= 0 && out[i].want > 1) {
    out[i].want -= 1;
    sum -= 1;
    if (out[i].want <= 1) i -= 1;
  }
  if (sum < t && out.length > 0) out[out.length - 1].want += t - sum;
  return out;
}

// ---------------------------------------------------------------------
// Subjects. The daily JAMB mock takes every subject on the registry.
// ---------------------------------------------------------------------

export interface JambDailySubject { subject: string; count: number; essay: number; }

export function buildJambDailySubjects(
  registrySubjects: Array<{ name: string; departments?: string[] }>,
  perSubject: number,
  english: number,
): { subjects: JambDailySubject[]; englishName: string } {
  const list = (Array.isArray(registrySubjects) ? registrySubjects : [])
    .map((s) => String((s && (s as { name?: unknown }).name) || '').trim())
    .filter(Boolean);
  if (list.length === 0) {
    throw new Error('The JAMB registry has no subjects yet, so the daily generator has nothing to set up.');
  }
  if (!list.some((n) => normLabel(n) === 'use of english')) {
    throw new Error('The JAMB registry must carry "Use of English" before the daily generator can run.');
  }
  const subjects = list.map((name) => ({
    subject: name,
    count: normLabel(name) === 'use of english' ? Math.max(1, Math.round(Number(english) || ENGLISH_TOTAL)) : Math.max(1, Math.round(Number(perSubject) || 40)),
    essay: 0,
  }));
  return { subjects, englishName: list.find((n) => normLabel(n) === 'use of english') || '' };
}

// ---------------------------------------------------------------------
// Dates and rotation. The bank is finite, so each day draws a window that
// slides one full draw forward, keeping neighbouring days as far apart as
// the pool allows. YYYY-MM-DD in, everything Africa/Lagos on the server.
// ---------------------------------------------------------------------

const EPOCH_DAY = Math.floor(Date.UTC(2026, 0, 1) / 86400000);

export function daysSinceEpoch(dayKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || ''));
  if (!m) return 0;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000) - EPOCH_DAY;
}

function hashId(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// A stable window over a flat pool: the pool is ordered by a hash of each
// item's id, and the window slides one full draw forward each day.
export function rotateSlice<T extends { id: string }>(pool: T[], count: number, dayKey: string): T[] {
  if (pool.length === 0 || count < 1) return [];
  const ordered = pool.slice().sort((a, b) => hashId(a.id) - hashId(b.id) || String(a.id).localeCompare(String(b.id)));
  const n = Math.min(count, ordered.length);
  const base = (((daysSinceEpoch(dayKey) * n) % ordered.length) + ordered.length) % ordered.length;
  const out: T[] = [];
  for (let j = 0; j < n; j++) out.push(ordered[(base + j) % ordered.length]);
  return out;
}

export interface PoolItem { id: string; topic: string; year: number | null; }

// Passage buckets keep a whole passage together: the slice walks the topics
// in a stable hashed order and takes whole passages until the want is met,
// each passage's own questions kept in their numbered order.
export function passageSlice<T extends PoolItem>(pool: T[], count: number, dayKey: string): T[] {
  if (pool.length === 0 || count < 1) return [];
  const groups = new Map<string, T[]>();
  for (const q of pool) {
    const key = normLabel(q.topic) || q.id;
    const arr = groups.get(key) || [];
    arr.push(q);
    groups.set(key, arr);
  }
  const topicKeys = Array.from(groups.keys()).sort((a, b) => hashId(a) - hashId(b) || a.localeCompare(b));
  const start = ((daysSinceEpoch(dayKey) % topicKeys.length) + topicKeys.length) % topicKeys.length;
  const ordered = topicKeys.map((_, k) => (groups.get(topicKeys[(start + k) % topicKeys.length]) || []).slice()
    .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || String(a.id).localeCompare(String(b.id))));
  // One passage first: a passage that can fill the whole draw on its own is
  // the pick, so a comprehension day reads one passage, not two. Only when
  // no passage is big enough do whole passages stack, each one still a
  // single unbroken block.
  const big = ordered.find((g) => g.length >= count);
  if (big) return big.slice(0, count);
  const out: T[] = [];
  for (const g of ordered) {
    for (const q of g) {
      if (out.length >= count) break;
      out.push(q);
    }
    if (out.length >= count) break;
  }
  return out;
}

// The gap number a cloze question answers: the "gap (n)" in its stem, the
// last match when the passage text itself carries gap wording. Unparsed
// rows sort last.
export function clozeGapNumberOf(text: unknown): number {
  const hay = String(text ?? '');
  let gap = Number.MAX_SAFE_INTEGER;
  const re = /gap\s*\((\d+)\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(hay))) gap = Number(m[1]);
  return gap;
}

// Batch 984: the cloze section's own draw. One whole passage — every one of
// its questions, easy and hard alike — in the passage's own gap order: JAMB
// runs the gaps 1 to 10 in exam order and never shuffles them, so a frozen
// paper must not either. The passage rotates day by day over the bank's
// passages, and when no single passage can fill the want, whole passages
// stack in the rotated order, each one still a single gap-ordered block.
export function pickClozePassage<T extends { id: string; year?: unknown; text?: unknown }>(pool: T[], want: number, dayKey: string): T[] {
  if (!pool || pool.length === 0 || want < 1) return [];
  const groups = new Map<string, T[]>();
  for (const q of pool) {
    const key = String((q as { year?: unknown }).year ?? '');
    const arr = groups.get(key) || [];
    arr.push(q);
    groups.set(key, arr);
  }
  const keys = Array.from(groups.keys()).sort((a, b) => hashId(a) - hashId(b) || a.localeCompare(b));
  if (keys.length === 0) return [];
  const start = ((daysSinceEpoch(dayKey) % keys.length) + keys.length) % keys.length;
  const ordered = keys.map((_, k) => {
    const members = (groups.get(keys[(start + k) % keys.length]) || []).slice();
    members.sort((a, b) => clozeGapNumberOf((a as { text?: unknown }).text) - clozeGapNumberOf((b as { text?: unknown }).text) || String(a.id).localeCompare(String(b.id)));
    return members;
  });
  const big = ordered.find((g) => g.length >= want);
  if (big) return big.slice(0, want);
  const out: T[] = [];
  for (const g of ordered) {
    for (const q of g) {
      if (out.length >= want) break;
      out.push(q);
    }
    if (out.length >= want) break;
  }
  return out;
}

// A flat bucket's window, shuffled inside the section only. The shuffle is
// seeded by the day and the section, so the same day always builds the same
// section and neighbouring days differ.
export function sectionSlice<T extends PoolItem>(pool: T[], count: number, dayKey: string, salt: string): T[] {
  const window = rotateSlice(pool, count, dayKey);
  let state = hashId(`${dayKey}|${salt}`) || 1;
  for (let i = window.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state / 4294967296) * (i + 1));
    [window[i], window[j]] = [window[j], window[i]];
  }
  return window;
}

const PASSAGE_BUCKETS = new Set(['comprehension', 'cloze', 'readingText']);

// The Use of English draw: split the pool into sections, take each section's
// window in the paper's order, and fill any shortfall from the tail so the
// paper still carries its full count when the bank's tags miss a section.
export function assembleEnglishPaper<T extends PoolItem>(
  pool: T[],
  want: number,
  dayKey: string,
  opts?: { clozeFull?: Array<T & { text?: unknown }> },
): { items: T[]; shortfalls: Array<{ section: string; missing: number }> } {
  const wants = scaledEnglishWants(want);
  const buckets = new Map<string, T[]>();
  for (const q of pool) {
    const key = englishBucketOf((q as { topic?: unknown; klass?: unknown }).topic, (q as { klass?: unknown }).klass);
    const arr = buckets.get(key) || [];
    arr.push(q);
    buckets.set(key, arr);
  }
  const items: T[] = [];
  const shortfalls: Array<{ section: string; missing: number }> = [];
  for (const w of wants) {
    const need = Math.min(w.want, Math.max(0, want - items.length));
    if (need < 1) break;
    // Batch 984: the cloze section rides one whole passage (the full easy
    // plus hard pool, gap-ordered) instead of the hard-only slice, which
    // split a passage across two because each passage holds only five hard
    // questions of its ten.
    const got = w.key === 'cloze' && opts?.clozeFull && opts.clozeFull.length > 0
      ? pickClozePassage(opts.clozeFull, need, dayKey)
      : PASSAGE_BUCKETS.has(w.key)
        ? passageSlice(buckets.get(w.key) || [], need, dayKey)
        : sectionSlice(buckets.get(w.key) || [], need, dayKey, w.key);
    items.push(...got);
    if (got.length < need) shortfalls.push({ section: w.key, missing: need - got.length });
  }
  if (shortfalls.length > 0 && items.length < want) {
    const used = new Set(items.map((q) => q.id));
    const fillPool = (buckets.get('tail') || []).filter((q) => !used.has(q.id));
    items.push(...sectionSlice(fillPool, want - items.length, dayKey, 'tail-fill'));
  }
  return { items: items.slice(0, Math.max(0, want)), shortfalls };
}

// The seven days the generator keeps filled, today first.
export const AUTOMATION_DAYS_AHEAD = 7;
