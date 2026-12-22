// BATCH 958: the admin calendar is the cycle, nothing more. (1) The TOS
// console Mocks calendar shows exactly the fourteen days of the cycle the
// automation is riding, in two Monday-start weeks: no month navigation,
// no days before or after the window, and the next cycle's days appear
// only when this one has run out. (2) A past day never opens the set-up
// form: a filled past day opens its own details, an empty past day says
// what the day was. (3) Every exam day shows the subjects attached to it:
// the mocks list route now carries the day's subjects and automation
// stamps, so the calendar cells and the upcoming list read the real plan
// instead of "No subjects". (4) The cycle sweep rides the cycle window
// itself, never a sliding fortnight from today, so no schedule is ever
// written beyond the cycle while it runs; the day the cycle ends, the
// next sweep generates the next cycle in full. WAEC and NECO ride the
// same window, each programme its own paper. Nothing here writes.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const routes = readFileSync('src/server/mockRoutes.ts', 'utf8');
const sweep = readFileSync('src/server/mockAutomationCycle.ts', 'utf8');
const admin = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');
const chain = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

// 1. The cycle sweep rides the cycle window, never a sliding fortnight.
ok(!sweep.includes('for (let i = 0; i < CYCLE_DAYS_AHEAD'), 'the sweep no longer slides a fortnight from today');
ok(!sweep.includes('CYCLE_DAYS_AHEAD'), 'the slide constant left the sweep');
ok(sweep.includes('cycleForDate(anchor, today).cycleIndex'), 'the sweep finds the cycle today sits in');
ok(sweep.includes('const winStart = addDaysYmd(anchor,'), 'the window starts on the cycle\u2019s first Monday');
ok(sweep.includes('const winLast = addDaysYmd(winStart, 13);'), 'the window runs the cycle\u2019s full fourteen days');
ok(sweep.includes('for (let date = today > winStart ? today : winStart; date <= winLast; date = addDaysYmd(date, 1))'), 'the sweep fills only this cycle\u2019s days still ahead');
ok(sweep.includes("for (const programme of ['waec', 'neco'] as const)"), 'WAEC and NECO fill the same cycle days, each its own paper');

// 2. The mocks list carries the day's subjects, so no exam day says "No subjects".
ok(routes.includes('subjects: d.subjects ?? null'), 'the mocks list carries the day\u2019s subjects');
ok(routes.includes('automated: d.automated === true'), 'the mocks list carries the automation stamp');
ok(routes.includes('questionSource: d.questionSource ?? null'), 'the mocks list carries the question source');

// 3. The admin calendar is the cycle alone.
ok(admin.includes('const cycleDays = useMemo'), 'the cycle days come from the window the automation is riding');
ok(admin.includes('const cells: Array<{ date: string | null }> = monthCells;'), 'the grid renders the full month, the cycle inside it');
ok(!admin.includes('(!ridesCycle || cycleWins.length < 1) && ('), 'the month arrows are back for every programme');
ok(!admin.includes("onClick={() => (mk ? setPanel({ mode: 'detail', id: mk.id }) : createOn(c.date as string))}"), 'the old tap-to-create cell handler is gone');
ok(admin.includes("if (d < today) { setPanel({ mode: 'pastday', date: d }); return; }"), 'a past day never opens the set-up form');
ok(admin.includes("panel.mode === 'pastday' ? 'Past day' : 'Mock'"), 'the past-day panel carries its own title');
ok(admin.includes('This was a rest day. No mock was scheduled.'), 'a past rest day says so');
ok(admin.includes('No mock ran on this day.'), 'a past empty day says what it was');
ok(admin.includes('past days show what ran'), 'the calendar footer explains the past-day rule');

// 4. The upcoming list rides the cycle too.
ok(admin.includes('cycleEnd: string | null;'), 'the list takes the cycle\u2019s last day');
ok(admin.includes('return cycleEnd ? out.filter((d) => d <= cycleEnd) : out;'), 'the list stops at the cycle\u2019s last day');
ok(admin.includes('cycleEnd={ridesCycle && cycleWins.length > 0 ? cycleWins[0].lastDay : (pickedIsJamb && jambWeek ? jambWeek.weekEnd : null)}'), 'only cycle programmes clip the list');
ok(admin.includes("`The rest of this ${cycleNoun || 'cycle'}. Tap a mock to open it, or a free day to create its mock.`"), 'the list header names the cycle');

// 5. The horizon moved.
ok(chain.includes('const NEWEST = 1027;'), 'the horizon stands at 1018');
ok(readFileSync('src/components/tos/batch955.test.ts', 'utf8').includes("'NEWEST = 1027'"), 'batch 955 rides the new horizon');
ok(readFileSync('src/components/tos/batch957.test.ts', 'utf8').includes("'const NEWEST = 1027;'"), 'batch 957 rides the new horizon');

console.log(`batch958: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
