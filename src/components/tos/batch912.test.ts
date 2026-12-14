// Batch 912: the multi-day attempt engine's result accumulation. A multi-day
// mock already freezes one child mock per day (every child shares the
// draft's id as its groupId), so each day is its own attempt, paper, key,
// tally and release. What this batch adds is what the spec calls for: each
// day's subjects add to the previous results until the cycle completes, the
// leaderboard ranks ACCUMULATED totals, the result view carries the running
// total with a "Day X of Y" badge, and nothing ever mixes two exam
// programmes together.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const smr = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const rel = readFileSync(join(root, 'src/server/mockRelease.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');

// 1. the accumulation helpers exist and are exported
ok(smr.includes('export function mockDatesOf'), 'mockDatesOf helper exported');
ok(smr.includes('export function accumulateStudentAttempts'), 'accumulateStudentAttempts exported');
ok(smr.includes('export function accumulateCycleRows'), 'accumulateCycleRows exported');
ok(smr.includes('export function buildCycleStandings'), 'buildCycleStandings exported');
ok(smr.includes('export function rankFromCounts'), 'rankFromCounts exported');
ok(smr.includes('weightedScaled / weightedN'), 'the scaled score is the question-weighted average of the days');
ok(smr.includes("normSubject(r?.subject)"), 'per-subject rows merge case-insensitively');
ok(smr.includes("const rank = i > 0 && sorted[i - 1].score === e.score ? entries[i - 1].rank : i + 1;"), 'tied totals share the first of their group\'s rank');
ok(smr.includes('scoreCounts[k] = (scoreCounts[k] || 0) + 1;'), 'the histogram keeps every row, not just the top 100');

// 2. every attempt records its cycle linkage
ok(smr.includes('groupId: multiDay ? String(mock.id || mockId) : null,'), 'start stamps the cycle groupId on the attempt');
ok(smr.includes('cycleDay: multiDay ? mockDatesOf(mock).indexOf(today) + 1 : null,'), 'start stamps which day the attempt sat');
ok(smr.includes('cycleDayCount: multiDay ? mockDatesOf(mock).length : null,'), 'start stamps how long the cycle runs');
ok(smr.includes('const multiDay = mockDatesOf(mock).length > 1;'), 'start computes the multi-day flag');

// 3. the result view accumulates across the cycle
ok(smr.includes("const cycleGroupId = attempt.groupId ? String(attempt.groupId) : '';"), 'the result route finds the cycle by groupId');
ok(smr.includes(".where('groupId', '==', cycleGroupId)"), 'the result route reads only this student\'s cycle attempts');
ok(smr.includes('acc = accumulateStudentAttempts(mine);'), 'the score block sums the submitted days');
ok(smr.includes('complete: dayCount > 0 && mine.length >= dayCount,'), 'the cycle is marked complete once every day is submitted');
ok(smr.includes('correct: acc.correct,'), 'the result score is the accumulated correct');
ok(smr.includes('perSubject: acc ? acc.perSubject : (attempt.perSubject || []),'), 'per-subject rows accumulate across the days');
ok(smr.includes('cycle: cycleInfo,'), 'the result response carries the cycle info');

// 4. the day strip shows the running total through that day
ok(smr.includes('cycleTotal,'), 'dayStatus carries the running total');
ok(smr.includes("String(x.mockId || '').slice(5) <= date"), 'the running total only counts days up to the day viewed');

// 5. today carries the "Day X of Y" badge
ok(smr.includes('const cycleBadge = todayMock'), 'status computes the cycle badge');
ok(smr.includes('cycle: cycleBadge,'), 'status returns the cycle badge');

// 6. the leaderboard ranks accumulated totals
ok(smr.includes('async function releaseCycleLive'), 'the live cycle rebuild exists');
ok(smr.includes(".where('groupId', '==', groupId)"), 'the cycle rebuild reads the whole cycle');
ok(smr.includes('cycle: true,'), 'cycle boards are flagged as cycles');
ok(smr.includes('if (receipt.groupId) {'), 'an unfixed cycle day rebuilds the board instead of appending');
ok(smr.includes('myScore = accumulateStudentAttempts('), 'the leaderboard\'s "me" row is the accumulated score');
ok(smr.includes('const higher = rankFromCounts(counts, myScore) - 1;'), 'the leaderboard ranks against the accumulated histogram');

// 7. the release sweep builds the accumulated board per day
ok(rel.includes("accumulateCycleRows, buildCycleStandings, rankFromCounts"), 'the sweep imports the accumulation helpers');
ok(rel.includes('const isCycle = Boolean(groupId && Array.isArray(mock.dates) && mock.dates.length > 1);') && rel.includes('if (isCycle) {'), 'the sweep branches on a multi-day cycle (batch 319: the flag now carries the essay-sweep gate too)');
ok(rel.includes("action: 'release.cycle'"), 'the sweep audits the cycle release');
ok(rel.includes('cycleBatch.update(adminDb.collection(MOCKS).doc(mockId)'), 'each day still flips its own status to released');
ok(rel.includes('rankFromCounts(scoreCounts, Number(a.scoreCorrect || 0))'), 'every attempt carries the accumulated standing');

// 8. the app shows the running total
ok(tab.includes('Day {status.mock.cycle.dayIndex} of {status.mock.cycle.dayCount}'), 'the Today card shows "Day X of Y"');
ok(tab.includes('Running total after ${data.cycle.daysDone} of ${data.cycle.dayCount} days. The next day adds to this.'), 'the result view names the running total');
ok(tab.includes('Final result across ${data.cycle.daysDone} day'), 'the result view says when the cycle is complete');
ok(tab.includes('Cycle total so far:'), 'the date strip shows the cycle total so far');

// 9. chain tail
ok(!existsSync(join(root, 'src/components/tos/batch924.test.ts')), 'no batch 924 yet');
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905', 'batch906', 'batch907', 'batch908', 'batch909', 'batch910', 'batch911']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 924 yet'"), `${n}: ahead-guard moved to 913`);
}

if (failures.length) {
  console.error(`batch912: ${passed} passed, ${failures.length} failed\nFAIL:\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`batch912: ${passed} passed, 0 failed`);
