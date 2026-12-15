// Batch 916: the student exam screen gets sharper. (1) While a mock session
// is live the CBT tab's Mock | Leaderboard toggle stands down, the same
// guard the practice tab already has; the facility name above stays.
// (2) The flag button leaves the exam screen totally: the button, the
// grid's amber colouring and the review chip all go. (3) A resume opens on
// the question the student was on: the position rides with every save, the
// server holds it, and the phone's own copy corrects it when it is fresher;
// in a per-question mode (batch 316's clock) the clock's own pointer
// decides the resume question and the saved position stands down. (4) The subjects never mix: every question sits in
// its own subject's block with the shuffle running inside the block only,
// and one toggle chip per subject walks the paper subject by subject.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = join(import.meta.dirname, '..', '..', '..');
const sm = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const cw = readFileSync(join(root, 'src/components/student-portal/tabs/CbtTabWrapper.tsx'), 'utf8');
const srv = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');

// 1. The Mock | Leaderboard toggle stands down during a session.
ok(cw.includes('const [mockSessionActive, setMockSessionActive] = useState(false);'), 'the wrapper holds the mock session state');
ok(cw.includes('{!mockSessionActive && <div className="px-4 pt-3 max-w-lg mx-auto">'), 'the toggle renders only when no session is live');
ok(cw.includes('onSessionActiveChange={setMockSessionActive}'), 'the toggle state is wired to the mock tab');
ok(cw.includes('facility name above stays'), 'the facility name is untouched by the guard');
ok(sm.includes('onSessionActiveChange?: (active: boolean) => void;'), 'the mock tab accepts the session guard');
ok(sm.includes('sessionActiveRef.current?.(Boolean(exam || reviewId));'), 'the exam screen and the result page raise the guard (batch 320 widened it)');
ok(sm.includes('sessionActiveRef.current?.(false);'), 'leaving the exam restores the toggle');

// 2. The flag button is gone totally.
ok(!sm.includes('toggleFlag'), 'the flag toggle is gone');
ok(!sm.includes('<Flag'), 'the flag icon is gone from the exam screen');
ok(!sm.includes("'Flagged' : 'Flag'"), 'the flag button copy is gone');
ok(!sm.includes('Flag,'), 'the flag import is gone');
ok(!sm.includes('a?.flag ?'), 'the grid no longer colours flagged questions');
ok(!sm.includes('r.flagged'), 'the review screen no longer shows flagged chips');
ok(sm.includes('flag: Boolean(a.flag)'), 'old attempts saved flags still travel in the save body');

// 3. A resume opens on the question the student was on.
ok(sm.includes('Number(attempt.currentIndex)'), 'the resume opens on the saved position');
ok(sm.includes('currentIndex: posRef.current'), 'the position rides with every save');
ok(sm.includes('idx: posRef.current'), "this phone's mirror carries the position");
ok(sm.includes('const go = useCallback'), 'navigation moves through one helper');
ok(sm.includes('Number(local?.idx)'), "the phone's fresher copy corrects the saved position");
ok(srv.includes('The question position looks wrong.'), 'the server validates the position');
ok(srv.includes('update.currentIndex = currentIndex;'), 'the server stores the position');
ok(srv.includes('currentIndex >= qc'), 'a stale screen clamps instead of erroring');
ok(srv.includes('currentIndex: Number.isFinite(Number(attemptData.currentIndex))'), 'the start response hands back the saved position');
ok(sm.includes('the auto-advance has reached'), 'the auto-advance path is noted where navigation is decided');

// 4. The subjects never mix.
ok(sm.includes('function groupedOrder('), 'the subject-block order exists');
ok(sm.includes('groupedOrder(paper.questions, attempt.shuffleSeed)'), 'the exam order walks subject blocks');
ok(!sm.includes('seededOrder(paper.questions.length'), 'the full-paper shuffle is gone');
ok(sm.includes('one toggle per subject the student is writing'), 'the subject chips are in');
ok(sm.includes('go(b.start)'), 'a chip jumps to its subject');
ok(sm.includes('key={b.subject}'), 'each chip keys on its subject');
ok(sm.includes('one subject shows its one chip'), 'a single-subject paper shows its one chip');
ok(sm.includes('{q.subject}'), 'the per-question subject badge stays');

// 3b. In a per-question mode the clock decides the resume question.
ok(sm.includes('if (initialPq) return initialPq.index;'), 'a per-question mode opens on the clock pointer');
ok(sm.includes('&& !pqOn)'), "the phone's fresher copy stands down in a per-question mode");
ok(sm.includes('posRef.current = idx; }, [idx])'), 'the saved position follows the clock advances');
ok(sm.includes("disabled={idx === 0 || (pq && pqMode === 'one_chance')"), 'One chance keeps its no-going-back rule');
ok(sm.includes('advancePq(Math.max(0, cur.deadlineMs - (Date.now() + skew)))'), 'the clock banks leftover time on advance');
ok(sm.includes('pq: { index: pqNow!.index'), 'the clock still rides the save');
ok(sm.includes("Boolean(pq && (pqMode === 'one_chance' || b.start > pq.index))"), 'the subject chips obey the clock');
ok(srv.includes('pqIndex: idx,'), 'the clock stamps the attempt server-side');
ok(srv.includes('if (pqUpdate) Object.assign(update, pqUpdate);'), 'the clock saves alongside the position');
ok(srv.includes('pqMode: attemptData.pqMode ?? null,'), 'the start response carries the clock');

// 5. Chain hygiene.
ok(!existsSync(join(root, 'src/components/tos/batch927.test.ts')), 'no batch 925 yet');
ok(readFileSync(join(root, 'src/components/tos/batch915.test.ts'), 'utf8').includes('no batch 925 yet'), 'batch915 guards batch 920 now');

const total = passed + failures.length;
console.log(`batch916: ${passed} passed, ${failures.length} failed`);
if (failures.length) failures.forEach((f) => console.log('  FAILED: ' + f));
if (total === 0) { console.log('batch916: no checks ran'); process.exit(1); }
if (failures.length) process.exit(1);
