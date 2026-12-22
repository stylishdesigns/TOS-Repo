// The automated mock cycle, piece 3 (batch 335): the WAEC/NECO cycle
// generator. When the TOS admin switches WAEC/NECO automation on, this pass
// makes sure the next two weeks each carry the cycle grid the user checked:
// every exam day holds the subjects the arranger placed there (one per
// department, the three core subjects on their own days, both Sundays
// resting), each subject carries MCQ and essay sections, and WAEC and NECO
// each get their own paper so they never show the same questions on the
// same day. MCQs draw from the shared practice bank, hard questions first
// (batch 1028 retired the separate mock bank); essays draw from
// the shared practice bank's essay shelf, capped at what it holds, so a
// subject without published essays yet runs MCQ-only until the bank grows.
// The console's "Run the cycle generator now" button and the hourly
// scheduler sweep both call the same pass. A day the bank cannot fill is
// reported and retried the next hour; nothing is written half-built.
import { adminDb } from './firebaseAdmin';
import { practicePoolRows } from './practiceBankPool';
import type { Query, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { httpError } from './tenantService';
import {
  addDaysYmd, buildCycleGrid, cycleForDate, DEFAULT_AUTOMATION_SETTINGS,
  normName, normalizeAutomationSettings, type AutomationCycleGrid,
} from '../lib/mockAutomationGrid';
import { buildCycleDayPlan, cycleSlice } from '../lib/mockAutomationCycle';
import {
  audit, examCandidateKeysOf, freezeScheduledMock, lagosToday, loadExamRegistry,
  MOCKS, optionTexts, type KeyItem, type PaperQuestion,
} from './mockRoutes';
import { rowsToPaper } from './mockAutomationDaily';
import { programmeMockIdFor } from './examProgrammeGate';
import { decideSlotDoc } from '../lib/mockAutomationSlotStamp';

const QB_QUESTIONS = 'qbQuestions';

/**
 * BATCH 1008: walk any bank query in windows of 1,000 with cursor pages
 * instead of one fixed-size read, so a growing bank never trips a scan
 * ceiling and the reads stay bounded per page. The walk covers the whole
 * pool: the windows exist to keep every single read small, not to cap how
 * much of the bank the cycle may see.
 */
export async function scanAllDocs(q: Query): Promise<QueryDocumentSnapshot[]> {
  const out: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  for (;;) {
    let page = q.limit(1000);
    if (cursor) page = page.startAfter(cursor);
    const snap = await page.get();
    if (snap.empty) break;
    out.push(...snap.docs);
    if (snap.size < 1000) break;
    cursor = snap.docs[snap.docs.length - 1];
  }
  return out;
}
const MOCK_AUTOMATION = 'mockAutomation';

interface CyclePoolRow {
  id: string; kind?: unknown; type?: unknown; status?: unknown; subject?: unknown;
  topic?: unknown; year?: unknown; text?: unknown; options?: unknown; imageLink?: unknown;
  correct?: unknown; explanation?: unknown; use?: unknown;
}

/**
 * One walk of the WAEC/NECO bank: for every subject, how many published
 * mock-bank MCQs and published practice essays it holds. The plan caps at
 * these numbers, so the whole cycle is planned from this one walk, taken
 * a page at a time so the bank may grow past any fixed read size.
 */
export async function readWaecNecoPools(): Promise<Record<string, { mcq: number; essay: number }>> {
  // BATCH 1008: the bank outgrew the old single-read ceiling and the cycle
  // pass refused to run at all. The scan now walks the bank in pages, so it
  // works at any size and only the per-page read stays small.
  const docs = await scanAllDocs(adminDb.collection(QB_QUESTIONS).where('examType', '==', 'waec_neco'));
  const pools: Record<string, { mcq: number; essay: number }> = {};
  for (const d of docs) {
    const v = d.data() as Record<string, unknown>;
    const subject = String(v.subject || '').trim();
    if (!subject) continue;
    const key = normName(subject);
    const pool = pools[key] || (pools[key] = { mcq: 0, essay: 0 });
    if (String(v.status || '') !== 'published') continue;
    const kind = String(v.kind || '');
    const type = String(v.type || 'mcq');
    // Batch 1028: the separate mock bank retires; the cycle's MCQ pool is
    // the shared practice bank now, counted the way the draw reads it
    // (MCQs only, assessment-only rows stay out).
    if (kind === 'practice' && type !== 'essay' && String(v.use || 'both') !== 'assessment') pool.mcq += 1;
    if (kind === 'practice' && type === 'essay' && String(v.use || 'both') !== 'assessment') pool.essay += 1;
  }
  return pools;
}

// The cycle's MCQ draw, called by the shared freeze for automation drafts.
// Deterministic per programme, date and subject: WAEC and NECO never show
// the same paper on the same day, and neighbouring days rotate through the
// bank instead of repeating it.
export async function pickCycleMockMcq(subject: string, count: number, examKeys: string[], dayKey: string): Promise<{ paper: PaperQuestion[]; key: KeyItem[] }> {
  if (count < 1) return { paper: [], key: [] };
  // Batch 1028: the draw pulls the shared practice bank (the separate mock
  // bank retires), hard questions first and easy only to top up the
  // subjects whose hard shelf is still thin. Each difficulty rotates on its
  // own deterministic slice, so WAEC and NECO still never show the same
  // paper on the same day and neighbouring days keep walking the pool.
  const hard = await practicePoolRows(subject, examKeys, 'hard');
  const easy = hard.length >= count ? [] : await practicePoolRows(subject, examKeys, 'easy');
  const available = hard.length + easy.length;
  if (available < count) {
    throw httpError(409, `Not enough published practice questions for "${subject}": ${available} available, ${count} needed. The day builds once the bank has more.`);
  }
  const hardTake = Math.min(count, hard.length);
  const picked = [
    ...cycleSlice(hard, hardTake, `${examKeys.join(',')}|${dayKey}|${normName(subject)}`),
    ...cycleSlice(easy, count - hardTake, `${examKeys.join(',')}|${dayKey}|${normName(subject)}|easy`),
  ] as unknown as CyclePoolRow[];
  return rowsToPaper(picked as any, subject);
}

export interface AutomationCycleResult {
  enabled: boolean;
  created: Array<{ date: string; programme: string; id: string; questionCount: number }>;
  skipped: string[];
  shortfalls: string[];
  errors: Array<{ date: string; programme: string; error: string }>;
  note: string;
}

// The cycle generator pass. Idempotent exactly like the daily generator: a
// date that already carries its programme mock is skipped, a cancelled or
// void one stays cancelled (the admin's call), a half-built automated draft
// is finished, and a manual draft or scheduled mock the admin made by hand
// is left alone. One day failing never stops the rest of the cycle.
export async function runAutomationCycleSweep(opts: { budgetMs?: number } = {}): Promise<AutomationCycleResult> {
  const started = Date.now();
  const result: AutomationCycleResult = { enabled: false, created: [], skipped: [], shortfalls: [], errors: [], note: '' };
  let settings = DEFAULT_AUTOMATION_SETTINGS;
  try {
    const snap = await adminDb.collection(MOCK_AUTOMATION).doc('global').get();
    if (snap.exists) settings = normalizeAutomationSettings(snap.data());
  } catch (error: any) {
    result.note = 'The automation settings could not be read, so nothing was generated.';
    return result;
  }
  if (!settings.waecNeco.enabled) {
    result.note = 'WAEC and NECO automation is off.';
    return result;
  }
  result.enabled = true;
  const exams = await loadExamRegistry();
  const entry = exams.find((e) => e.key === 'waec');
  if (!entry) {
    result.errors.push({ date: '', programme: '', error: 'The WAEC exam programme is not registered.' });
    return result;
  }
  const subjects = (Array.isArray(entry.subjects) ? (entry.subjects as unknown[]) : [])
    .map((s: unknown) => {
      if (typeof s === 'string') return { name: s, departments: [] as string[] };
      const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
      const name = String(o.name || '');
      const departments = Array.isArray(o.departments) ? (o.departments as unknown[]).map(String) : (o.department ? [String(o.department)] : []);
      return { name, departments };
    })
    .filter((s) => s.name.trim().length > 0);
  const today = lagosToday();
  const anchor = settings.waecNeco.anchorMonday;
  // Batch 958: the sweep rides the cycle window itself, never a sliding
  // fortnight from today. The cycle containing today is the whole writable
  // window: its first Monday through its last Sunday. Only this cycle's
  // days still ahead get written, so no schedule is ever added beyond the
  // cycle while it runs; the day the cycle ends, the next sweep generates
  // the next cycle in full, every subject on every day. WAEC and NECO ride
  // the same window, each programme its own paper.
  const winStart = addDaysYmd(anchor, cycleForDate(anchor, today).cycleIndex * 14);
  const winLast = addDaysYmd(winStart, 13);
  const gridCache = new Map<number, AutomationCycleGrid>();
  const gridFor = (cycleIndex: number): AutomationCycleGrid => {
    let g = gridCache.get(cycleIndex);
    if (!g) {
      g = buildCycleGrid(subjects, anchor, cycleIndex, settings.waecNeco.salt, settings.waecNeco.majors);
      gridCache.set(cycleIndex, g);
    }
    return g;
  };
  // Batch 1016: the full-bank read below only pays for itself when some
  // day in the running cycle still needs building. Check the cheap state
  // first: every writable day's two programme mocks read straight from
  // MOCKS, and when each one already stands where the calendar can see it,
  // the sweep stands down for this hour without touching the question
  // pools. A day that cannot be built yet is never marked complete, so the
  // retry-next-hour walk keeps its footing.
  let cycleComplete = true;
  for (let date = today > winStart ? today : winStart; date <= winLast && cycleComplete; date = addDaysYmd(date, 1)) {
    const cyc = cycleForDate(anchor, date);
    if (cyc.isRestDay) continue;
    const grid = gridFor(cyc.cycleIndex);
    const day = grid.days[cyc.dayIndex];
    if (!day || day.rest || day.subjects.length < 1) continue;
    for (const programme of ['waec', 'neco'] as const) {
      const id = programmeMockIdFor(date, programme);
      try {
        const snap = await adminDb.collection(MOCKS).doc(id).get();
        if (!snap.exists) { cycleComplete = false; break; }
        const verdict = decideSlotDoc((snap.data() || {}) as Record<string, unknown>, date, programme, { rebuildStaleMatched: true });
        if (verdict.action !== 'skip') { cycleComplete = false; break; }
      } catch {
        cycleComplete = false;
        break;
      }
    }
  }
  if (cycleComplete) {
    result.note = 'The running cycle is already planned; nothing to build this hour.';
    return result;
  }
  const pools = await readWaecNecoPools();
  for (let date = today > winStart ? today : winStart; date <= winLast; date = addDaysYmd(date, 1)) {
    if (opts.budgetMs && Date.now() - started > opts.budgetMs) {
      result.note = 'The run reached its time budget; the next sweep continues where it stopped.';
      break;
    }
    const cyc = cycleForDate(anchor, date);
    if (cyc.isRestDay) continue;
    const grid = gridFor(cyc.cycleIndex);
    const day = grid.days[cyc.dayIndex];
    if (!day || day.rest || day.subjects.length < 1) continue;
    const plan = buildCycleDayPlan(day.subjects, settings.waecNeco.mcqPerSubject, settings.waecNeco.essayPerSubject, pools);
    for (const s of plan.shortfalls) if (!result.shortfalls.includes(s)) result.shortfalls.push(s);
    if (plan.specs.length < 1) {
      result.errors.push({ date, programme: 'waec+neco', error: `The bank cannot fill any section on ${date} yet.` });
      continue;
    }
    for (const programme of ['waec', 'neco'] as const) {
      const id = programmeMockIdFor(date, programme);
      try {
        const ref = adminDb.collection(MOCKS).doc(id);
        const snap = await ref.get();
        let draft: any = null;
        if (snap.exists) {
          const existing = snap.data() as Record<string, unknown>;
          // Batch 948: the stamp check comes first. A record whose date stamp
          // does not match the day it sits under is invisible to the calendar
          // while still standing this day down, so the day never fills. The
          // automation's own mismatched record is rebuilt fresh below; a manual
          // one is left alone and reported; cancelled and void stay cancelled.
          // Batch 950: the cycle sweep now rides the same widening the daily
          // sweep passes, so a replaceable leftover here is rebuilt too.
          const verdict = decideSlotDoc(existing, date, programme, { rebuildStaleMatched: true });
          if (verdict.action === 'skip') {
            result.skipped.push(`${date} ${programme}`);
            continue;
          }
          if (verdict.action === 'manual-blocked') {
            result.errors.push({ date, programme, error: `A manual mock record sits under this day with a date stamp that does not match (status ${verdict.status}), so the calendar cannot show it. Re-schedule or delete it from the Mocks console to free the day.` });
            continue;
          }
          if (verdict.action === 'finish') draft = existing;
          // Batch 950: a stale automation leftover, a mismatched automation
          // record or a scheduled record the calendar cannot show falls
          // through and is rebuilt fresh below, through the guarded
          // transaction the no-document path already uses.
        }
        if (!draft) {
          const nowIso = new Date().toISOString();
          draft = {
            id,
            examType: programme,
            examQuestionType: String(entry.questionType || 'mcq'),
            title: programme === 'waec' ? 'WAEC mock' : 'NECO mock',
            date,
            dates: [date],
            status: 'draft',
            questionSource: 'automation',
            subjects: plan.specs.map((s) => ({ ...s, date })),
            dayTimes: null,
            seriesId: null,
            automated: true,
            createdAt: nowIso,
            createdBy: 'automation',
            updatedAt: nowIso,
            updatedBy: 'automation',
          };
          const placed = await adminDb.runTransaction(async (tx) => {
            const again = await tx.get(ref);
            if (again.exists) {
              const d = (again.data() || {}) as Record<string, unknown>;
              // Batch 950: the guard re-asks the shared decision, so a
              // replaceable leftover (including a scheduled record the
              // calendar cannot show) still places its fresh draft and
              // everything else stands down.
              const guard = decideSlotDoc(d, date, programme, { rebuildStaleMatched: true });
              if (guard.action !== 'rebuild' && guard.action !== 'rebuild-replaced') return null;
            }
            tx.set(ref, draft);
            return draft;
          });
          if (!placed) {
            result.skipped.push(`${date} ${programme}`);
            continue;
          }
        }
        const out = await freezeScheduledMock(draft, { uid: 'automation' });
        result.created.push({ date, programme, id: out.id, questionCount: out.questionCount });
        void audit({ area: 'mocks', action: 'automation-generate', mockId: out.id, by: 'automation', examType: programme, date });
      } catch (error: any) {
        result.errors.push({ date, programme, error: String(error?.message || error).slice(0, 300) });
      }
    }
  }
  return result;
}
