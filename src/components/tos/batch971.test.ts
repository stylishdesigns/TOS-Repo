// BATCH 971: the mock calendar rides cycles on both portals, and JAMB gets
// a weekly cycle with Sunday as a rest day.
// The user asked Sat 19 Dec 2026: the student mock calendar mirrors the TOS
// admin's cycle rules, so WAEC and NECO show nothing beyond the running
// two-week cycle (Dec 7-20 now) and the next cycle's dots and subjects
// appear only when it begins on Dec 21; and JAMB becomes a weekly cycle:
// Monday to Saturday carry the daily mock, Sunday rests, the running week
// is the automation's whole window, and the next week's schedule shows only
// when its Monday begins, on the student calendar and the TOS console both.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const grid = read('src/lib/mockAutomationGrid.ts');
const dailySweep = read('src/server/mockAutomationDaily.ts');
const studentRoutes = read('src/server/studentMockRoutes.ts');
const consoleMocks = read('src/components/tos/TosMocks.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the week window math is pure and correct ----
const week = read('src/lib/mockAutomationGrid.ts').match(/jambWeekForDate[\s\S]*?^}/m);
ok(week !== null, 'jambWeekForDate exists in the grid helpers');
const fnMod = await import('../../lib/mockAutomationGrid.ts');
const wSat = fnMod.jambWeekForDate('2026-12-19'); // Saturday: the week is Mon Dec 14 to Sun Dec 20
ok(wSat.weekStart === '2026-12-14', 'Saturday Dec 19 rides the week that starts Mon Dec 14');
ok(wSat.weekLast === '2026-12-19', 'the writable window ends on the week\'s Saturday');
ok(wSat.weekEnd === '2026-12-20', 'the display window ends on the week\'s Sunday');
ok(wSat.isRestDay === false, 'Saturday is not a rest day');
const wSun = fnMod.jambWeekForDate('2026-12-20');
ok(wSun.isRestDay === true && wSun.weekStart === '2026-12-14', 'Sunday Dec 20 rests inside the Mon Dec 14 week');
const wMon = fnMod.jambWeekForDate('2026-12-21');
ok(wMon.weekStart === '2026-12-21' && wMon.weekLast === '2026-12-26', 'Monday Dec 21 opens the next week: Dec 21 to Dec 26');
ok(fnMod.jambWeekForDate('').weekStart === '', 'an empty date answers an empty window');

// ---- 2. the cycle math keeps WAEC/NECO on Dec 7-20 ----
const anchor = '2026-12-21';
ok(fnMod.cycleForDate(anchor, '2026-12-19').cycleIndex === -1 && fnMod.cycleForDate(anchor, '2026-12-19').dayIndex === 12,
  'Dec 19 sits on day 12 of the cycle before the Dec 21 anchor');
ok(fnMod.addDaysYmd(anchor, -1 * 14 + 13) === '2026-12-20', 'the running cycle ends Sun Dec 20');
ok(fnMod.addDaysYmd(anchor, 0 * 14 + 13) === '2027-01-03', 'the next cycle ends Sun Jan 3');

// ---- 3. the daily sweep rides the week, not seven sliding days ----
ok(dailySweep.includes('Batch 971'), 'the daily sweep carries the batch 971 mark');
ok(!dailySweep.includes('AUTOMATION_DAYS_AHEAD'), 'the sweep no longer slides seven days ahead');
ok(dailySweep.includes('jambWeekForDate(today)'), 'the sweep reads the week containing today');
ok(dailySweep.includes('const weekStart = today > week.weekStart ? today : week.weekStart;'), 'the sweep starts no earlier than today inside the week');
ok(dailySweep.includes('for (let date = weekStart; date <= week.weekLast; date = addDaysYmd(date, 1))'), 'the sweep stops at the week\'s Saturday');
ok(dailySweep.includes("where('date', '>', today)"), 'the sweep looks ahead for mocks the week no longer covers');
ok(dailySweep.includes("weekdayOfYmd(strayDate) === 'Sunday'"), 'a coming Sunday is outside the writable window');
ok(dailySweep.includes("strayDate > week.weekEnd"), 'days beyond the week\'s Sunday are outside it too');
ok(dailySweep.includes("md.automated === true || String(md.questionSource || '') === 'automation'"), 'only the automation\'s own mocks are cleaned up');
ok(dailySweep.includes("!['draft', 'scheduled'].includes(String(md.status || ''))"), 'live or closed mocks are never touched');
ok(dailySweep.includes("status: 'cancelled', updatedAt"), 'stray mocks are cancelled, not deleted');
ok(dailySweep.includes('restCancelled'), 'the sweep reports what it stood down');
ok(dailySweep.includes('The weekly rest cleanup could not run'), 'a failed cleanup is reported, never silent');

// ---- 4. the student calendar and day view gate on the cycles ----
ok(studentRoutes.includes('import { addDaysYmd, buildCycleGrid, cycleForDate, DEFAULT_AUTOMATION_SETTINGS, jambWeekForDate, normalizeAutomationSettings, weekdayOfYmd }'), 'the student routes import the week and weekday helpers');
ok(studentRoutes.includes('async function activeCycleLastFor'), 'the cycle gate reads the anchor');
ok(studentRoutes.includes('cycleAnchorCache && Date.now() - cycleAnchorCache.at < 300_000'), 'the anchor is cached briefly, not per tap');
ok(studentRoutes.includes("activeCycleLast = addDaysYmd(anchor, cycleForDate(anchor, today).cycleIndex * 14 + 13);"), 'the running cycle\'s last day comes from the anchor math');
ok(studentRoutes.includes("if (activeCycleLast && key > activeCycleLast && examMatchesProgramme(rowExamType, 'waec_neco')) continue;"), 'WAEC/NECO rows beyond the running cycle never reach the calendar');
ok(studentRoutes.includes("if (key > jambWeek.weekEnd && examMatchesProgramme(rowExamType, 'jamb')) continue;"), 'JAMB rows beyond the running week never reach the calendar');
ok(studentRoutes.includes("if (key >= today && weekdayOfYmd(key) === 'Sunday' && examMatchesProgramme(rowExamType, 'jamb')) continue;"), 'a coming Sunday carries no JAMB row');
ok(studentRoutes.includes('const jambWeekEnd = past ? \'\' : jambWeekForDate(today).weekEnd;'), 'the day view gates upcoming days on the week\'s Sunday');
ok(studentRoutes.includes("past ? allMocks : allMocks.filter((mm) => {"), 'past days keep whatever they carried');

// ---- 5. the TOS console mirrors the rules ----
ok(consoleMocks.includes("const pickedIsJamb = /^jamb$/i.test(String(examPick || ''));"), 'the console knows when JAMB is picked');
ok(consoleMocks.includes('const jambWeek = useMemo(() => (pickedIsJamb ? jambWeekForDate(today) : null)'), 'the console reads the running week');
ok(consoleMocks.includes("const visible = ridesCycle ? inCycle : !jambCut || String(c.date) <= jambCut;"), 'days beyond the running week stay quiet in the console calendar');
ok(consoleMocks.includes("pickedIsJamb && String(c.date) >= today && weekdayOfYmd(String(c.date)) === 'Sunday'"), 'coming Sundays say Rest in the console calendar');
ok(consoleMocks.includes("This week · ${dayShort(jambWeek.weekStart)}"), 'the console names this week and when the next begins');
ok(consoleMocks.includes("pickedIsJamb && d >= today && weekdayOfYmd(d) === 'Sunday'"), 'the upcoming list marks JAMB Sundays as rest days');
ok(consoleMocks.includes("pickedIsJamb && jambWeek ? jambWeek.weekEnd : null"), 'the upcoming list stops at the week\'s Sunday');
ok(consoleMocks.includes("!(pickedIsJamb && weekdayOfYmd(today) === 'Sunday')"), 'the missing-mock alarm stays off on a JAMB Sunday');
ok(consoleMocks.includes("Sunday is a rest day for JAMB"), 'a JAMB Sunday reads as rest, not an alarm');
ok(consoleMocks.includes("JAMB · every day</p>"), 'the JAMB automation card survives');
ok(consoleMocks.includes("a weekly cycle, Monday to Saturday, Sunday rests"), 'the card explains the weekly rule');

// ---- 6. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1016;'), 'the chain horizon records batch 971');
ok(read('src/components/tos/batch309.test.ts').includes('beyond 995'), 'the chain guard rides the new horizon');
ok(read('src/components/tos/batch970.test.ts').includes("NEWEST = 1016"), 'the previous batch rides the new horizon');
ok(existsSync('src/components/tos/batch969.test.ts'), 'the batch 969 test file exists');

console.log(`batch971: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
console.log('batch971: checks complete');
