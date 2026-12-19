// The automated mock cycle, piece 2 (batch 334): the daily generator. When
// the TOS admin switches JAMB automation on, this pass makes sure the
// running week (Monday to Saturday; Sunday rests) carries its daily
// all-subject mock on each of its days: every subject on the
// registry, questions drawn hard-only from the shared practice bank, and Use
// of English keeping its sectional order. The console's "Run the daily
// generator now" button and the hourly scheduler sweep both call the same
// pass. A day the bank cannot yet fill is reported and retried the next
// hour; nothing is written half-built.
//
// The freeze itself stays in mockRoutes (one paper path for the console and
// this generator); this module only decides what to build and draws the
// questions.
import { adminDb } from './firebaseAdmin';
import { httpError } from './tenantService';
import { addDaysYmd, DEFAULT_AUTOMATION_SETTINGS, jambWeekForDate, normalizeAutomationSettings, weekdayOfYmd } from '../lib/mockAutomationGrid';
import {
  assembleEnglishPaper, buildJambDailySubjects, englishBucketOf,
  rotateSlice, type JambDailySubject, type PoolItem,
} from '../lib/mockAutomationDaily';
import {
  audit, examCandidateKeysOf, freezeScheduledMock, lagosToday, loadExamRegistry,
  MOCKS, optionTexts, type KeyItem, type PaperQuestion,
} from './mockRoutes';
import { programmeMockIdFor } from './examProgrammeGate';
import { mapKey } from './questionBankLibrary';
import { decideSlotDoc, isAutomationOwned, slotStampMatches } from '../lib/mockAutomationSlotStamp';

const QB_QUESTIONS = 'qbQuestions';
const QB_SCAN_CAP = 2000; // same windowed-read ceiling the bank uses
const MOCK_AUTOMATION = 'mockAutomation';

interface PoolRow extends PoolItem { klass?: unknown; options?: unknown; text?: unknown; correct?: unknown; explanation?: unknown; imageLink?: unknown; use?: unknown; subject?: unknown; }

// The hard practice questions one subject offers the mock draw. Essays stay
// out (the objective draw never touches them) and assessment-only rows stay
// out, exactly the way the essay draw reads the bank.
// The registry names subjects in caps ('USE OF ENGLISH', 'BIOLOGY') while the
// bank's practice rows store the Title Case display name ('Use of English',
// 'Biology'), and Firestore equality is case-sensitive. The first real
// generator run (Thu 17 Dec 2026, 00:11 WAT) therefore found 0 available for
// USE OF ENGLISH and refused to build any day. The pool now matches on the
// canonical subjectKey (mapKey of the registry name), which every row
// carries, and only falls back to the display-name match when no keyed row
// exists, so a legacy row without a subject key still answers.
async function hardPoolRows(field: 'subjectKey' | 'subject', value: string, examKeys: string[], difficulty: 'hard' | 'easy' = 'hard'): Promise<PoolRow[]> {
  const snap = await adminDb.collection(QB_QUESTIONS)
    .where('kind', '==', 'practice')
    .where('status', '==', 'published')
    .where(field, '==', value)
    .where('examType', 'in', examKeys.slice(0, 10))
    .where('difficulty', '==', difficulty)
    .get();
  return snap.docs
    // Batch 341: the type filter left the query. Firestore equality never
    // matches a field a row does not carry, and the rebuild-wave rows store
    // their MCQ shape without a type field, so the old query saw zero for
    // MATHEMATICS, PHYSICS, CHEMISTRY, BIOLOGY and AGRICULTURAL SCIENCE and
    // every JAMB day kept refusing. A missing type now reads as MCQ, the
    // same rule the WAEC/NECO pool read applies, and only rows marked essay
    // drop out.
    .filter((d) => {
      const v = d.data() as Record<string, unknown>;
      return String(v.type || 'mcq') !== 'essay'
        && String(v.use || 'both') !== 'assessment';
    })
    .map((d) => ({ id: d.id, ...((d.data() || {}) as Record<string, unknown>) } as PoolRow));
}

async function pickPracticeHardPool(subject: string, examKeys: string[], difficulty: 'hard' | 'easy' = 'hard'): Promise<PoolRow[]> {
  const keyed = await hardPoolRows('subjectKey', mapKey(subject), examKeys, difficulty);
  const eligible = keyed.length > 0 ? keyed : await hardPoolRows('subject', subject, examKeys, difficulty);
  if (eligible.length > QB_SCAN_CAP) {
    throw httpError(413, `Too many practice questions for "${subject}" to pick from; trim the bank.`);
  }
  return eligible;
}

export function rowsToPaper(rows: PoolRow[], subject: string): { paper: PaperQuestion[]; key: KeyItem[] } {
  const paper: PaperQuestion[] = [];
  const key: KeyItem[] = [];
  for (const d of rows) {
    paper.push({
      id: d.id,
      subject: String(d.subject || subject),
      topic: String(d.topic || ''),
      year: typeof d.year === 'number' ? d.year : null,
      text: String(d.text || ''),
      options: optionTexts(d.options),
      imageLink: String(d.imageLink || ''),
    });
    key.push({
      id: d.id,
      correct: String(d.correct || ''),
      explanation: String(d.explanation || ''),
      subject: String(d.subject || subject),
      topic: String(d.topic || ''),
    });
  }
  return { paper, key };
}

// A subject's daily draw: the bank's hard questions only, a window that
// slides day by day so neighbouring days overlap as little as the pool
// allows. A day the bank is still short of is skipped here and retried the
// next hour.
export async function pickPracticeHardMcq(subject: string, count: number, examKeys: string[], dayKey: string): Promise<{ paper: PaperQuestion[]; key: KeyItem[] }> {
  if (count < 1) return { paper: [], key: [] };
  const pool = await pickPracticeHardPool(subject, examKeys);
  if (pool.length < count) {
    throw httpError(409, `Not enough hard practice questions for "${subject}": ${pool.length} available, ${count} needed. The day builds once the bank has more.`);
  }
  return rowsToPaper(rotateSlice(pool, count, dayKey), subject);
}

// Use of English's daily draw: one pool, split into the paper's own
// sections, each section taking its window in the paper's order.
export async function pickUseOfEnglish(subject: string, count: number, examKeys: string[], dayKey: string): Promise<{ paper: PaperQuestion[]; key: KeyItem[] }> {
  const pool = await pickPracticeHardPool(subject, examKeys);
  // Batch 984: the cloze section takes ONE whole passage, every one of its
  // ten questions easy and hard alike, in the passage's own gap order. The
  // hard-only pool carries just five of a passage's ten, which split the
  // section across two passages; the easy rows complete the passage.
  const easyPool = await pickPracticeHardPool(subject, examKeys, 'easy');
  const seenIds = new Set<string>();
  const clozeFull: PoolRow[] = [];
  for (const row of [...pool, ...easyPool]) {
    if (englishBucketOf(row.topic, row.klass) !== 'cloze') continue;
    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);
    clozeFull.push(row);
  }
  const { items } = assembleEnglishPaper(pool, count, dayKey, { clozeFull });
  if (items.length < count) {
    throw httpError(409, `Not enough hard practice questions for "${subject}": ${items.length} available, ${count} needed. The day builds once the bank has more.`);
  }
  return rowsToPaper(items, subject);
}

export interface AutomationDailyResult {
  enabled: boolean;
  created: Array<{ date: string; id: string; questionCount: number }>;
  skipped: string[];
  replaced: string[];
  // Batch 971: dates the weekly rest cleanup cancelled (Sundays and days
  // beyond the running week), so the console can report them.
  restCancelled: string[];
  skipReasons: Array<{ date: string; reason: string }>;
  errors: Array<{ date: string; error: string }>;
  note: string;
}

// The daily generator pass. Idempotent: a date that already carries its mock
// is skipped, a cancelled or void one stays cancelled (the admin's call), a
// half-built automated draft is finished, and a manual draft or scheduled
// mock the admin made by hand is left alone. One date failing never stops
// the rest of the week.
// Batch 949: the last invisible stand-downs are gone. A draft or archived
// record the automation did not write is replaced too (the console cannot
// render drafts, so nobody could manage it), every skip names its reason,
// and clearCancelled lets a run also rebuild cancelled or void leftovers
// when the admin asks for it.
// Batch 948: stale automation leftovers no longer hold a day hostage. The
// pre-935 generator left drafts titled "Automated ..." on the coming days
// without the current automation marks, so every later sweep stood down
// ("the coming days already have their mocks"), the console create route
// refused the day, and the calendar showed it free while students saw no
// mock. A doc the automation itself made (createdBy 'automation', or the
// retired "Automated " title) that still sits in draft or archived state is
// replaced with a fresh current draft and frozen like any other day.
// Manual drafts, cancelled and void days, scheduled and released days stay
// untouched: a half-built automation draft still finishes in place, so this
// only ever catches docs the current sweep cannot finish.

export async function runAutomationDailySweep(opts: { budgetMs?: number; clearCancelled?: boolean } = {}): Promise<AutomationDailyResult> {
  const started = Date.now();
  const result: AutomationDailyResult = { enabled: false, created: [], skipped: [], replaced: [], restCancelled: [], skipReasons: [], errors: [], note: '' };
  let settings = DEFAULT_AUTOMATION_SETTINGS;
  try {
    const snap = await adminDb.collection(MOCK_AUTOMATION).doc('global').get();
    if (snap.exists) settings = normalizeAutomationSettings(snap.data());
  } catch (error: any) {
    result.note = 'The automation settings could not be read, so nothing was generated.';
    return result;
  }
  if (!settings.jamb.enabled) {
    result.note = 'JAMB automation is off.';
    return result;
  }
  result.enabled = true;
  const exams = await loadExamRegistry();
  const entry = exams.find((e) => e.key === 'jamb');
  if (!entry) {
    result.errors.push({ date: '', error: 'The JAMB exam programme is not registered.' });
    return result;
  }
  const mapped = (Array.isArray(entry.subjects) ? (entry.subjects as unknown[]) : [])
    .map((s: unknown) => {
      if (typeof s === 'string') return { name: s, departments: [] as string[] };
      const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
      const name = String(o.name || '');
      const departments = Array.isArray(o.departments) ? (o.departments as unknown[]).map(String) : (o.department ? [String(o.department)] : []);
      return { name, departments };
    })
    .filter((s) => s.name.trim().length > 0);
  const { subjects } = buildJambDailySubjects(mapped, settings.jamb.perSubject, settings.jamb.english);
  const examKeys = examCandidateKeysOf('jamb');
  const today = lagosToday();
  // Batch 971: JAMB rides a weekly cycle. The week containing today is the
  // whole writable window: Monday through Saturday, Sunday resting. The
  // sweep fills only the running week, so the next week's mocks are fixed
  // only when its Monday begins.
  const week = jambWeekForDate(today);
  // Batch 971: days the running week no longer covers must not keep a JAMB
  // mock the automation fixed earlier. The automation's own draft or
  // scheduled mock beyond this week's Sunday is cancelled here, so the
  // calendar reads free; a mock the admin made by hand stays theirs to
  // keep or cancel.
  // Batch 972: Sunday is a rest day for every programme, so a scheduled
  // mock fixed on any Sunday is cancelled too, whoever fixed it; the
  // automation's own Sunday drafts join them, and a draft the admin made
  // by hand stays theirs to schedule or drop.
  try {
    const strayEnd = addDaysYmd(today, 30);
    const stray = await adminDb.collection(MOCKS)
      .where('date', '>', today)
      .where('date', '<=', strayEnd)
      .get();
    for (const doc of stray.docs) {
      const md = doc.data() as Record<string, unknown>;
      const strayDate = String(md.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(strayDate)) continue;
      const strayStatus = String(md.status || '');
      if (weekdayOfYmd(strayDate) === 'Sunday') {
        const isAuto = md.automated === true || String(md.questionSource || '') === 'automation';
        if (strayStatus !== 'scheduled' && !(isAuto && strayStatus === 'draft')) continue;
      } else {
        // Batch 971: beyond the running week's Sunday only the automation's
        // own JAMB strays are cleaned; a mock the admin made by hand stays
        // theirs to keep or cancel.
        if (String(md.examType || '') !== 'jamb') continue;
        if (!(strayDate > week.weekEnd)) continue;
        if (!(md.automated === true || String(md.questionSource || '') === 'automation')) continue;
        if (!['draft', 'scheduled'].includes(String(md.status || ''))) continue;
      }
      await adminDb.collection(MOCKS).doc(String(doc.id)).set(
        { status: 'cancelled', updatedAt: new Date().toISOString(), updatedBy: 'automation' },
        { merge: true },
      );
      if (!result.restCancelled.includes(strayDate)) result.restCancelled.push(strayDate);
    }
  } catch (error: any) {
    result.errors.push({ date: '', error: `The weekly rest cleanup could not run: ${String(error?.message || error).slice(0, 200)}` });
  }
  const weekStart = today > week.weekStart ? today : week.weekStart;
  for (let date = weekStart; date <= week.weekLast; date = addDaysYmd(date, 1)) {
    const id = programmeMockIdFor(date, 'jamb');
    let replacedReason = '';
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
        const verdict = decideSlotDoc(existing, date, 'jamb', { rebuildStaleMatched: true, clearCancelled: opts.clearCancelled === true });
        if (verdict.action === 'skip') {
          result.skipped.push(date);
          if (verdict.reason) result.skipReasons.push({ date, reason: verdict.reason });
          continue;
        }
        if (verdict.action === 'rebuild-replaced') replacedReason = verdict.reason;
        if (verdict.action === 'manual-blocked') {
          result.errors.push({ date, error: `A manual mock record sits under this day with a date stamp that does not match (status ${verdict.status}), so the calendar cannot show it. Re-schedule or delete it from the Mocks console to free the day.` });
          continue;
        }
        if (verdict.action === 'finish') draft = existing;
        // A stale automation leftover or a mismatched automation record falls
        // through and is rebuilt fresh below.
      }
      if (!draft) {
        const nowIso = new Date().toISOString();
        draft = {
          id,
          examType: 'jamb',
          examQuestionType: String(entry.questionType || 'mcq'),
          title: 'JAMB mock',
          date,
          dates: [date],
          status: 'draft',
          questionSource: 'automation',
          subjects: subjects.map((s: JambDailySubject) => ({ ...s, date })),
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
            // Batch 949: the guard re-asks the same slot decision, so a
            // replaceable leftover (an automation or pre-935 draft, and a
            // cancelled one only when this run was allowed to clear those)
            // still places its fresh draft and everything else stands down.
            const guard = decideSlotDoc(d, date, 'jamb', { rebuildStaleMatched: true, clearCancelled: opts.clearCancelled === true });
            if (guard.action !== 'rebuild' && guard.action !== 'rebuild-replaced') return null;
          }
          tx.set(ref, draft);
          return draft;
        });
        if (!placed) {
          result.skipped.push(date);
          continue;
        }
      }
      const out = await freezeScheduledMock(draft, { uid: 'automation' });
      result.created.push({ date, id: out.id, questionCount: out.questionCount });
      if (replacedReason) {
        result.replaced.push(date);
        result.skipReasons.push({ date, reason: replacedReason });
      }
      void audit({ area: 'mocks', action: 'automation-generate', mockId: out.id, by: 'automation', examType: 'jamb', date });
    } catch (error: any) {
      result.errors.push({ date, error: String(error?.message || error).slice(0, 300) });
    }
  }
  return result;
}
