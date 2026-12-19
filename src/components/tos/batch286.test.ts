// Batch 286: the AI essay marker becomes real. gradeAllEssays has POSTed
// /api/grade-essay since the essay flow landed but no route ever answered, so
// every essay attempt was graded by the local keyword grader alone. The owner
// asked (10 Dec 2026) for AI marking of every essay attempt: the route now
// exists, takes one Vertex AI call per marking request, requires a signed-in
// caller, rate-limits AI spend, and on any failure answers 502 so the client
// falls back to its local grader exactly as before.

import { readFileSync } from 'fs';
import {
  buildMarkingPrompt,
  checkMarkingRate,
  parseMarkingResponse,
  validateMarkingBody,
  type MarkingItem,
} from '../../server/essayMarking';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };
const throws = (fn: () => unknown, m: string) => { try { fn(); fails.push(m); } catch { pass++; } };

const item = (over: Partial<MarkingItem> = {}): MarkingItem => ({
  questionIndex: 3,
  stem: 'Explain inflation.',
  subject: 'ECONOMICS',
  topic: 'Money and Inflation',
  targetExam: 'WAEC/NECO',
  totalEssayMarks: 20,
  essayMarks: 20,
  leaves: [{ key: 'a', question: 'Define inflation.', modelAnswer: 'A persistent rise in the general price level.', maxMarks: 10, studentAnswer: 'Rise in general price level over time.' }],
  ...over,
});

// 1. Request validation: shape and caps.
const good = validateMarkingBody({ items: [item()], totalEssayMarks: 20 });
ok(good.items.length === 1 && good.items[0].questionIndex === 3, 'a valid body passes through');
ok(good.items[0].leaves[0].maxMarks === 10, 'leaf allocations ride through');
throws(() => validateMarkingBody({ items: [], totalEssayMarks: 20 }), 'an empty items array is rejected');
throws(() => validateMarkingBody({ items: Array.from({ length: 21 }, () => item()), totalEssayMarks: 20 }), 'more than 20 essays is rejected');
throws(() => validateMarkingBody({ items: [item({ leaves: [] })], totalEssayMarks: 20 }), 'an essay with no parts is rejected');
// Batch 289: a per-part allocation is no longer required - the marker
// apportions the essay's own total across its parts, so a zero hint rides
// through as "no hint".
ok(validateMarkingBody({ items: [item({ leaves: [{ key: 'a', question: 'x', modelAnswer: 'y', maxMarks: 0, studentAnswer: '' }] })], totalEssayMarks: 20 }).items[0].leaves[0].maxMarks === 0, 'a zero mark allocation is accepted as no hint');
throws(() => validateMarkingBody({ items: [item({ leaves: [{ key: '', question: 'x', modelAnswer: 'y', maxMarks: 5, studentAnswer: '' }] })], totalEssayMarks: 20 }), 'a part with no key is rejected');
throws(() => validateMarkingBody({ items: [item({ questionIndex: -1 })], totalEssayMarks: 20 }), 'a negative question index is rejected');
const long = 'x'.repeat(9000);
const clipped = validateMarkingBody({ items: [item({ leaves: [{ key: 'a', question: 'q', modelAnswer: long, maxMarks: 5, studentAnswer: long }] })], totalEssayMarks: 20 });
ok(clipped.items[0].leaves[0].studentAnswer.length <= 8000, 'oversized answers are clipped, not rejected');

// 2. The prompt carries everything a marker needs, and nothing else.
const prompt = buildMarkingPrompt([item()]);
ok(prompt.includes('ESSAY 3 (ECONOMICS, topic: Money and Inflation; essay total 20 marks)'), 'the prompt labels the essay');
ok(prompt.includes('a. Define inflation.') || prompt.includes('Define inflation.'), 'the part question rides in the prompt');
ok(prompt.includes('marks available: 10'), 'each part carries its own allocation');
ok(prompt.includes('A persistent rise in the general price level.'), 'the expected answer rides in the prompt');
ok(prompt.includes('"missedPoints"'), 'the prompt fixes the JSON shape the parser reads');
ok(buildMarkingPrompt([item({ leaves: [{ key: 'a', question: 'Define inflation.', modelAnswer: 'A persistent rise in the general price level.', maxMarks: 10, studentAnswer: '' }] })]).includes('(nothing submitted)'), 'a blank answer is labelled, not guessed');

// 3. Response parsing: every leaf must come back marked, marks clamp to the
// marker's own apportionment of the essay total (batch 289 contract).
const valid = JSON.stringify({ grades: [{ questionIndex: 3, grades: [{ key: 'a', maxMarks: 10, marksAwarded: 99, missedPoints: ['no units', 'no definition', 'extra', 'fourth'], feedback: 'Good work; state the units.' }] }] });
// The marker's own apportionment is the allocation, so the fixture essays are
// sized to match it: one part of a 10-mark essay apportioned all 10.
const grades = parseMarkingResponse(valid, [item({ essayMarks: 10, totalEssayMarks: 10 })]);
ok(grades.length === 1 && grades[0].key === 'a', 'grades map back onto the parts');
ok(grades[0].marksAwarded === 10, 'marks clamp to the apportioned allocation');
ok(grades[0].missedPoints.length === 3, 'missed points cap at three');
throws(() => parseMarkingResponse('{"grades":[]}', [item()]), 'a response with no rows is rejected');
throws(() => parseMarkingResponse('{"grades":[{"questionIndex":3,"grades":[]}]}', [item()]), 'an essay with no part grades is rejected');
throws(() => parseMarkingResponse('not json at all', [item()]), 'unreadable output is rejected');
const fenced = parseMarkingResponse('```json\n' + valid + '\n```', [item()]);
ok(fenced.length === 1, 'fenced JSON still parses');
const missing = JSON.stringify({ grades: [{ questionIndex: 3, grades: [{ key: 'b', marksAwarded: 1, missedPoints: [], feedback: '' }] }] });
throws(() => parseMarkingResponse(missing, [item()]), 'a part the marker skipped is rejected rather than zeroed');

// 4. Rate limit: AI spend per caller stays bounded.
const now = Date.now();
ok(checkMarkingRate('u1', now) === true, 'the first marking request passes');
for (let i = 0; i < 39; i++) checkMarkingRate('u1', now);
ok(checkMarkingRate('u1', now) === false, 'the 41st request inside the hour is refused');
ok(checkMarkingRate('u1', now + 60 * 60 * 1000) === true, 'the window resets after an hour');

// 5. The route answers only signed-in callers, and the client sends its token.
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
ok(routes.includes("app.post('/api/grade-essay'"), 'the marking route is registered');
ok(routes.includes("if (!caller) return res.status(401).json({ error: 'Unauthorized' });"), 'marking requires a signed-in caller');
ok(routes.includes("res.status(429).json({ error: 'Too many marking requests. Try again shortly.' })"), 'AI spend is rate-limited at the route');
ok(routes.includes("validateMarkingBody(req.body)"), 'the body is validated before any AI call');
ok(routes.includes("import { checkMarkingRate, markEssays, validateMarkingBody } from './essayMarking';"), 'the route module is wired');

const grading = readFileSync('src/utils/essayGrading.ts', 'utf8');
ok(grading.includes("auth?.currentUser?.getIdToken()"), 'the marking request carries the session token');
ok(grading.includes("AbortSignal.timeout(95_000)"), 'a hung marker cannot stall a submit forever');
ok(grading.includes("if (!response.ok) throw new Error('System Evaluation Failed');"), 'a failed marker still falls back to the local grader');

console.log(`batch286: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((m) => 'FAIL ' + m).join('\n')); process.exit(1); }
