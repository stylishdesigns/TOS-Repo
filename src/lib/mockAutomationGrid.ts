// The automated mock cycle, piece 1 (batch 333): the pure logic behind the
// two-week WAEC/NECO grid and the cycle calendar. No imports at all, so the
// batch tests run this file directly through tsx.
//
// The rules the user set:
//  - the cycle always starts on a Monday and runs fourteen days;
//  - every subject is set up exactly once per cycle, across twelve exam days
//    (Monday to Saturday, two weeks); both Sundays always rest;
//  - a student never meets two of their own subjects in one day, so an exam
//    day carries at most one subject per department, and the three subjects
//    every student takes (English, Mathematics, Civic Education) sit on
//    their own days;
//  - major and minor subjects are always mixed together, in both weeks:
//    no week collects all the majors while the other gets the leftovers;
//  - the core subjects never sit on consecutive exam days;
//  - subjects commonly taught together across departments (Computer Studies
//    with Data Processing, Food and Nutrition with Home Management) never
//    share a day;
//  - every cycle reshuffles, deterministically from its own seed.
//
// Dates are YYYY-MM-DD strings; everything is Africa/Lagos on the server.

export interface AutomationSubject {
  name: string;
  /** Department tags from the registry; 'General' when the subject opens to everyone. */
  departments?: string[];
}

export interface AutomationSettings {
  jamb: { enabled: boolean; perSubject: number; english: number };
  waecNeco: { enabled: boolean; anchorMonday: string; salt: number; majors: string[]; mcqPerSubject: number; essayPerSubject: number };
}

export interface GridSubject { name: string; department: string; major: boolean; combined: boolean; }

export interface GridDay {
  date: string;
  weekday: string;
  /** True on the two Sundays: no mock is set up. */
  rest: boolean;
  subjects: GridSubject[];
}

export interface AutomationCycleGrid {
  cycleIndex: number;
  startMonday: string;
  /** 14 entries, Monday to Sunday, twice. */
  days: GridDay[];
}

export const DEFAULT_MAJORS: string[] = [
  'English Language', 'Mathematics', 'Civic Education',
  'Physics', 'Chemistry', 'Biology', 'Further Mathematics',
  'Economics', 'Financial Accounting', 'Commerce',
  'Literature in English', 'Government',
];

export const DEFAULT_AUTOMATION_SETTINGS: AutomationSettings = {
  jamb: { enabled: false, perSubject: 40, english: 60 },
  waecNeco: { enabled: false, anchorMonday: '2026-12-21', salt: 0, majors: DEFAULT_MAJORS.slice(), mcqPerSubject: 20, essayPerSubject: 5 },
};

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function normName(value: string): string {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// ---------------------------------------------------------------------
// Dates. YYYY-MM-DD in and out, no Date objects leaking past these.
// ---------------------------------------------------------------------

export function isMondayYmd(ymd: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return false;
  return d.getDay() === 1;
}

export function addDaysYmd(ymd: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return ymd;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function diffDaysYmd(a: string, b: string): number {
  const pa = /^(\d{4})-(\d{2})-(\d{2})$/.exec(a || '');
  const pb = /^(\d{4})-(\d{2})-(\d{2})$/.exec(b || '');
  if (!pa || !pb) return 0;
  const da = new Date(Number(pa[1]), Number(pa[2]) - 1, Number(pa[3]));
  const db = new Date(Number(pb[1]), Number(pb[2]) - 1, Number(pb[3]));
  return Math.round((db.getTime() - da.getTime()) / 86400000);
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function weekdayOfYmd(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return '';
  return WEEKDAYS[new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay()] || '';
}

/**
 * Where a date sits on the cycle: dayIndex 0 is the anchor Monday itself,
 * 6 and 13 are the two Sundays (rest), 0-5 and 7-12 are the twelve exam
 * days. Cycles before the anchor come out with a negative cycleIndex, so
 * history stays readable.
 */
export function cycleForDate(anchorMonday: string, ymd: string): { cycleIndex: number; dayIndex: number; isExamDay: boolean; isRestDay: boolean } {
  const total = diffDaysYmd(anchorMonday, ymd);
  const cycleIndex = Math.floor(total / 14);
  const dayIndex = ((total % 14) + 14) % 14;
  const isRestDay = dayIndex === 6 || dayIndex === 13;
  return { cycleIndex, dayIndex, isExamDay: !isRestDay, isRestDay };
}

// ---------------------------------------------------------------------
// Settings validation. Fields outside the whitelist are dropped, never
// stored; invalid values throw with a message the console can show.
// ---------------------------------------------------------------------

export function normalizeAutomationSettings(raw: unknown): AutomationSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as any;
  const jamb = (src.jamb && typeof src.jamb === 'object' ? src.jamb : {}) as any;
  const waecNeco = (src.waecNeco && typeof src.waecNeco === 'object' ? src.waecNeco : {}) as any;
  const intIn = (v: unknown, fallback: number, lo: number, hi: number): number => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < lo || n > hi) return fallback;
    return n;
  };
  const perSubject = intIn(jamb.perSubject, DEFAULT_AUTOMATION_SETTINGS.jamb.perSubject, 1, 200);
  const english = intIn(jamb.english, DEFAULT_AUTOMATION_SETTINGS.jamb.english, 1, 200);
  const anchor = String(waecNeco.anchorMonday || '').trim();
  if (anchor && !isMondayYmd(anchor)) throw new Error('The cycle must start on a Monday. Pick a Monday date.');
  const majors = Array.isArray(waecNeco.majors)
    ? waecNeco.majors.map((x: unknown) => String(x || '').trim()).filter(Boolean)
    : DEFAULT_AUTOMATION_SETTINGS.waecNeco.majors.slice();
  if (majors.length === 0) throw new Error('Pick at least one subject as major.');
  const salt = intIn(waecNeco.salt, 0, 0, 1_000_000_000);
  // Piece 3 (batch 335): the cycle's per-subject paper counts. MCQs come
  // from the published bank (20 a subject today), essays from the shared
  // practice bank's essay shelf (default 5 a subject, the blueprint).
  return {
    jamb: { enabled: jamb.enabled === true, perSubject, english },
    waecNeco: { enabled: waecNeco.enabled === true, anchorMonday: anchor || DEFAULT_AUTOMATION_SETTINGS.waecNeco.anchorMonday, salt, majors, mcqPerSubject: intIn(waecNeco.mcqPerSubject, DEFAULT_AUTOMATION_SETTINGS.waecNeco.mcqPerSubject, 0, 200), essayPerSubject: intIn(waecNeco.essayPerSubject, DEFAULT_AUTOMATION_SETTINGS.waecNeco.essayPerSubject, 0, 50) },
  };
}

// ---------------------------------------------------------------------
// The arranger. Deterministic: the same (subjects, anchor, cycle, salt,
// majors) always produces the same grid, so every reader of a cycle
// agrees without storing it.
// ---------------------------------------------------------------------

const CORE_KEYS = ['english language', 'mathematics', 'civic education'];

// Subjects commonly taught together across departments never share a day.
const LINKED_KEYS: string[][] = [
  ['computer studies', 'data processing'],
  ['food and nutrition', 'home management'],
];

function shuffled<T>(items: T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out;
}

/** The twelve exam-day indices (out of 0..13) are 0-5 and 7-12. */
function examDayIndices(): number[] {
  return [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12];
}

interface Placement {
  byDay: Map<number, GridSubject[]>; // exam-day index -> subjects
  coreDayOf: Map<string, number>; // core subject key -> exam-day index
}

function buildPlacement(
  subjects: Array<{ name: string; key: string; tags: string[]; primary: string; major: boolean }>,
  salt: number,
  cycleIndex: number,
  anchorMonday: string,
  attempt: number,
): Placement {
  const rng = mulberry32(hashSeed(`${anchorMonday}|${cycleIndex}|${salt}`) + attempt * 2654435761);
  const byDay = new Map<number, GridSubject[]>();
  const put = (day: number, s: GridSubject) => {
    const arr = byDay.get(day) || [];
    arr.push(s);
    byDay.set(day, arr);
  };

  // 1. The three core subjects on their own days: two in week one, one in
  // week two, never adjacent, with the exact pattern seeded per cycle.
  const examDays = examDayIndices();
  const patterns: number[][] = [];
  for (const a of examDays) for (const b of examDays) for (const c of examDays) {
    if (!(a < b && b < c)) continue;
    if (b - a < 2 || c - b < 2) continue;
    if (a > 5 || c < 6) continue; // at least one core day in each week
    patterns.push([a, b, c]);
  }
  const pattern = patterns[Math.floor(rng() * patterns.length)] || [0, 3, 7];
  const coreOrder = shuffled(subjects.filter((s) => CORE_KEYS.includes(s.key)), rng);
  const coreDayOf = new Map<string, number>();
  coreOrder.forEach((s, i) => {
    coreDayOf.set(s.key, pattern[i]);
    put(pattern[i], toGridSubject(s));
  });

  // 2. The nine mixed days carry one subject per department.
  const mixed = examDays.filter((d) => !pattern.includes(d));
  const pools = new Map<string, typeof subjects>();
  for (const s of subjects) {
    if (CORE_KEYS.includes(s.key)) continue;
    const arr = pools.get(s.primary) || [];
    arr.push(s);
    pools.set(s.primary, arr);
  }

  // The General pool (subjects that open to everyone) deals one per mixed
  // day in shuffled order; nine registry subjects, nine mixed days.
  const general = pools.get('general') || [];
  const generalOrder = shuffled(general, rng);
  generalOrder.forEach((s, i) => put(mixed[i % mixed.length], toGridSubject(s)));

  // Every department pool: majors first, spread evenly across both weeks,
  // then the minors fill the pool's remaining days.
  for (const [dept, pool] of pools) {
    if (dept === 'general') continue;
    const majors = shuffled(pool.filter((s) => s.major), rng);
    const minors = shuffled(pool.filter((s) => !s.major), rng);
    const w1 = mixed.filter((d) => d <= 5);
    const w2 = mixed.filter((d) => d > 5);
    const deptTaken = (day: number): boolean =>
      (byDay.get(day) || []).some((g) => normName(g.department) === dept || (g.combined && normName(g.department).includes(dept)));
    const freeMajorDay = (from: number[]): number => {
      const free = from.filter((d) => !deptTaken(d));
      return free.length ? free[Math.floor(rng() * free.length)] : -1;
    };
    let flip = rng() < 0.5;
    for (const s of majors) {
      const first = flip ? w2 : w1;
      const second = flip ? w1 : w2;
      let day = freeMajorDay(first);
      if (day < 0) day = freeMajorDay(second);
      if (day >= 0) put(day, toGridSubject(s));
      flip = !flip;
    }
    const usedDays = new Set<number>();
    for (const [d, arr] of byDay) if (arr.some((g) => normName(g.department) === dept || (g.combined && normName(g.department).includes(dept)))) usedDays.add(d);
    const minorsSource = shuffled(mixed.filter((d) => !usedDays.has(d)), rng);
    minors.forEach((s, i) => {
      const day = minorsSource[i];
      if (day !== undefined) put(day, toGridSubject(s));
    });
  }

  return { byDay, coreDayOf };
}

function toGridSubject(s: { name: string; primary: string; major: boolean; tags: string[] }): GridSubject {
  const label = s.tags.length > 1 ? s.tags.map(prettyDept).join(' + ') : prettyDept(s.primary);
  return { name: s.name, department: label, major: s.major, combined: s.tags.length > 1 };
}

function prettyDept(dept: string): string {
  const known: Record<string, string> = {
    general: 'General', science: 'Science', commercial: 'Commercial', arts: 'Arts',
  };
  return known[dept] || dept.charAt(0).toUpperCase() + dept.slice(1);
}

function placementProblems(
  placement: Placement,
  subjects: Array<{ name: string; key: string; tags: string[]; primary: string; major: boolean }>,
): string[] {
  const problems: string[] = [];
  const examDays = examDayIndices();
  // Every subject exactly once, across the twelve exam days.
  const placed: string[] = [];
  for (const d of examDays) for (const s of placement.byDay.get(d) || []) placed.push(normName(s.name));
  for (const s of subjects) {
    const count = placed.filter((p) => p === s.key).length;
    if (count !== 1) problems.push(`${s.name} placed ${count} times`);
  }
  if (placed.length !== subjects.length) problems.push('placement count mismatch');
  // One subject per department per exam day; a combined subject blocks every
  // department it spans.
  for (const d of examDays) {
    const arr = placement.byDay.get(d) || [];
    const seen = new Set<string>();
    for (const s of arr) {
      for (const tag of tagSetOf(s, subjects)) {
        if (seen.has(tag)) problems.push(`${s.name} shares day ${d} on ${tag}`);
        seen.add(tag);
      }
    }
  }
  // The linked subjects never share a day.
  for (const [a, b] of LINKED_KEYS) {
    const dayOf = (key: string) => {
      for (const [d, arr] of placement.byDay) if (arr.some((g) => normName(g.name) === key)) return d;
      return -1;
    };
    const da = dayOf(a); const db = dayOf(b);
    if (da >= 0 && da === db) problems.push(`${a} and ${b} share a day`);
  }
  // Major/minor balance: majors in both weeks, never lopsided.
  let w1 = 0; let w2 = 0;
  for (const d of examDays) for (const s of placement.byDay.get(d) || []) {
    if (!s.major) continue;
    if (d <= 5) w1++; else w2++;
  }
  if (w1 === 0 || w2 === 0) problems.push('a week carries no major subjects');
  if (Math.abs(w1 - w2) > 2) problems.push(`major balance off (${w1} vs ${w2})`);
  return problems;
}

function tagSetOf(s: GridSubject, subjects: Array<{ name: string; key: string; tags: string[] }>): string[] {
  const found = subjects.find((x) => normName(x.name) === normName(s.name));
  return found ? found.tags : [s.department.toLowerCase()];
}

export function buildCycleGrid(
  subjects: AutomationSubject[],
  anchorMonday: string,
  cycleIndex: number,
  salt: number,
  majors: string[],
): AutomationCycleGrid {
  const majorSet = new Set((majors || []).map(normName));
  const seen = new Map<string, { name: string; tags: string[]; primary: string; major: boolean }>();
  for (const s of subjects) {
    const name = String(s?.name || '').trim();
    if (!name) continue;
    const key = normName(name);
    if (!key) continue;
    const rawTags = Array.isArray(s?.departments) && s.departments.length ? s.departments.map((d) => normName(String(d))) : ['general'];
    const tags = rawTags.filter((t, i) => t && rawTags.indexOf(t) === i);
    const primary = tags.find((t) => t !== 'general') || 'general';
    seen.set(key, { name, tags, primary, major: majorSet.has(key) });
  }
  const list = Array.from(seen.values()).map((s) => ({ ...s, key: normName(s.name) }));

  let best: Placement | null = null;
  let bestScore = Infinity;
  for (let attempt = 0; attempt < 80; attempt++) {
    const placement = buildPlacement(list, salt, cycleIndex, anchorMonday, attempt);
    const problems = placementProblems(placement, list);
    const score = problems.length;
    if (score < bestScore) { best = placement; bestScore = score; }
    if (score === 0) break;
  }
  const chosen = best!;
  const days: GridDay[] = [];
  const start = addDaysYmd(anchorMonday, cycleIndex * 14);
  for (let i = 0; i < 14; i++) {
    const date = addDaysYmd(start, i);
    const rest = i === 6 || i === 13;
    days.push({
      date,
      weekday: weekdayOfYmd(date),
      rest,
      subjects: rest ? [] : (chosen.byDay.get(i) || [])
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name)),
    });
  }
  return { cycleIndex, startMonday: start, days };
}

/**
 * Batch 971: JAMB rides a weekly cycle. Monday to Saturday carry the daily
 * mock, Sunday rests. The week containing the date is the whole display
 * window (weekStart Monday through weekEnd Sunday); the writable window is
 * Monday through weekLast Saturday, so the next week's mocks are fixed only
 * when its Monday begins. All arithmetic stays on local dates, matching the
 * helpers above.
 */
export function jambWeekForDate(ymd: string): { weekStart: string; weekLast: string; weekEnd: string; isRestDay: boolean } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return { weekStart: '', weekLast: '', weekEnd: '', isRestDay: false };
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const back = (d.getDay() + 6) % 7; // Monday = 0
  const weekStart = addDaysYmd(ymd, -back);
  const weekLast = addDaysYmd(weekStart, 5); // Saturday
  const weekEnd = addDaysYmd(weekStart, 6); // Sunday, the rest day
  return { weekStart, weekLast, weekEnd, isRestDay: d.getDay() === 0 };
}
