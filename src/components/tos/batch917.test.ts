// Batch 917: the result of the mock a student took TODAY shows on the
// today card, the moment it is out. Until now the today card only said
// "Done for today" while the leaderboard already carried the score, and
// the result block lived on past days alone: the server's today route
// never returned the released result. Now it returns released, result and
// the cycle running total (the day route's own rule), and the today card
// renders the score, the rank, the cycle total and a See your answers
// button; the waiting copy stays until the result is out.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = join(import.meta.dirname, '..', '..', '..');
const sm = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const srv = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');

// The today route carries the released result.
ok(srv.includes("const released = Boolean(attempt && String(attempt.status) === 'submitted' && ("), 'the today route decides released the day route way');
ok(srv.includes('attempt.rankCorrect != null'), 'the attempt rank counts as released');
ok(srv.includes('released,\n        result,\n        cycleTotal,'), 'the today body carries released, result and cycleTotal');
ok(srv.includes('scoreScaled: attempt.scoreScaled == null ? null : Number(attempt.scoreScaled)'), 'the scaled score rides the today response');
ok(srv.includes('if (attempt.groupId) {'), 'a cycle attempt accumulates the running total on today');
ok(srv.includes("String(x.mockId || '').slice(5) <= today"), 'the running total counts only up to today');

// The today card shows the result the moment it is out.
ok(sm.includes('status.released && status.result ? ('), 'the today card renders the released result');
ok(sm.includes('Cycle total so far: {status.cycleTotal.correct'), 'the today card carries the cycle running total');
ok(sm.includes("openReview(String(status.mock?.id || ''))"), 'the today card opens the review of today\'s paper');
ok(sm.includes('<Check className="w-5 h-5" /> See your answers'), 'a See your answers button sits on the today card');
ok(sm.includes('Done for today'), 'the waiting copy stays until the result is out');
ok(sm.includes('Your result appears the moment your paper is marked'), 'the unfixed waiting line is kept');
ok(sm.includes('Results are released at {fmtClock(String(status.releaseAt))}'), 'a fixed programme still states its own time');

// Chain hygiene.
ok(!existsSync(join(root, 'src/components/tos/batch928.test.ts')), 'no batch 928 yet');
ok(readFileSync(join(root, 'src/components/tos/batch916.test.ts'), 'utf8').includes('no batch 928 yet'), 'batch916 guards batch 920 now');

const total = passed + failures.length;
console.log(`batch917: ${passed} passed, ${failures.length} failed`);
if (failures.length) failures.forEach((f) => console.log('  FAILED: ' + f));
if (total === 0) { console.log('batch917: no checks ran'); process.exit(1); }
if (failures.length) process.exit(1);
