// Batch 319: essay marking wires into the mock submit.
//
// Batch 318 drew the essays from the shared practice bank; this batch marks
// them. At submit the attempt records the essay shape; the AI marker runs in
// the background right after submit, folds the marks into the attempt's
// score, bumps the tally, and an Immediate programme's live board rebuilds
// on the final score. The hourly release sweep retries anything still
// unmarked before it releases, so a released board always carries final
// scores. The phone answers essays with a typed box and shows each essay's
// marks, the marker's note and what to add next time.

import { readFileSync, existsSync } from 'fs';
import { essayAttemptFields, foldEssayMarks } from '../../server/mockEssayMath';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const student = readFileSync('src/server/studentMockRoutes.ts', 'utf8');
const release = readFileSync('src/server/mockRelease.ts', 'utf8');
const tab = readFileSync('src/components/student-portal/tabs/StudentMockTab.tsx', 'utf8');
const math = readFileSync('src/server/mockEssayMath.ts', 'utf8');

// 1. The submit path records the essay shape and marks in the background.
ok(math.includes('export function essayAttemptFields') && math.includes('export function foldEssayMarks'), 'the essay math lives in the Firebase-free module');
ok(student.includes('const essay = essayAttemptFields(scopedKey, attempt.savedAnswers || {})'), 'the submit reads the essay shape');
ok(student.includes('essayUpdate.essayPending = essay.anyText;'), 'answered essays queue for marking');
ok(student.includes("essayUpdate.essayMarking = 'done';") && math.includes('Nothing was submitted for this essay.'), 'a fully blank essay part scores zero without the AI');
ok(student.includes('markMockEssayAttempt(mockId, ctx.caller.uid, attemptDocId(mockId, ctx.caller.uid, live.attemptNo)).catch'), 'the marking runs after submit, never blocking it');
ok(student.includes('const interimScaled = hasEssays ? Math.round((mark.correct / Math.max(1, marksTotal)) * scale) : mark.scoreScaled;'), 'the interim score stands on the full marks total');

// 2. The marker claims, marks, folds.
ok(student.includes('async function markMockEssayAttempt(mockId: string, uid: string, attemptDocIdIn?: string)'), 'the marking worker exists');
ok(student.includes("tx.update(attemptRef, { essayMarking: 'running'"), 'a transaction claims the attempt so marking never runs twice');
ok(student.includes('grades = grades.concat(await markEssays(items.slice(i, i + ESSAY_ITEMS_PER_CALL)))'), 'the AI marker marks in bounded chunks');
ok(student.includes('essayGrades: gradeRows,'), 'the grades land on the attempt');
ok(student.includes('await bumpMockTally(mockId, fold.essayScore'), 'the tally gains the essay marks');
ok(student.includes('const sched = scheduleFromStored(mock?.schedule, 6, 0);') && student.includes("sched.resultsMode === 'unfixed'"), 'Immediate programmes rebuild their live board when marks land');
ok(student.includes('async function rebuildDayBoard('), 'the single-day board rebuilds idempotently');
ok(student.includes("await attemptRef.update({ essayMarking: 'failed', essayMarkAttempts: FieldValue.increment(1)"), 'a failed marking goes back to the retry queue');

// 3. The release sweep marks before it releases.
ok(release.includes('const essaySweep = isCycle ? await markPendingMockEssays({ groupId, cap: 6 }) : await markPendingMockEssays({ mockId, cap: 6 });'), 'the sweep retries unmarked essays');
ok(release.includes("if (essaySweep.remaining > 0) return 'deferred';"), 'a release waits for the marks');
ok(release.includes('const essay = essayAttemptFields(scopedKey, a.savedAnswers || {});'), 'auto-submitted attempts carry the essay shape too');
ok(release.includes('const scopedKey = picked ? keyItems.filter((k: KeyItem) => picked.includes(normSubject(k.subject))) : keyItems;'), 'auto-submit marks only the picked subjects');

// 4. Pure math: the essay shape and the fold.
const key = (id: string, subject: string, marks: number): any => ({ id, subject, topic: 'T', type: 'essay', marks, markingGuide: 'guide' });
const saved = (id: string, text: string): any => ({ [id]: { text, flag: false, ts: 1 } });

const f1 = essayAttemptFields([key('e1', 'Biology', 20), key('e2', 'Chemistry', 20)], { ...saved('e1', 'answer text') });
ok(f1.essayTotal === 20, 'the essay total is the flat 10 per essay (batch 1039)');
ok(f1.essayAnswered === 1 && f1.anyText === true, 'one answered essay queues marking');
ok(f1.zeroGrades.length === 2 && f1.zeroGrades.every((g) => g.marksAwarded === 0), 'the zero rows cover every essay');
const f2 = essayAttemptFields([key('e1', 'Biology', 20)], {});
ok(f2.anyText === false && f2.essayTotal === 10, 'a fully blank part is its own zero');

const grades = [
  { id: 'e1', marksAwarded: 7, essayMarks: 10, feedback: 'good', missedPoints: [] },
  { id: 'e2', marksAwarded: 10, essayMarks: 10, feedback: '', missedPoints: [] },
];
const fold = foldEssayMarks(
  { answered: 10, correct: 12, perSubject: [{ subject: 'Biology', correct: 7, total: 10 }, { subject: 'Chemistry', correct: 5, total: 10 }], perTopic: [] },
  grades,
  [key('e1', 'Biology', 20), key('e2', 'Chemistry', 20)],
  20, 2, 100,
);
ok(fold.essayScore === 17 && fold.combined === 29, 'the essay marks fold into the MCQ score');
ok(fold.weightMarks === 40, 'the weight is MCQ questions plus the flat essay 10s');
ok(fold.scaled === Math.round((29 / 40) * 100), 'the scaled score reads the full paper');
ok((fold.perSubject.find((r) => r.subject === 'Biology') || { correct: 0 }).correct === 14, 'the essay marks join their subject row');
ok(fold.answered === 12, 'essay answers count as answered');
const over = foldEssayMarks({ answered: 0, correct: 0, perSubject: [], perTopic: [] }, [{ id: 'e1', marksAwarded: 99, essayMarks: 10, feedback: '', missedPoints: [] }], [key('e1', 'Biology', 20)], 0, 0, 100);
ok(over.essayScore === 10, 'a marker overrun clamps to the essay total');

// 5. The phone answers with text and shows the marks.
ok(tab.includes('onEssayChange(') && tab.includes('maxLength={8000}'), 'essays answer in a typed box');
ok(tab.includes('Essay part being marked'), 'unmarked essays say so, no timer');
ok(tab.includes('Check again'), 'one tap brings the marks in');
ok(tab.includes("r.marksAwarded != null ? `${r.marksAwarded} / ${r.marks} marks` : 'Being marked'"), 'marked essays show marks out of their total');
ok(tab.includes('r.missedPoints.map'), 'missed points show to learn from');
ok(tab.includes('Essay part being marked'), 'unmarked essays read as being marked');
ok(tab.includes('(a.choice || (a as any).text)'), 'essay answers count as answered on the exam screen');

// 6. The result endpoint and the paper carry what both sides need.
ok(student.includes("type: String(q.type || 'mcq'),") && student.includes("marks: String(q.type || 'mcq') === 'essay'"), 'the paper serves the essay type and marks');
ok(student.includes('essay: essayTotalStored > 0 ?'), 'the result carries the essay block');
ok(student.includes('questionCount: review.length > 0 ? review.length : Number(attempt.weightMarks || attempt.questionCount || 0)'), 'the score denominator is the marks total');
ok(student.includes('isCorrect: g ? Number(g.marksAwarded) >= (Number(q.marks) > 0 ? Number(q.marks) : 20) : null'), 'a marked essay is correct only at full marks');

// 7. The chain moved.
ok(existsSync('src/components/tos/batch319.test.ts'), 'batch319 exists');
ok(readFileSync('src/components/tos/batch292.test.ts', 'utf8').includes("'batch342 is the newest chain file'"), 'the chain guard moved to batch 319');

console.log(`batch319: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((m) => 'FAIL: ' + m).join('\n')); process.exit(1); }
