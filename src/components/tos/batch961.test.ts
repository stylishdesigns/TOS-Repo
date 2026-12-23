// BATCH 961: the admin mock calendar is a full month again. The user ruled
// Fri 18 Dec 2026: "I want the full calendar for every month. Like 1 to
// 30, or 1 to 31... the current cycle now should just be there, with
// those others, the empty... I don't want you cutting the calendar at
// all." So: the TOS console Mocks calendar renders every day of the
// month it is looking at, leading blanks and all, with the month arrows
// back for every programme; the cycle's days keep their mocks, rest
// marks, past-day detail and set-up sheet; the days outside the cycle
// stay empty and quiet (no tap, no hover) so nothing pretends to be
// schedulable beyond the cycle. A mock that somehow exists outside the
// cycle still shows, never hidden. JAMB and the other non-cycle
// programmes keep their full-month behaviour untouched. Nothing here
// writes.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const admin = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');
const chain = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

ok(admin.includes('const cells: Array<{ date: string | null }> = monthCells;'), 'the grid is the full month, always');
ok(!admin.includes('cycleDays ? cycleDays.map'), 'the cycle no longer cuts the month grid');
ok(admin.includes('const cycleSet = useMemo'), 'the cycle days are known for marking, not for cutting');
ok(admin.includes('const inCycle = !ridesCycle || cycleWins.length < 1 || cycleSet.has(String(c.date)) || Boolean(mk);'), 'a day outside the cycle stays quiet unless a mock really sits there');
ok(admin.includes('rounded-xl border border-white/5 bg-white/[0.01] p-1.5'), 'empty non-cycle days render as quiet full cells');
ok(!admin.includes('(!ridesCycle || cycleWins.length < 1) && ('), 'the month arrows are back for every programme');
ok(admin.includes('aria-label="Previous month"'), 'the previous-month arrow is back');
ok(admin.includes('aria-label="Next month"'), 'the next-month arrow is back');
ok(admin.includes("The month always shows in full. Only the cycle's days carry mocks"), 'the footer explains the full month');
ok(admin.includes('past days show what ran'), 'the past-day rule is still explained');
ok(admin.includes("if (mk) { setPanel({ mode: 'detail', id: mk.id }); return; }"), 'a cycle day still opens its mock');
ok(admin.includes("if (d < today) { setPanel({ mode: 'pastday', date: d }); return; }"), 'a past day never opens the set-up form');
ok(admin.includes('cycleEnd={ridesCycle && cycleWins.length > 0 ? cycleWins[0].lastDay : (pickedIsJamb && jambWeek ? jambWeek.weekEnd : null)}'), 'the upcoming list still rides the cycle');
ok(chain.includes('const NEWEST = 1047;'), 'the horizon stands at 963');

console.log(`batch961: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
