// Batch 316: the per-question mock clock with three student styles.
//
// The user's Sun 13 Dec ask: TOS may set seconds per question per programme
// (one field in the already-shared WAEC/NECO block). When it is set, the
// student picks a mock style before starting: Classic (the current single
// countdown for the whole paper), Flexible (a clock on every question,
// saved seconds carry forward, answers can be revisited) or One chance (a
// clock on every question, taken questions are gone). With no seconds set,
// no picker appears and the mock runs exactly as before.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const mocks = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');
const tab = readFileSync('src/components/student-portal/tabs/StudentMockTab.tsx', 'utf8');
const mockRoutes = readFileSync('src/server/mockRoutes.ts', 'utf8');
const routes = readFileSync('src/server/studentMockRoutes.ts', 'utf8');
const timer = readFileSync('src/lib/mockTimer.ts', 'utf8');

// 1. The shared clock math lives in one library both sides read.
ok(timer.includes('export const PQ_BLINK_FRACTION = 0.2;'), 'the blink fraction is a shared constant');
ok(timer.includes('export function carryBankMs'), 'carryBankMs banks the saved seconds');
ok(timer.includes('export function pqStart'), 'pqStart seeds question 1');
ok(timer.includes('export function pqAdvance'), 'pqAdvance moves the pointer');
ok(timer.includes('export function pqCatchUp'), 'pqCatchUp replays the clock after a reload');
ok(timer.includes("export type PqMode = 'flexible' | 'one_chance';"), 'the timer styles are named');

// 2. The TOS console sets seconds per question in the shared block.
ok(mockRoutes.includes('perQuestionSeconds: 0, schedule: { ...DEFAULT_SCHEDULE } },'), 'both default blocks default the clock off');
ok((mockRoutes.match(/perQuestionSeconds: number;/g) || []).length === 2, 'both settings interfaces carry the clock');
ok((mockRoutes.match(/perQuestionSeconds: perQuestionSeconds\(/g) || []).length === 2, 'both validators run the clock range');
ok(mockRoutes.includes('return intIn(v, 5, 600, label);'), 'the clock range is 5 to 600 seconds');
ok(mockRoutes.includes("'JAMB seconds per question'") && mockRoutes.includes("'WAEC/NECO seconds per question'"), 'both ranges carry their programme label');
ok(mockRoutes.includes('const perQuestionSeconds = singlePaper ? settings.waecNeco.perQuestionSeconds : settings.jamb.perQuestionSeconds;'), 'the freeze copies the clock into the scheduled mock');
ok(mockRoutes.includes('perQuestionSeconds,'), 'the frozen child doc carries the clock');
ok(mocks.includes("num('Seconds per question', `${blockKey}.perQuestionSeconds`, 0, 600)"), 'the console row is Seconds per question');
ok((mocks.match(/perQuestionSeconds: s\.jamb\.perQuestionSeconds === '' \|\| s\.jamb\.perQuestionSeconds == null \? 0 : Number\(s\.jamb\.perQuestionSeconds\)/g) || []).length === 1, 'JAMB saves the clock');
ok((mocks.match(/perQuestionSeconds: s\.waecNeco\.perQuestionSeconds === '' \|\| s\.waecNeco\.perQuestionSeconds == null \? 0 : Number\(s\.waecNeco\.perQuestionSeconds\)/g) || []).length === 1, 'WAEC/NECO saves the clock');
ok(mocks.includes('Students then pick Classic, Flexible or One chance before they start.'), 'the console explains what students see');

// 3. The server owns the clock: start, save and status.
ok(routes.includes("import { pqStart } from '../lib/mockTimer';"), 'the student routes read the shared math');
ok(routes.includes('perQuestionSeconds: Math.max(0, Number(m.perQuestionSeconds || 0)),'), 'the day mock carries the clock');
ok(routes.includes('perQuestionSeconds: Math.max(0, Number(todayMock.perQuestionSeconds || 0)),'), 'the today mock carries the clock');
ok(routes.includes("const pqModeIn = String((req.body as any)?.mode || '').trim().toLowerCase();"), 'start reads the picked style');
ok(routes.includes("'Pick a mock style first: Classic, Flexible or One chance.'"), 'a clock mock refuses to start without a style');
ok(routes.includes("'This mock has no per-question clock.'"), 'a classic mock refuses a timer style');
ok(routes.includes('pqIndex: pqInit.index,'), 'a timer attempt seeds the pointer');
ok(routes.includes('pqDeadline: new Date(pqInit.deadlineMs).toISOString(),'), 'the first deadline is stamped from the server now');
ok((routes.match(/pqMode: null as string \| null,/g) || []).length === 1, 'classic attempts carry no clock');
ok(routes.includes('pqMode: attemptData.pqMode ?? null,'), 'the start response hands the clock back');
ok(routes.includes("const pqRaw = req.body?.pq && typeof req.body.pq === 'object' ? req.body.pq : null;"), 'save accepts a clock-only batch');
ok(routes.includes("if ((!changes || changes.length < 1) && !pqRaw) throw httpError(400, 'No changes in the batch.');"), 'an empty save still refuses');
ok(routes.includes('pqDeadline: new Date(nowMs + Math.round(bankMs)).toISOString(),'), 'the server stamps every new deadline itself');
ok(routes.includes('const capMs = pqSec * 1000 * (idx + 1) + 2000;'), 'the reported bank is bounded');

// 4. The phone: the picker, the clock and the two revisit rules.
ok(tab.includes("import { PqState, pqAdvance, pqCatchUp, PQ_BLINK_FRACTION } from '../../../lib/mockTimer';"), 'the phone reads the shared math');
ok(tab.includes('Pick your mock style'), 'the picker names itself');
ok((tab.match(/name: 'Classic', desc: 'One countdown for the whole paper/g) || []).length === 1, 'Classic sits first in the picker');
ok((tab.match(/name: 'Flexible', desc: `A clock on every question/g) || []).length === 1, 'Flexible is the revisit style');
ok((tab.match(/name: 'One chance', desc: `A clock on every question/g) || []).length === 1, 'One chance is the strict style');
ok(tab.includes("setMockMode((cur) => (pqSeconds > 0 ? (cur || 'classic') : ''));"), 'Classic is preselected, never pushed');
ok((tab.match(/\{pqSeconds > 0 && \(/g) || []).length >= 1, 'the picker only shows when seconds are set');
ok(tab.includes('start(undefined, mockMode || undefined)'), 'the confirmed start carries the style');
ok(tab.includes('disabled={starting || (pqSeconds > 0 && !mockMode)}'), 'Start waits for a style');
ok(tab.includes('if (pq.deadlineMs <= nowMs) advancePq(0, idxRef.current === pqRef.current!.index);'), 'expiry advances the pointer in place');
ok(tab.includes('advancePq(Math.max(0, cur.deadlineMs - (Date.now() + skew)));'), 'Next banks the seconds left');
ok(tab.includes('if (cur.index >= lastIdx) { void doSubmit(); return; }'), 'the last question zero submits the exam');
ok(tab.includes('const { state, expired } = pqCatchUp(Date.now() + skew, cur, lastIdx, pqSeconds * 1000);'), 'a reload catches the clock up');
ok(tab.includes("disabled={idx === 0 || (pq && pqMode === 'one_chance')}"), 'One chance never steps back');
ok(tab.includes("const locked = pq ? i > pq.index || (pqMode === 'one_chance' && i < pq.index) : false;"), 'the grid locks the clock future and taken questions');
ok(tab.includes("'Opens when the clock reaches it'"), 'the locked future explains itself');
ok(tab.includes("'Gone with the clock'"), 'the taken questions explain themselves');
ok(tab.includes("paper.questions[order[pq.index]] ? ` · ${paper.questions[order[pq.index]].subject}` : ''"), 'the header names the clock question and subject, guarded when the paper is empty');
ok(tab.includes('.tos-pq-blink{animation:tosPqBlink 1s ease-in-out infinite}'), 'the countdown blinks when it runs low');
ok(tab.includes("pqWarn ? 'bg-rose-600 tos-pq-blink'"), 'the blink class rides the countdown chip');
ok(tab.includes('Exam {mmss(remaining)}'), 'the overall countdown stays visible in timer mode');

// 5. Chain position.
ok(existsSync('src/components/tos/batch342.test.ts') && !existsSync('src/components/tos/batch344.test.ts'), 'batch342 is the newest chain file');

if (fails.length) { console.error(`batch316: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch316: ${pass} passed`);
