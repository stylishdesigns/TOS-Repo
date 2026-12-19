// Batch 340: the Use of English comprehension and cloze passages. Every
// question in a passage carries its own copy of the passage inside its own
// text, so the practice room repeated the passage for every question (the
// user's Fri 18 Dec 2026 report). The bank's shape is one passage per exam
// year per topic: five questions on a comprehension passage, ten on a cloze
// passage. The ruled presentation is JAMB's: the passage pinned on screen
// while its questions run one after another, the passage clearing only when
// all of its questions are answered, and a passage never split across a
// session's length cut. The helpers here are pure and dependency-free so the
// practice room, the review screens and any later reader of the bank share
// one definition of the rule instead of growing its own.
import { isReadingTextTopic, isUseOfEnglishSubject } from './qbReadingDraw.ts';

export const PASSAGE_TOPICS: Record<string, string> = {
  comprehension: 'Comprehension',
  'cloze passage': 'Cloze passage',
};

// 'comprehension' | 'cloze passage' when the topic names a passage section,
// else ''. The match is exact: the bank tags these sections by those names.
export function passageTopicOf(topic: unknown): string {
  const key = String(topic || '').trim().toLowerCase();
  return PASSAGE_TOPICS[key] ? key : '';
}

// One passage group: exam key, topic and year. The bank holds exactly one
// passage per year per topic, so the trio names the group without touching
// the stored data. Empty for any question that is not a passage question.
export function passageKeyOf(q: { subject?: unknown; topic?: unknown; year?: unknown; examType?: unknown }): string {
  if (!q || !isUseOfEnglishSubject(q.subject)) return '';
  const topic = passageTopicOf(q.topic);
  if (!topic) return '';
  return `pg:${String(q.examType || '').trim().toLowerCase()}:${topic}:${String(q.year ?? '')}`;
}

// Batch 344: the passage family is the three topics that only ever ride a
// practice session whole: the two passage topics plus the approved reading
// text. The all-topics cutoff below reads its rows through one helper so
// the practice room and any later reader share the same definition.
export function passageFamilyTopicOf(topic: unknown): string {
  const key = String(topic || '').trim().toLowerCase();
  if (PASSAGE_TOPICS[key]) return key;
  if (isReadingTextTopic(key)) return 'reading text';
  return '';
}

export function isPassageFamilyRow(row: { topic?: unknown } | null | undefined): boolean {
  if (!row) return false;
  return passageFamilyTopicOf(row.topic) !== '';
}

// Batch 344: the all-topics cutoff. At this many questions selected and
// above a mixed session carries the passage family again; below it, the
// three passage topics never enter the draw.
// Batch 962: the count dropdown returns for the passage topics. A chosen
// count must be servable in whole passages, so the options ride the greatest
// common passage size of the pool (five questions per comprehension passage,
// ten per cloze or reading-text block). Zero when the pool carries no
// passage group, so ordinary topics keep their adaptive ladder.
export function passageServeStepOf<T extends { subject?: unknown; topic?: unknown; year?: unknown; examType?: unknown }>(rows: T[]): number {
  const sizes = new Map<string, number>();
  for (const row of rows) {
    const key = passageKeyOf(row);
    if (!key) continue;
    sizes.set(key, (sizes.get(key) || 0) + 1);
  }
  let step = 0;
  for (const size of sizes.values()) {
    if (step === 0) { step = size; continue; }
    let a = step;
    let b = size;
    while (b) { const t = a % b; a = b; b = t; }
    step = a;
  }
  return step;
}

export const ALL_TOPICS_PASSAGE_MIN = 40;

export interface PassageSplit {
  passage: string;
  stems: Record<string, string>;
}

// Split a passage group into the shared passage and each member's own stem.
// The passage is the longest prefix every member's text shares. When that
// prefix ends mid-line (the cloze instruction "The word that best fills gap ("
// rides the prefix) the partial line is pushed back onto the stems, so the
// passage ends on a line boundary and each question reads whole. Returns null
// when the group cannot be split safely: one member, a too-short passage, or
// a member with no stem of its own. A null split renders the old way.
export function splitPassageGroup<T extends { id?: unknown; text?: unknown }>(members: T[]): PassageSplit | null {
  const rows = (members || []).filter((m) => m && String(m.text || '').trim().length > 0);
  if (rows.length < 2) return null;
  let prefix = String(rows[0].text);
  for (const row of rows.slice(1)) {
    const text = String(row.text);
    let i = 0;
    const limit = Math.min(prefix.length, text.length);
    while (i < limit && prefix[i] === text[i]) i += 1;
    prefix = prefix.slice(0, i);
    if (!prefix) return null;
  }
  if (!/\n$/.test(prefix)) {
    const cut = prefix.lastIndexOf('\n');
    if (cut >= 0) {
      const tail = prefix.slice(cut + 1);
      // Only a short shared lead-in moves onto the stems; a long tail would
      // mean the passage itself is being cut mid-line.
      if (tail.length > 0 && tail.length <= 100) prefix = prefix.slice(0, cut + 1);
    }
  }
  const passage = prefix.replace(/\s+$/, '');
  if (passage.length < 120) return null;
  const stems: Record<string, string> = {};
  for (const row of rows) {
    const stem = String(row.text).slice(prefix.length).trim();
    if (!stem) return null;
    stems[String(row.id ?? '')] = stem;
  }
  return { passage, stems };
}

// A passage's questions run in exam order. The cloze questions carry their
// gap number in the stem ("The word that best fills gap (6) is"), so a cloze
// group sorts by gap number; anything unparsed keeps the bank order behind it.
// Comprehension questions have no numbers and keep the bank order.
export function orderPassageMembers<T>(members: T[], stems: Record<string, string> | null, topic: string): T[] {
  const list = (members || []).slice();
  if (topic !== 'cloze passage' || !stems) return list;
  const gapOf = (m: T): number => {
    const stem = stems[String((m as { id?: unknown }).id ?? '')] || '';
    const gap = /gap\s*\((\d+)\)/i.exec(stem) || /^(\d+)\)/.exec(stem.trim());
    return gap ? Number(gap[1]) : Number.MAX_SAFE_INTEGER;
  };
  return list
    .map((m, i) => ({ m, i, gap: gapOf(m) }))
    .sort((a, b) => a.gap - b.gap || a.i - b.i)
    .map((x) => x.m);
}

// Batch 984: a cloze passage's gaps renumber to where the passage sits in
// the session. JAMB numbers each blank with the question that answers it,
// so a passage landing on questions 11 to 20 reads gaps 11 to 20, not the
// bank's 1 to 10. Pure display: the bank keeps its own numbering.
export function clozeStemAtPosition(stem: unknown, position: number): string {
  const n = Math.max(1, Math.round(Number(position) || 1));
  return String(stem || '').replace(/gap\s*\(\d+\)/i, `gap (${n})`);
}

// The passage text's own blank markers "(1)".."(count)" ride the same
// offset, so the numbered gaps a student reads match the question numbers
// above them. Anything outside the passage's gap range stays untouched.
export function clozePassageAtOffset(passage: unknown, offset: number, gapCount: number): string {
  const base = Math.max(0, Math.floor(Number(offset) || 0));
  const count = Math.max(1, Math.floor(Number(gapCount) || 10));
  return String(passage || '').replace(/\((\d+)\)/g, (m, d: string) => {
    const k = Number(d);
    return k >= 1 && k <= count ? `(${base + k})` : m;
  });
}

export interface DrawSessionOptions<T> {
  stemGroupOf?: (row: T) => string;
  isReadingTextRow?: (row: T) => boolean;
  readingCap?: number;
}

// The session draw. Every session honours the length the student picked
// (batch 337 accidentally fixed every normal session at three). The pool is
// cut into atomic blocks first, passage groups and combined stems included,
// so a passage enters a session whole or not at all: five comprehension
// questions or ten cloze questions always ride together with their passage.
// Singles fill the exact remainder, and inside a mixed pool the approved
// reading text still caps at one block of ten (batch 337's ruling). When only
// whole blocks can fill what is left, the session overshoots by at most one
// block rather than splitting a passage.
export function drawSessionPick<T extends { id?: unknown; text?: unknown; subject?: unknown; topic?: unknown; year?: unknown; examType?: unknown }>(pool: T[], count: number, opts: DrawSessionOptions<T> = {}): T[] {
  const rows = (pool || []).filter(Boolean);
  const total = Math.max(1, Math.floor(Number(count) || rows.length));
  const passageMembers = new Map<string, T[]>();
  const ungrouped: T[] = [];
  for (const row of rows) {
    const key = passageKeyOf(row);
    if (key) {
      const list = passageMembers.get(key);
      if (list) list.push(row);
      else passageMembers.set(key, [row]);
    } else {
      ungrouped.push(row);
    }
  }
  const stemGroupOf = opts.stemGroupOf || (() => '');
  const stemMembers = new Map<string, T[]>();
  const loners: T[] = [];
  for (const row of ungrouped) {
    const sg = String(stemGroupOf(row) || '').trim();
    if (sg) {
      const list = stemMembers.get(sg);
      if (list) list.push(row);
      else stemMembers.set(sg, [row]);
    } else {
      loners.push(row);
    }
  }
  const blocks: T[][] = [];
  passageMembers.forEach((members, key) => {
    // key shape: pg:<exam>:<topic>:<year>; topic words carry no colon.
    const topic = String(key.split(':')[2] || '');
    let stems: Record<string, string> | null = null;
    try {
      const split = splitPassageGroup(members);
      if (split) stems = split.stems;
    } catch {
      stems = null;
    }
    blocks.push(orderPassageMembers(members, stems, topic));
  });
  stemMembers.forEach((members) => blocks.push(members.slice()));
  for (const row of loners) blocks.push([row]);
  for (let i = blocks.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = blocks[i];
    blocks[i] = blocks[j];
    blocks[j] = tmp;
  }
  const picked: T[] = [];
  const deferred: T[][] = [];
  let reading = 0;
  const cap = Number.isFinite(opts.readingCap as number) ? Number(opts.readingCap) : Infinity;
  for (const block of blocks) {
    const loneReading = block.length === 1 && opts.isReadingTextRow && opts.isReadingTextRow(block[0]);
    if (loneReading) {
      if (reading >= cap || picked.length >= total) continue;
      picked.push(block[0]);
      reading += 1;
      continue;
    }
    if (picked.length + block.length <= total) picked.push(...block);
    else deferred.push(block);
  }
  while (picked.length < total && deferred.length > 0) {
    const block = deferred.shift();
    if (block) picked.push(...block);
  }
  return picked;
}

// Batch 343: the approved reading text pins its title the way a passage
// panel pins its passage. The bank carries no title field, so the title is
// read from the questions themselves: any reading-text question that names
// an approved text names the text its pool belongs to. A pool without a
// naming question falls back to the plain topic label. Pure and
// dependency-free like the rest of this module.
const READING_TEXT_TITLES: Array<[RegExp, string]> = [
  [/wounds\s+to\s+wings/i, 'Wounds to Wings'],
  [/the\s+life\s+changer/i, 'The Life Changer'],
];

export function readingTextTitleOf(texts: unknown[]): string {
  for (const raw of texts || []) {
    const text = String(raw || '');
    for (const [pattern, title] of READING_TEXT_TITLES) {
      if (pattern.test(text)) return title;
    }
  }
  return 'Reading text';
}

// Batch 344: the title a reading-text pool presents, read from the WHOLE
// pool rather than the served session so a run without a naming question
// still shows the book's name.
export function readingTextPoolTitleOf<T extends { topic?: unknown; text?: unknown }>(rows: T[]): string {
  return readingTextTitleOf((rows || []).filter((r) => isReadingTextTopic(r.topic)).map((r) => r.text));
}

export interface ReadingRunInfo {
  title: string;
  first: number;
  last: number;
}

// Group a session's reading-text questions into consecutive runs and map
// each member to its run. A run is the batch of reading-text questions that
// sit together in the session; singles scattered between other topics are
// runs of one. The title is read once from the session's own reading-text
// rows so every run of the same pool shows the same text name.
export function readingTextRunsOf<T extends { id?: unknown; text?: unknown; topic?: unknown }>(rows: T[], poolTitle?: string): Map<unknown, ReadingRunInfo> {
  const out = new Map<unknown, ReadingRunInfo>();
  const list = rows || [];
  // Batch 344: the pool's own naming row wins when one is passed: the
  // naming questions are a handful of the bank's rows, so a short run can
  // easily hold none of them.
  const title = (poolTitle || '').trim() || readingTextTitleOf(list.filter((r) => isReadingTextTopic(r.topic)).map((r) => r.text));
  let start = -1;
  const flush = (endExclusive: number) => {
    if (start < 0) return;
    const info: ReadingRunInfo = { title, first: start + 1, last: endExclusive };
    for (let i = start; i < endExclusive; i += 1) out.set(list[i].id, info);
    start = -1;
  };
  list.forEach((row, i) => {
    if (isReadingTextTopic(row.topic)) {
      if (start < 0) start = i;
    } else {
      flush(i);
    }
  });
  flush(list.length);
  return out;
}


// Batch 960: split a pool into the passage families and everything else.
function splitPassageFamilies<T extends { topic?: unknown }>(rows: T[]): { comp: T[]; cloze: T[]; reading: T[]; slim: T[] } {
  const comp: T[] = [];
  const cloze: T[] = [];
  const reading: T[] = [];
  const slim: T[] = [];
  for (const row of rows) {
    const fam = passageFamilyTopicOf(row.topic);
    if (fam === 'comprehension') comp.push(row);
    else if (fam === 'cloze passage') cloze.push(row);
    else if (fam === 'reading text') reading.push(row);
    else slim.push(row);
  }
  return { comp, cloze, reading, slim };
}

// Batch 960: the all-topics mix at the cutoff and above carries each passage
// family exactly once, on the user's Fri 18 Dec 2026 ruling: one comprehension
// passage (its questions ride whole), one cloze passage (its questions), one
// reading-text stretch capped at ten. The rest of the session fills from the
// non-passage topics. No family ever repeats inside one session, and every
// passage stays contiguous so the pinned-passage presentation keeps working.
export function allTopicsMix<T extends { id?: unknown; text?: unknown; subject?: unknown; topic?: unknown; year?: unknown; examType?: unknown }>(
  pool: T[],
  requested: number,
  opts: DrawSessionOptions<T> = {},
): T[] {
  const rows = (pool || []).filter(Boolean);
  const { comp, cloze, reading, slim } = splitPassageFamilies(rows);
  const pickOnePassage = (list: T[]): T[] => {
    const groups = new Map<string, T[]>();
    for (const row of list) {
      const key = passageKeyOf(row);
      const group = groups.get(key);
      if (group) group.push(row);
      else groups.set(key, [row]);
    }
    const all = Array.from(groups.values());
    if (all.length === 0) return [];
    return (all[Math.floor(Math.random() * all.length)] || []).slice();
  };
  const compBlock = pickOnePassage(comp);
  const clozeBlock = pickOnePassage(cloze);
  let readBlock: T[] = [];
  if (reading.length > 0) {
    const cap = Math.min(10, reading.length);
    const start = Math.floor(Math.random() * Math.max(1, reading.length - cap + 1));
    readBlock = reading.slice(start, start + cap);
  }
  const budget = Math.max(0, Math.floor(Number(requested) || 0));
  const rest = Math.max(0, Math.min(budget - (compBlock.length + clozeBlock.length + readBlock.length), slim.length));
  const singles = rest > 0 ? drawSessionPick<T>(slim, rest, { stemGroupOf: opts.stemGroupOf }) : [];
  const units: T[][] = [];
  if (compBlock.length) units.push(compBlock);
  if (clozeBlock.length) units.push(clozeBlock);
  if (readBlock.length) units.push(readBlock);
  for (const row of singles) units.push([row]);
  for (let i = units.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = units[i];
    units[i] = units[j];
    units[j] = tmp;
  }
  const picked: T[] = [];
  for (const unit of units) picked.push(...unit);
  return picked;
}

// Batch 960: the largest all-topics session the once-each rule can fill from
// this pool: one group per grouped family, the reading cap, and every
// non-passage row. Drives the length dropdown and its clamp so the selector
// never offers a number the draw cannot serve.
export function allTopicsServeMax<T extends { topic?: unknown }>(pool: T[]): number {
  const rows = (pool || []).filter(Boolean);
  const { comp, cloze, reading, slim } = splitPassageFamilies(rows);
  const biggestGroup = (list: T[]): number => {
    const groups = new Map<string, number>();
    for (const row of list) {
      const key = passageKeyOf(row);
      groups.set(key, (groups.get(key) || 0) + 1);
    }
    let biggest = 0;
    groups.forEach((n) => { if (n > biggest) biggest = n; });
    return biggest;
  };
  return slim.length + biggestGroup(comp) + biggestGroup(cloze) + Math.min(10, reading.length);
}
