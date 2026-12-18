// Batch 927: the student mock calendar. The day strip's calendar opens the
// exam timetable as a taller bottom-sheet splash: a small dot under every
// date that holds a mock, one dot per exam programme the student is
// registered in; tapping a marked day selects it and a card under the grid
// lists that day's mocks, one row per programme with its closing time and
// the student's own registered subjects (never the full TOS admin list);
// exams have no start time, only a closing time. A month with no mocks
// opens with no dots and a quiet note. The floating round calendar button
// is gone. Reads only; nothing here writes.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const studentRoutes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const studentTab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');

const rStart = studentRoutes.indexOf('// Batch 927: the mock calendar the day strip opens.');
const rEnd = studentRoutes.indexOf("app.get('/api/student/mock/username/check'", rStart);
const routeText = studentRoutes.slice(rStart, rEnd);

// 1. The server: the calendar route answers days for the student's own programmes.
ok(studentRoutes.includes("app.get('/api/student/mock/calendar-days'"), 'the mock calendar route exists');
ok(routeText.includes('const ctx = await requireStudent(req);'), 'the route answers only a signed-in student');
ok(routeText.includes(".where('date', '>=', from)") && routeText.includes(".where('date', '<=', to)"), 'the month is one bounded date-range query');
ok(routeText.includes("['cancelled', 'void', 'draft', 'archived'].includes(String(m.status))"), 'cancelled, void, draft and archived mocks never dot the calendar');
ok(routeText.includes('ctx.mockGate && !ctx.mockGate(String(m.examType || \'\'))'), 'the facility gate still scopes what a student sees');
ok(routeText.includes("examMatchesProgramme(String(m.examType || ''), name) || examMatchesProgramme(name, String(m.examType || ''))"), 'the run sits under the programme it matches');
ok(routeText.includes('if (!hit) continue;'), 'a mock outside the student programmes dots nothing');
ok(routeText.includes("label: String(hit.programmeName || hit.programmeId || '').trim()"), 'the row carries the name the student knows');
ok(routeText.includes('closes: { hour: Number(sched.windowEndHourLagos), minute: Number(sched.windowEndMinuteLagos) }'), 'each row carries the closing time');
ok(!routeText.includes('startHour'), 'the row carries no start time, only a closing time');
ok(routeText.includes('subjects: daySubjects,'), 'batch 936: the row carries the FULL subject combination for the day');
ok(routeText.includes('yours: daySubjects.filter'), 'the row also marks which of them are the student\'s own registered subjects');
ok(routeText.includes('for (const d of mockDatesOf(m))'), 'a multi-day run dots every day it covers');
ok(routeText.includes('.some((r) => r.examType === rowExamType)'), 'the same programme never dots a day twice (batch 947: the dedupe reads the hoisted exam type, not the not-yet-built row)');
ok(routeText.includes('if (dateAddDays(from, 61) < to) to = dateAddDays(from, 61);'), 'the window stays inside the 62-day reach');
ok(routeText.includes('const cacheKey = `cal:${ctx.caller.uid}:${from}:${to}`'), 'repeat opens read the cached month');
ok(routeText.includes('statusCache.set(cacheKey, { at: Date.now(), body: payload })'), 'the fetched month fills the cache');
ok(routeText.includes('programmes: (Array.isArray(ctx.programmes) ? (ctx.programmes as any[]) : []).map((p) => String(p.programmeName'), 'the answer names the student programmes');
ok(!studentRoutes.includes('buildStudentTimetable'), 'the batch 925 run-timetable builder is gone');
ok(!studentRoutes.includes('const timetable = await buildStudentTimetable(ctx, qProg, today, settings);'), 'the status response no longer rides the run timetable');

// 2. The client: the day strip's calendar is the timetable.
ok(studentTab.includes('const MockTimetableCalendar'), 'the timetable calendar component exists');
ok(!studentTab.includes('TimetableButton'), 'the floating round calendar button is gone');
ok(!studentTab.includes('TimetableSheet'), 'the run-timetable popup is gone');
ok(!studentTab.includes('tt-arc'), 'the curved programme label is gone with the button');
ok(!studentTab.includes('const ttLabel'), 'the button label helper is gone');
ok(studentTab.includes('const ttClock'), 'the closing time still formats as a 12-hour clock');
ok(studentTab.includes('>Mock timetable</p>'), 'the sheet opens on the Mock timetable header');
ok(studentTab.includes('max-h-[88vh] overflow-y-auto'), 'the splash is a taller bottom sheet');
ok(studentTab.includes('CAL_DOT_COLOURS'), 'the dots carry their own colour palette');
ok(studentTab.includes('const i = programmes.indexOf(label);'), 'one dot per registered programme, coloured by it');
ok(studentTab.includes("dotColour(r.label) }} />"), 'the dots sit under the date number');
ok(studentTab.includes('(days[d] || []).length > 0 ? setPicked(d) : onPickDay(d)'), 'a marked day selects, an unmarked day jumps plain');
ok(studentTab.includes('closes {ttClock(r.closes.hour, r.closes.minute)}'), 'the day card names the closing time');
ok(studentTab.includes("{(r.yours || []).join(', ') || 'None of your subjects that day'}"), 'the day card lists the student own subjects for the day');
ok(studentTab.includes('onClick={() => onJump(picked, r.label)}'), 'tapping a row jumps to that day and programme');
ok(studentTab.includes('No mocks on the calendar yet.'), 'a month with no mocks opens on a quiet note');
ok(studentTab.includes('aria-label="Earlier month"') && studentTab.includes('aria-label="Later month"'), 'the month nav walks every month, not a 62-day strip');
ok(studentTab.includes("background: 'var(--brand, #EA580C)'"), 'the selected day fills with the facility brand');
ok(!studentTab.includes('MockCalendarSheet'), 'the retired plain picker sheet is gone');

// 3. The wiring: open, load, jump.
ok(studentTab.includes('onClick={() => { setDayCalOpen(true); openCalMonth(); }}'), 'the strip calendar opens the timetable for the month on view');
ok(studentTab.includes('api(`/api/student/mock/calendar-days?start=${start}&end=${end}`)'), 'each month fetches its own days');
ok(studentTab.includes('calCacheRef.current.get(key)'), 'the loaded month is cached in the session');
ok(studentTab.includes('month={calMonth || calMonthOf(selectedDate)}'), 'the sheet opens on the month the day view sits in');
ok(studentTab.includes('programmes={progOptions.map((p) => p.name)}'), 'the dots cover the student own exam programmes');
ok(studentTab.includes('if (prog && prog !== activeProg) setProgName(prog);'), 'a row jump scopes the day view to that programme');
ok(studentTab.includes('const calMonthOf = (ymd: string)'), 'the month helper derives from the day on view');

// 4. Nothing here refreshes itself, and the route reads only.
const calBlock = studentTab.slice(studentTab.indexOf('Batch 927: the exam timetable calendar'), studentTab.indexOf('export const StudentMockTab'));
ok(calBlock.length > 500 && !calBlock.includes('setInterval'), 'the calendar never refreshes itself');
ok(routeText.includes('// nothing here writes.'), 'the route reads only');

// 5. Chain placement.
ok(!existsSync(join(root, 'src/components/tos/batch952.test.ts')), 'no batch 952 yet');

console.log(`batch927: ${pass} checks passed`);
if (fails.length) { console.error(fails.map((f) => `FAILED: ${f}`).join('\n')); process.exit(1); }
