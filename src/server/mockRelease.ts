/**
 * Mock release (piece M5a).
 *
 * The sweep: a mock moves scheduled | live | closed -> released once its
 * programme's own results time has passed (Batch 401; the default stays
 * 06:00 a.m. Lagos the morning after), provided no attempt is still inside
 * its deadline window. The sweep runs hourly so same-day results times
 * land during the day.
 *
 * Release never re-reads attempts one by one for scoring: the tally was
 * built with atomic increments as students submitted, so release reads only
 * the tiny tally shards, sums them, and writes the leaderboard. Exactly two
 * writes per released mock (the board and the status flip), in one atomic
 * batch, so a re-run can never produce half a release. Already-released
 * mocks are skipped, so the whole thing is safe to re-run.
 *
 * Attempt contract (the student-side piece writes these at start/submit):
 *   { id: `${mockId}__${uid}`, mockId, uid, centreId, examType, startedAt,
 *     deadline (ISO), status: 'open' | 'submitted', savedAnswers,
 *     score: { answered, correct }, scoreCorrect: number, sortMs: number,
 *     username: string, keyVersion: number }
 */
import { adminDb } from './firebaseAdmin';
import { httpError } from './tenantService';
import { MOCKS, MOCK_ATTEMPTS, MOCK_TALLY, MOCK_LEADERBOARDS, MOCK_KEYS, KeyItem, audit, lagosToday, bumpMockTally, readSettings, scheduleFromStored, scheduleOf, formatLagosClock, mockReleaseDueMs, MockSchedule } from './mockRoutes';
import { markWithKey, accumulateCycleRows, buildCycleStandings, rankFromCounts, normSubject, essayAttemptFields, markPendingMockEssays } from './studentMockRoutes';
import { postAutoTos } from './chatAutoPosts';
import { pushNotification } from './notificationRoutes';

// Batch 401: each programme releases results at its own time. A mock's
// frozen schedule answers first; the current settings back mocks frozen
// before per-programme schedules existed.
async function scheduleForMock(mock: any): Promise<MockSchedule> {
  if (mock && mock.schedule && typeof mock.schedule === 'object') {
    return scheduleFromStored(mock.schedule, 6, 0);
  }
  const { settings } = await readSettings();
  return scheduleOf(settings, String(mock?.examType || 'jamb'));
}

const TOP_ENTRIES = 100;
const OPEN_ATTEMPT_CAP = 25;

async function releaseOne(mockId: string, mock: any, source: string, by?: string): Promise<'released' | 'deferred'> {
  // 1. No attempt may still be inside its deadline window. Deadlines always
  //    end before midnight Lagos, so at release time this is normally empty;
  //    the check is the M1 safety rail, not the common path.
  const openSnap = await adminDb.collection(MOCK_ATTEMPTS)
    .where('mockId', '==', mockId)
    .where('status', '==', 'open')
    .limit(OPEN_ATTEMPT_CAP)
    .get();
  const now = Date.now();
  // 1a. Auto-submit (piece S2): an open attempt whose deadline has passed is
  //     submitted from its last saved answers, marked with the server-only
  //     key and counted in the tally, exactly as if the student had pressed
  //     submit before midnight. Forgetting to press submit never costs a
  //     student their result. These bumps land BEFORE the tally sum below.
  const stale = openSnap.docs.filter((d) => {
    // Batch 982: a retake is practice; it never auto-submits into the record.
    if ((d.data() as any).retake === true) return false;
    const deadline = Date.parse(String((d.data() as any).deadline || ''));
    return Number.isFinite(deadline) && deadline <= now;
  });
  if (stale.length > 0) {
    const keySnap = await adminDb.collection(MOCK_KEYS).doc(mockId).get();
    const keyItems = ((keySnap.data() as any)?.items || []) as KeyItem[];
    for (const d of stale) {
      const a = d.data() as any;
      const deadline = Date.parse(String(a.deadline || ''));
      const started = Date.parse(String(a.startedAt || '')) || deadline;
      // Batch 911 applies here too: only the subjects this attempt picked
      // are marked, so a subject the student never took never counts.
      const picked = Array.isArray(a.selectedSubjects) && a.selectedSubjects.length > 0
        ? (a.selectedSubjects as unknown[]).map((s: unknown) => normSubject(s))
        : null;
      const scopedKey = picked ? keyItems.filter((k: KeyItem) => picked.includes(normSubject(k.subject))) : keyItems;
      const mark = markWithKey(a.savedAnswers || {}, scopedKey, Number(a.scoreScale || 100));
      // Batch 319: the essay part rides the auto-submit the same way it
      // rides a hand submit - MCQ marks over the full marks total until the
      // AI marker returns, then its marks fold in.
      const essay = essayAttemptFields(scopedKey, a.savedAnswers || {});
      const mcqCount = scopedKey.length - essay.essayRows.length;
      const hasEssays = essay.essayRows.length > 0;
      const scale = Number(a.scoreScale || 100);
      const marksTotal = mcqCount + essay.essayTotal;
      const submittedAt = new Date().toISOString();
      const essayUpdate: Record<string, any> = {};
      if (hasEssays) {
        essayUpdate.mcqCount = mcqCount;
        essayUpdate.mcqScore = mark.correct;
        essayUpdate.weightMarks = marksTotal;
        essayUpdate.essayTotal = essay.essayTotal;
        essayUpdate.essayAnswered = essay.essayAnswered;
        essayUpdate.essayPending = essay.anyText;
        if (essay.anyText) {
          essayUpdate.essayMarking = 'pending';
          essayUpdate.essayMarked = false;
          essayUpdate.essayScore = 0;
          essayUpdate.essayGrades = [];
        } else {
          essayUpdate.essayMarking = 'done';
          essayUpdate.essayMarked = true;
          essayUpdate.essayMarkedAt = submittedAt;
          essayUpdate.essayScore = 0;
          essayUpdate.essayGrades = essay.zeroGrades;
        }
      }
      await d.ref.update({
        status: 'submitted',
        submittedAt,
        markedAt: submittedAt,
        autoSubmitted: true,
        score: { answered: mark.answered, correct: mark.correct },
        scoreCorrect: mark.correct,
        scoreScaled: hasEssays ? Math.round((mark.correct / Math.max(1, marksTotal)) * scale) : mark.scoreScaled,
        perSubject: mark.perSubject,
        perTopic: mark.perTopic,
        sortMs: Math.max(0, deadline - started),
        ...essayUpdate,
      });
      await bumpMockTally(mockId, mark.correct, Number(a.tallyShards || 1));
    }
    void audit({ area: 'mocks', action: 'release.autosubmit', mockId, source, count: stale.length, by: by || null });
  }
  // 1b. An attempt still inside its deadline window defers release.
  const stillLive = openSnap.docs.some((d) => {
    const deadline = Date.parse(String((d.data() as any).deadline || ''));
    return Number.isFinite(deadline) && deadline > now;
  });
  if (stillLive) return 'deferred';

  // Batch 319: essays mark with the AI marker after submit. Before any board
  // is written, every attempt still waiting on its essay marks gets its
  // marking retried (a bounded batch per pass); anything left outstanding
  // defers this release to the next hourly pass, so a released board always
  // carries final scores.
  const groupId = mock && mock.groupId ? String(mock.groupId) : '';
  const isCycle = Boolean(groupId && Array.isArray(mock.dates) && mock.dates.length > 1);
  const essaySweep = isCycle ? await markPendingMockEssays({ groupId, cap: 6 }) : await markPendingMockEssays({ mockId, cap: 6 });
  if (essaySweep.remaining > 0) return 'deferred';

  // Batch 912: a multi-day mock (every day's frozen child shares the draft's
  // id as groupId) releases per day, and every day's release rebuilds the
  // cycle's ACCUMULATED leaderboard: each student's total across the days
  // they have sat, so the running result updates with every new day and
  // stops updating once the cycle completes. Single-day mocks keep the old
  // tally-driven path below, untouched.
  if (isCycle) {
    const sibSnap = await adminDb.collection(MOCK_ATTEMPTS)
      .where('groupId', '==', groupId)
      .get();
    const rows = accumulateCycleRows(sibSnap.docs.map((d) => d.data()));
    const { entries, scoreCounts, totalAttempts } = buildCycleStandings(rows, TOP_ENTRIES);
    const releasedAt = new Date().toISOString();
    const cycleBatch = adminDb.batch();
    cycleBatch.set(adminDb.collection(MOCK_LEADERBOARDS).doc(mockId), {
      id: mockId,
      mockId,
      groupId,
      examType: mock.examType || null,
      mockDate: mock.date,
      mockTitle: String(mock.title || '').replace(/^\s*automated\s+/i, ''),
      releasedAt,
      totalAttempts,
      entries,
      scoreCounts,
      lastEntryScore: entries.length ? entries[entries.length - 1].score : null,
      cycle: true,
    });
    cycleBatch.update(adminDb.collection(MOCKS).doc(mockId), {
      status: 'released' as const,
      releasedAt,
      releasedTotalAttempts: totalAttempts,
      releasedEntries: entries.length,
    });
    await cycleBatch.commit();
    // Rank every submitted attempt in the cycle with the student's
    // accumulated standing (ties share a rank, matching the board), batched
    // in chunks of 400 like the single-day rank write below.
    try {
      let rankBatch = adminDb.batch();
      let rankN = 0;
      for (const d of sibSnap.docs) {
        const a = d.data() as any;
        if (String(a.status || '') !== 'submitted') continue;
        rankBatch.update(d.ref, { rankCorrect: rankFromCounts(scoreCounts, Number(a.scoreCorrect || 0)) });
        rankN += 1;
        if (rankN % 400 === 0) { await rankBatch.commit(); rankBatch = adminDb.batch(); }
      }
      if (rankN % 400 !== 0) await rankBatch.commit();
    } catch (e: any) {
      console.error(`[mockRelease] cycle rank write failed for ${mockId}:`, e?.message || e);
    }
    try {
      const boardCentreId = String(mock.centreId || '').trim();
      if (boardCentreId) {
        await pushNotification({
          centreId: boardCentreId,
          type: 'leaderboard',
          title: 'Leaderboard updated',
          body: totalAttempts > 0
            ? `Your mock results now stand at ${totalAttempts} student${totalAttempts === 1 ? '' : 's'} on the board. See where you rank.`
            : 'The mock leaderboard is out. See where you rank.',
        });
      }
    } catch (e: any) {
      console.error(`[mockRelease] notification failed for ${mockId}:`, e?.message || e);
    }
    void audit({ area: 'mocks', action: 'release.cycle', mockId, source, by: by || null, totalAttempts, entries: entries.length });
    void postAutoTos('resultsOut');
    return 'released';
  }

  // 2. Sum the tally shards: one equality query over tiny docs.
  const tallySnap = await adminDb.collection(MOCK_TALLY).where('mockId', '==', mockId).get();
  const scoreCounts: Record<string, number> = {};
  for (const doc of tallySnap.docs) {
    const d = doc.data() as any;
    const score = Number(d.score);
    if (!Number.isFinite(score)) continue;
    const k = String(score);
    scoreCounts[k] = (scoreCounts[k] || 0) + (Number(d.count) || 0);
  }
  const totalAttempts = Object.values(scoreCounts).reduce((a, b) => a + b, 0);

  // 3. Top 100 by score, tied scores ordered by faster finish (sortMs).
  //    Needs the mockAttempts composite index (mockId ASC, scoreCorrect DESC)
  //    from firestore.indexes.json. Open (never-submitted) attempts are
  //    filtered out here rather than in the query, so no extra index.
  const topSnap = await adminDb.collection(MOCK_ATTEMPTS)
    .where('mockId', '==', mockId)
    .orderBy('scoreCorrect', 'desc')
    .limit(TOP_ENTRIES)
    .get();
  const rows = topSnap.docs
    .map((d) => d.data() as any)
    .filter((d) => String(d.status || '') === 'submitted' && d.retake !== true)
    .map((d) => ({
      username: String(d.username || ''),
      score: Number(d.scoreCorrect) || 0,
      sortMs: Number(d.sortMs) || 0,
    }));
  rows.sort((a, b) => (b.score - a.score) || (a.sortMs - b.sortMs));
  const entries: Array<{ rank: number; username: string; score: number; sortMs: number }> = [];
  rows.forEach((e, i) => {
    // Ties share the rank of the first of their group (M1 settled answer).
    const rank = i > 0 && rows[i - 1].score === e.score ? entries[i - 1].rank : i + 1;
    entries.push({ rank, username: e.username, score: e.score, sortMs: e.sortMs });
  });

  // 4. One batch: the board + the status flip.
  const releasedAt = new Date().toISOString();
  const batch = adminDb.batch();
  batch.set(adminDb.collection(MOCK_LEADERBOARDS).doc(mockId), {
    id: mockId,
    mockId,
    examType: mock.examType || null,
    mockDate: mock.date,
    mockTitle: String(mock.title || '').replace(/^\s*automated\s+/i, ''),
    releasedAt,
    totalAttempts,
    entries,
    // Per-score counts power each student's own-rank math at read time:
    // rank = 1 + everyone who scored higher, ties share a rank.
    scoreCounts,
    lastEntryScore: entries.length ? entries[entries.length - 1].score : null,
  });
  batch.update(adminDb.collection(MOCKS).doc(mockId), {
    status: 'released',
    releasedAt,
    releasedTotalAttempts: totalAttempts,
    releasedEntries: entries.length,
  });
  await batch.commit();

  // Students get a notification that the daily board is out.
  try {
    const boardCentreId = String(mock.centreId || '').trim();
    if (boardCentreId) {
      await pushNotification({
        centreId: boardCentreId,
        type: 'leaderboard',
        title: 'Daily leaderboard released',
        body: totalAttempts > 0
          ? `Today's leaderboard is out with ${totalAttempts} attempt${totalAttempts === 1 ? '' : 's'}. See where you rank.`
          : "Today's leaderboard is out. See where you rank.",
      });
    }
  } catch (e: any) {
    console.error(`[mockRelease] notification failed for ${mockId}:`, e?.message || e);
  }

  // 5. Rank every submitted attempt once, while the histogram is fresh, so
  //    the student's Past list never has to read boards at view time. Ties
  //    share a rank, matching the board.
  try {
    const allSnap = await adminDb.collection(MOCK_ATTEMPTS)
      .where('mockId', '==', mockId)
      .where('status', '==', 'submitted')
      .get();
    let rankBatch = adminDb.batch();
    let rankN = 0;
    for (const d of allSnap.docs) {
      if ((d.data() as any).retake === true) continue; // Batch 982: no rank on a retake.
      const s = Number((d.data() as any).scoreCorrect || 0);
      let higher = 0;
      for (const k of Object.keys(scoreCounts)) {
        const v = Number(k);
        if (v > s) higher += Number(scoreCounts[k] || 0);
      }
      rankBatch.update(d.ref, { rankCorrect: higher + 1 });
      rankN += 1;
      if (rankN % 400 === 0) { await rankBatch.commit(); rankBatch = adminDb.batch(); }
    }
    if (rankN % 400 !== 0) await rankBatch.commit();
  } catch (e: any) {
    console.error(`[mockRelease] rank write failed for ${mockId}:`, e?.message || e);
  }

  void audit({ area: 'mocks', action: 'release', mockId, source, by: by || null, totalAttempts, entries: entries.length });

  // CH1 Step 6: announce the release in the TOS channel. Fire-and-forget:
  // a chat failure never blocks or delays the release itself.
  void postAutoTos('resultsOut');
  return 'released';
}

/** Manual release for one mock (the console's fallback button). */
export async function releaseMock(mockId: string, opts: { source: string; by?: string }): Promise<{ outcome: string; mockId: string }> {
  const id = String(mockId || '').trim();
  if (!/^mock-\d{4}-\d{2}-\d{2}$/.test(id)) throw httpError(400, 'That mock id looks wrong.');
  const snap = await adminDb.collection(MOCKS).doc(id).get();
  if (!snap.exists) throw httpError(404, 'Mock not found.');
  const mock = snap.data() as any;
  if (String(mock.status) === 'released') return { outcome: 'already', mockId: id };
  const today = lagosToday();
  if (String(mock.date) > today) {
    throw httpError(400, 'Results release after the mock has run, not before it.');
  }
  const sched = await scheduleForMock(mock);
  const dueAt = mockReleaseDueMs(String(mock.date), sched);
  if (Date.now() < dueAt) {
    const when = sched.resultsMode === 'unfixed'
      ? `when the attempt window closes, at ${formatLagosClock(sched.windowEndHourLagos, sched.windowEndMinuteLagos)} today`
      : sched.resultsNextDay
        ? `the morning after, at ${formatLagosClock(sched.resultsHourLagos, sched.resultsMinuteLagos)}`
        : `today at ${formatLagosClock(sched.resultsHourLagos, sched.resultsMinuteLagos)}`;
    throw httpError(400, `Results release ${when}. Nothing to release yet.`);
  }
  if (!['scheduled', 'live', 'closed'].includes(String(mock.status))) {
    throw httpError(400, `A ${mock.status} mock cannot be released.`);
  }
  const outcome = await releaseOne(id, mock, opts.source, opts.by);
  return { outcome, mockId: id };
}

/**
 * The sweep the overnight job runs. Past-dated mocks in any pre-release
 * status, oldest first, within a time budget. If the status+date composite
 * index is not deployed yet, falls back to a plain date query filtered in
 * memory so release never depends on deployment order.
 */
export async function runReleaseSweep(opts: { budgetMs?: number } = {}): Promise<{
  today: string;
  examined: number;
  released: Array<{ mockId: string; title?: string; date?: string }>;
  deferred: string[];
  errors: Array<{ mockId: string; error: string }>;
}> {
  const today = lagosToday();
  const t0 = Date.now();
  const budget = Math.max(1000, Math.min(opts.budgetMs ?? 8000, 55_000));
  let past: Array<{ id: string; mock: any }>;
  try {
    const snap = await adminDb.collection(MOCKS)
      .where('date', '<=', today)
      .where('status', 'in', ['scheduled', 'live', 'closed'])
      .get();
    past = snap.docs.map((d) => ({ id: d.id, mock: d.data() as any }));
  } catch (e: any) {
    const msg = String(e?.message || '');
    if (!/index/i.test(msg)) throw e;
    const snap = await adminDb.collection(MOCKS).where('date', '<=', today).get();
    past = snap.docs
      .map((d) => ({ id: d.id, mock: d.data() as any }))
      .filter((r) => ['scheduled', 'live', 'closed'].includes(String(r.mock.status)));
  }
  past = past
    .filter((r) => ['scheduled', 'live', 'closed'].includes(String(r.mock.status)))
    .sort((a, b) => String(a.mock.date).localeCompare(String(b.mock.date)));
  // Batch 401: a candidate releases only when its programme's own results
  // time has passed. Next-day defaults behave exactly as before; a same-day
  // results time releases during the day, on the hourly sweep.
  const due: Array<{ id: string; mock: any }> = [];
  for (const r of past) {
    try {
      const sched = await scheduleForMock(r.mock);
      const dueAt = mockReleaseDueMs(String(r.mock.date), sched);
      if (Date.now() >= dueAt) due.push(r);
    } catch {
      if (String(r.mock.date) < today) due.push(r);
    }
  }
  const released: Array<{ mockId: string; title?: string; date?: string }> = [];
  const deferred: string[] = [];
  const errors: Array<{ mockId: string; error: string }> = [];
  for (const r of due) {
    if (Date.now() - t0 > budget) { deferred.push(r.id); continue; }
    try {
      const outcome = await releaseOne(r.id, r.mock, 'scheduled-job');
      if (outcome === 'released') released.push({ mockId: r.id, title: r.mock.title, date: r.mock.date });
      else deferred.push(r.id);
    } catch (e: any) {
      errors.push({ mockId: r.id, error: e?.message || 'release failed' });
    }
  }
  return { today, examined: past.length, released, deferred, errors };
}
