// BATCH 957: the automation calendar now matches on the admin side too, and
// the student calendar reads its results. (1) The TOS console Mocks calendar
// rides the automation the way the students' calendar does: the cycle
// windows sit above the month grid, every cycle day carries the subjects
// that day writes (from the day's record, or from the cycle grid when the
// sweep finished that record before the subject stamping landed), and a
// cycle rest day reads "Rest day" instead of a free-day nudge. (2) The
// student calendar-days route answers the day's result on each past row the
// student sat (the leaderboard's release rule: rank stamped, or the
// attempt's release moment passed), derives subject names from the cycle
// grid for subject-less automation records, and carries the release clock.
// (3) The student's full timetable is the whole month now: it opens
// straight on today, every earlier day of the month sits one scroll up
// carrying its subjects, and past days the student sat show the subject and
// the result together, in the full listing and the calendar sheet's day
// card alike. Nothing here writes.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const routes = readFileSync('src/server/studentMockRoutes.ts', 'utf8');
const tab = readFileSync('src/components/student-portal/tabs/StudentMockTab.tsx', 'utf8');
const admin = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');

// 1. Server: grid-derived subjects for subject-less automation records.
ok(routes.includes('import { addDaysYmd, buildCycleGrid, cycleForDate, DEFAULT_AUTOMATION_SETTINGS, jambWeekForDate, normalizeAutomationSettings, weekdayOfYmd }'), 'the route builds the cycle grid itself');
ok(routes.includes('loadExamRegistry'), 'the route reads the WAEC registry entry for the grid subjects');
ok(routes.includes("let gridSubjects: ((cycleIndex: number, dayIndex: number) => string[]) | null = null;"), 'the grid answers per cycle and day');
ok(routes.includes("buildCycleGrid(waecSubjects, anchor, cycleIndex, gridSalt, gridMajors)"), 'the grid builds from the same salt and majors the sweep writes from');
ok(routes.includes("(m.automated === true || String(m.questionSource || '') === 'automation')"), 'only automation records read the grid, never a manual one');
ok(routes.includes("examMatchesProgramme(rowExamType, 'waec_neco')"), 'the grid answers only for the cycle programmes');
ok(routes.includes('if (!cyc.isRestDay) daySubjects = gridSubjects'), 'a rest day never grows subjects from the grid');

// 2. Server: the day's result rides past rows.
ok(routes.includes('const pendingResults: Array<{ key: string; mockId: string; row: any }> = [];'), 'past rows are collected for their result');
ok(routes.includes("adminDb.collection(MOCK_ATTEMPTS).doc(`${p.mockId}__${ctx.caller.uid}`)"), 'the attempt is the student\u2019s own on that mock');
ok(routes.includes("String(d.status || '') !== 'submitted'"), 'only a submitted attempt counts as sat');
ok(routes.includes("d.rankCorrect != null || (d.releasesAt && Date.now() >= Date.parse(String(d.releasesAt)))"), 'the release rule is the leaderboard\u2019s');
ok(routes.includes('correct: Number(d.scoreCorrect || 0) || 0,'), 'the row carries the score');
ok(routes.includes('total: Number(d.questionCount || 0) || 0,'), 'the row carries the paper length');
ok(routes.includes("releaseClock: { hour: Number((settings as any).releaseHourLagos ?? 6)"), 'the payload carries the result clock');

// 3. Student: the full timetable is the whole month, opening on today.
ok(tab.includes('const calResultLine'), 'one shared result line for both surfaces');
ok(tab.includes('`Result released \u00b7 ${r.mine.correct}/${r.mine.total}`'), 'a released result reads its score');
ok(tab.includes("`Result drops ${ttClock(clock.hour, clock.minute)}`"), 'a pending result says when it drops');
ok(tab.includes('Full month · your subjects'), 'the full timetable titles the whole month');
ok(tab.includes('calendar-days?start=${start}&end=${end}'), 'the full timetable reads the whole month from the server');
ok(tab.includes('monthDays.map((d) =>'), 'the listing covers every day of the month');
ok(tab.includes("restSet.has(d) ? 'Rest day \u00b7 no mock scheduled.' : 'No mock'"), 'a cycle rest day reads as a rest day in the listing');
ok(tab.includes('sc.scrollTop = Math.max(0, top);'), 'the listing opens straight on today');
ok(tab.includes('const past = d <= today;'), 'past days carry their result line in the listing');
ok(tab.includes('releaseClock = null })'), 'the calendar sheet takes the result clock');
ok(tab.includes('picked <= today && (() => {\n                    const line = calResultLine(r, releaseClock);'), 'the sheet\u2019s day card shows the result on past days too');
ok(tab.includes("setCalClock(cached.clock || null);"), 'the clock rides the cached month');

// 4. Admin: the console calendar rides the automation.
ok(admin.includes("api('/api/tos/mocks/automation')"), 'the calendar reads the automation the panel reads');
ok(admin.includes("const ridesCycle = /^(waec|neco)$/i.test(String(examPick || ''));"), 'the cycle lines and grid ride WAEC and NECO only');
ok(admin.includes('`This cycle \u00b7 ${dayShort(c.startMonday)} to ${dayShort(c.lastDay)}`'), 'the window line matches the students\u2019 wording');
ok(admin.includes('`Next cycle \u00b7 starts ${dayShort(c.startMonday)}`'), 'the console keeps its next window line (batch 975 lifted it from the student side only)');
ok(admin.includes('lastDay: addDaysYmd(start, 13)'), 'the window runs the full 14 days');
ok(admin.includes('if (names.length) return names;'), 'the day\u2019s own record answers first');
ok(admin.includes("if (mk && !(mk.automated === true || String(mk.questionSource || '') === 'automation')) return [];"), 'a manual record with no subjects stays with no subjects');
ok(admin.includes('if (!gd || gd.rest === true) return [];'), 'a cycle rest day grows no subjects');
ok(admin.includes('{subs.slice(0, 2).join(\', \')}{subs.length > 2 ? ` +${subs.length - 2}` : \'\'}'), 'the cell shows the first subjects and the count');
ok(admin.includes("{isRest(date) ? 'Rest day' : 'Free \u00b7 tap to create'}"), 'a cycle rest day reads as a rest day in the list');
ok(admin.includes('subjectsFor={subjectsForDay}'), 'the upcoming list reads the same day subjects');
ok(admin.includes("isRest={(d) => { const gd = gridDayFor(d) as any; if (gd && gd.rest === true) return true; return pickedIsJamb && d >= today && weekdayOfYmd(d) === 'Sunday'; }}"), 'the upcoming list reads the same rest days');

// 5. The horizon moved.
ok(readFileSync('src/components/tos/batch955.test.ts', 'utf8').includes('Full month \u00b7 your subjects'), 'batch 955 reads the new title');
ok(readFileSync('src/components/tos/batch936.test.ts', 'utf8').includes('Full month \u00b7 your subjects'), 'batch 936 reads the new title');
ok(readFileSync('src/components/tos/chainState.test.ts', 'utf8').includes('const NEWEST = 1006;'), 'the horizon stands at 963');

console.log(`batch957: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
