// Batch 955: the student mock calendar reads the TOS admin's automation
// cycle windows (this cycle dated both ends, the next cycle's start shown,
// the two Sundays resting) instead of an open run of dots, and every
// student-facing day listing — the full timetable sheet and the day card —
// lists only the subjects the student is registered for, never another
// programme's combination.
import { readFileSync } from 'fs';
const read = (p: string) => readFileSync(p, 'utf8');
const results: string[] = [];
const ok = (cond: boolean, label: string) => { results.push(`${cond ? 'ok' : 'FAIL'} ${label}`); if (!cond) process.exitCode = 1; };

const tab = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const srv = read('src/server/studentMockRoutes.ts');

// 1. the server carries the cycle windows on the calendar route
ok(srv.includes("adminDb.collection('mockAutomation').doc('global')"), 'the calendar route reads the automation anchor');
ok(srv.includes('cycleForDate(anchor, from).cycleIndex'), 'the windows start at the anchor, never before it');
ok(srv.includes('restDates: [addDaysYmd(startMonday, 6), addDaysYmd(startMonday, 13)]'), 'each window carries its two rest Sundays');
ok(srv.includes('days,\n        cycles,'), 'the calendar payload carries the cycle windows');

// 2. the calendar sheet shows the bounded cycle, not an open run of dots
ok(tab.includes('This cycle · ${dayShort(c.startMonday)} to ${dayShort(c.lastDay)}'), 'the current cycle is dated both ends');
ok(!tab.includes('Next cycle'), 'batch 975: the next cycle date line is gone from the student calendar');
ok(tab.includes('cycles={calCycles}'), 'the calendar sheet receives the cycle windows');
ok(tab.includes('restSet.has(d)'), 'rest Sundays carry their marker on the grid');
ok(tab.includes('Rest day · no mock scheduled.'), 'a picked rest day says so');

// 3. registered subjects only, everywhere the student reads the day
ok(tab.includes('Full month · your subjects'), 'the full timetable titles the whole month (batch 957)');
ok(tab.includes('Only the subjects you registered for show here.'), 'the full timetable states the registered-only rule');
ok(tab.includes('(r.yours || []).length ? (r.yours || []).map((sub) => ('), 'the full timetable chips come only from the registered subjects');
ok(!tab.includes('every subject writing') && !tab.includes('The checked ones are the subjects you registered for.'), 'the old every-subject rendering is gone');
ok(tab.includes("yours.map((s: string, i: number) => `${s} · ${(((dayInfo as any).yoursQuestions || [])[i] ?? '?')} questions`).join(' · ') : 'None of your subjects that day'"), 'the day card lists only the registered subjects, each with its own question count');
ok(srv.includes('yours: registeredMockSubjects(todayMock, ctx.programmes)'), 'the day status payload carries the registered subjects');

// 4. the chain horizon moved with this batch
const chain = read('src/components/tos/chainState.test.ts');
ok(chain.includes('NEWEST = 1014'), 'the chain horizon records batch 963');

console.log(results.join('\n'));
