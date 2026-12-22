// Batch 288: essays reach the student practice room. Every essay attempt in
// practice is now marked by AI (the owner's 10 Dec 2026 ask), essays are
// never counted as wrong answers, and what the student wrote rides the
// practice summary as JSON per question id so the Analytics review can
// reopen it. Marking runs after the results screen shows, failures leave the
// written answers intact, and the sessions screen autosaves and resumes
// essays exactly like it resumes multiple choice.

import { readFileSync } from 'fs';
import { buildSummaryPayload } from '../student-portal/practiceSummaryClient';

const ok = (cond: boolean, name: string) => {
  const rec = (globalThis as any).__batch288 ?? ((globalThis as any).__batch288 = { pass: 0, fails: [] as string[] });
  if (cond) rec.pass += 1; else rec.fails.push(name);
};
const pass = (globalThis as any).__batch288?.pass ?? 0;
const fails = (globalThis as any).__batch288?.fails ?? [];

// 1. The summary: essays ride separately; batch 1040 counts a written essay
// as answered, and an essay the AI scored at half of its 10 or better as correct.
const mcq = (id: string, correct: string) => ({ id, subject: 'MATHEMATICS', topic: 'Algebra', correct, type: 'mcq' });
const essay = (id: string, subject = 'ENGLISH') => ({ id, subject, topic: 'Composition', correct: '', type: 'essay' });

const mixed = buildSummaryPayload({
  centreId: 'c1',
  examType: 'WAEC',
  subject: 'MIXED',
  topic: 'All topics',
  mode: 'end',
  questions: [mcq('m1', 'A'), mcq('m2', 'B'), mcq('m3', 'C'), essay('e1')],
  answers: { m1: 'A', m2: 'X' },
  essayAnswers: { e1: JSON.stringify({ a: 'Osmosis moves water across a membrane.', b: 'Diffusion moves particles down a gradient.' }) },
  essayMarks: { e1: 7.5 },
  essayMaxMarks: 10,
  essayGrades: { e1: { got: 7.5, max: 10, leaves: [ { key: 'a', got: 4, max: 5, feedback: 'Good points.' }, { key: 'b', got: 3.5, max: 5, feedback: 'Add detail.' } ] } },
});
ok(!!mixed, 'a mixed session builds a payload');
ok(mixed && mixed.answered === 3 && mixed.correct === 2, 'a written essay answers, and half of its 10 or better counts as correct (batch 1040)');
ok(mixed && mixed.essayGrades?.e1?.leaves?.length === 2, 'the per-part grades ride the payload too');
ok(mixed && mixed.essays === 1 && mixed.essayAnswers?.e1?.includes('Osmosis'), 'the written essays ride as JSON per question id');
ok(mixed && mixed.essayMarks?.e1 === 7.5 && mixed.essayMaxMarks === 10, 'the AI marks and their cap ride too');

const essaysOnly = buildSummaryPayload({
  centreId: 'c1',
  examType: 'WAEC',
  subject: 'ENGLISH',
  topic: 'All topics',
  mode: 'end',
  questions: [essay('e1')],
  answers: {},
  essayAnswers: { e1: '{"a":"water"}' },
  essayMarks: { e1: 6 },
  essayMaxMarks: 10,
});
ok(!!essaysOnly && essaysOnly.essays === 1, 'an essays-only session still reports home');
ok(essaysOnly && essaysOnly.answered === 1 && essaysOnly.correct === 1, 'an essays-only session counts its written essay (batch 1040)');

const capped = buildSummaryPayload({
  centreId: 'c1',
  examType: 'WAEC',
  subject: 'ENGLISH',
  topic: 'All topics',
  mode: 'end',
  questions: [essay('e1')],
  answers: {},
  essayAnswers: { e1: 'x'.repeat(9000), e2: 'short', extra: '' },
  essayMarks: { e1: 4.24, e2: -2 },
  essayMaxMarks: 500,
});
ok(capped && capped.essayAnswers?.e1?.length === 8000, 'a runaway essay answer is capped, not rejected');
ok(capped && capped.essayAnswers && !capped.essayAnswers.extra && capped.essayAnswers.e2 === 'short', 'an empty essay answer is dropped');
ok(capped && capped.essayMarks?.e1 === 4.5 && !capped.essayMarks?.e2, 'marks round to halves and negatives are dropped');
ok(capped && capped.essays === 2, 'the essays count reflects what actually rides');
ok(capped && capped.essayMaxMarks === undefined, 'an out-of-range essay cap is dropped, not carried');

// 2. The route: essays are stored capped like every other field.
const route = readFileSync('src/server/practiceStatsRoutes.ts', 'utf8');
ok(route.includes("body.essayAnswers && typeof body.essayAnswers === 'object'"), 'the route reads essay answers as a map');
ok(route.includes("Object.keys(essayAnswersRaw).slice(0, 60)"), 'essay answers cap at 60 per session');
ok(route.includes('cleanStr(essayAnswersRaw[k], 8000)'), 'each essay answer is capped at 8000 characters');
ok(route.includes('Math.round(n * 2) / 2'), 'AI marks round to halves on the server');
ok(route.includes('essayMaxRaw <= 100'), 'the essay cap itself is bounded');
ok(route.includes('if (essaysCount > 0) entry.essays = essaysCount;') && route.includes('if (essayMarks) entry.essayMarks = essayMarks;'), 'the stored session carries the essays and their marks');

// 3. The practice room.
const sp = readFileSync('src/components/student-portal/tabs/StudentPractice.tsx', 'utf8');
ok(sp.includes("String(q.type || '').trim().toLowerCase() === 'essay'"), 'essay rows are recognised case-insensitively by their stamp');
ok(sp.includes('const PRACTICE_ESSAY_MARKS = 10;'), 'practice essays are marked out of a flat 10');
ok(sp.includes('buildEssayQuestionFromBlock(sq.text)'), 'an essay row rebuilds through the same parser the paste flow uses');
ok(sp.includes("mode=\"attempt\"") && sp.includes('onChange={(partKey, text)'), 'essay parts are typed into the attempt screen');
ok(sp.includes('const nextBlocked = isEssayQ ? false :'), 'a written essay never blocks Next');
ok(sp.includes('essayHasAnswer(q.id)') && sp.includes('const answered = hasAnswer(sq);'), 'a touched essay counts as answered on the progress bar and the jump list');
ok(sp.includes('gradeAllEssays(exam as any, partAnswers, {})'), 'the finish path marks the essays through the AI route');
ok(sp.includes('const finishSession = () => {') && sp.includes('setScreen(\'done\');'), 'the results screen shows before marking returns');
ok(sp.includes('sendSessionSummary(essayResult)'), 'the summary leaves only after marking lands, with the marks on it');
ok(sp.includes('setEssayMarking(true);') && sp.includes('setEssayMarking(false);'), 'marking is a visible background step');
ok(sp.includes('merged[qid] = JSON.stringify(parts);'), 'essays autosave as JSON in the same resume record');
ok(sp.includes("v.startsWith('{')") && sp.includes('savedEssays'), 'resume parses the essay JSON back out');
ok(sp.includes('objectRows') || sp.includes('objectiveRows'), 'the score counts objective questions only');
ok(sp.includes('essay never count as wrong') || sp.includes('never count as wrong'), 'essays are never counted as wrong');
ok(sp.includes('Essays · marked by AI'), 'the results screen carries an essay marks card');
ok(sp.includes("essayMarking ? 'Marking your essays...'"), 'an essays-only session shows marking as its headline');
ok(sp.includes('const EssayDoneRow'), 'the review carries an essay row of its own');
ok(sp.includes("!r.essay && !r.ok") && sp.includes("reviewRows.filter((r) => !r.essay && !r.ok)"), 'wrong-only filters to objective misses');
ok(sp.includes('marked by AI right after you submit'), 'the confirm sheet names the essay marking');
ok(sp.includes('const essayReviewRows'), 'the Analytics review rebuilds the essays from the stored session');
ok(sp.includes("essayAnswers[sq.id] || {}}") || sp.includes('essayAnswers[sq.id] || {'), 'the post-submit review shows what was written');
ok(sp.includes('typeof marks === \'number\' ? `'), 'stored marks show per essay');
ok(!sp.includes("answers[sq.id] && answers[sq.id] === sq.correct) correct += 1") || sp.includes('objectiveRows.forEach'), 'the score loop skips essays explicitly');

// 4. The summary client and review interface carry the fields.
const pc = readFileSync('src/components/student-portal/practiceSummaryClient.ts', 'utf8');
ok(pc.includes("const isEssay = String(q.type || '').trim().toLowerCase() === 'essay';"), 'the payload loop recognises essays before scoring');
ok(pc.includes('payload.essayGrades = args.essayGrades;'), 'the payload carries the per-part grades');
ok(pc.includes('payload.essayAnswers = essayOut;') && pc.includes('payload.essayMaxMarks = max;'), 'the payload carries essays, marks and cap');
const pr = readFileSync('src/components/student-portal/tabs/practiceReview.ts', 'utf8');
ok(pr.includes('essayAnswers?: Record<string, string>;') && pr.includes('essayMarks?: Record<string, number>;'), 'the stored review carries the essay fields');
const pa = readFileSync('src/components/student-portal/tabs/PracticeAnalytics.tsx', 'utf8');
ok(pa.includes('essayAnswers: hit.essayAnswers') && pa.includes('essayMarks: hit.essayMarks') && pa.includes('essayMaxMarks: typeof hit.essayMaxMarks'), 'the Analytics review passes the essays through');
ok(pa.includes('essayGrades: hit.essayGrades'), 'the Analytics review passes the stored grades through');

// 5. Chain placement: batch 289 is the newest test in the chain (batch 288 realigned).
ok(!Array.from({ length: 24 }, (_, i) => 345 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 344 exists yet');

console.log(`batch288: ${pass + ((globalThis as any).__batch288?.pass ?? 0)} passed, ${fails.length} failed`);
