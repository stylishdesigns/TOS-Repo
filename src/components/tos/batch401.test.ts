// Batch 401: mock schedules become editable settings, one block per
// programme family. The five hardcoded rules move into Firestore data on
// mockSettings/global (inside each programme block): mocks per day, when
// attempts open, when the window closes, the timer (Duration, already
// editable), and when results release (hour plus same-day or next-day).
// Scheduling freezes the programme's schedule onto the mock, so a scheduled
// mock keeps its own window even if the settings change later. The student
// start route enforces the window server-side, the release sweep runs
// hourly and releases each mock when its own results time passes, and the
// TOS settings screen carries the fields per programme. Batches 400-500
// belong to this workstream; the sequential chain stays at its own horizon.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const pass: string[] = [];
const fails: string[] = [];
function ok(label: string, cond: boolean): void {
  (cond ? pass : fails).push(label);
}

const mr = readFileSync('src/server/mockRoutes.ts', 'utf8');
const sm = readFileSync('src/server/studentMockRoutes.ts', 'utf8');
const rl = readFileSync('src/server/mockRelease.ts', 'utf8');
const tm = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');
const fn = readFileSync('functions/src/index.ts', 'utf8');
const st = readFileSync('src/components/student-portal/tabs/StudentMockTab.tsx', 'utf8');

// 1. The settings shape: a schedule block per programme, defaults in data.
ok('the MockSchedule interface exists', mr.includes('export interface MockSchedule'));
ok('the interface carries every field', ['mocksPerDay', 'windowStartHourLagos', 'windowStartMinuteLagos', 'windowEndHourLagos', 'windowEndMinuteLagos', 'resultsHourLagos', 'resultsMinuteLagos', 'resultsNextDay'].every((k) => mr.includes(k)));
ok('the defaults live in Firestore-shaped data, not logic', mr.includes('const DEFAULT_SCHEDULE'));
ok('the default window closes at 22:00', mr.includes('windowEndHourLagos: 22'));
ok('the default results day is next morning', mr.includes('resultsNextDay: true'));
ok('the default is one mock per day', mr.includes('mocksPerDay: 1'));
ok('the JAMB block carries a schedule', /jamb: \{ durationMinutes: 120[^\n]*schedule: \{ \.\.\.DEFAULT_SCHEDULE \} \}/.test(mr));
ok('the WAEC/NECO block carries a schedule', /waecNeco: \{ durationMinutes: 90[^\n]*schedule: \{ \.\.\.DEFAULT_SCHEDULE \} \}/.test(mr));

// 2. Reading and writing the settings.
ok('stored docs fall back to the legacy global times', mr.includes('legacyHour') && mr.includes('legacyMinute'));
ok('readSettings sanitises stored schedules', mr.includes('scheduleFromStored(rawJamb.schedule, legacyHour, legacyMinute)') && mr.includes('scheduleFromStored(rawWaecNeco.schedule, legacyHour, legacyMinute)'));
ok('the validator bounds mocks per day', mr.includes('`${label} mocks per day`'));
ok('the validator rejects a window that closes before it opens', mr.includes('the attempt window must end after it starts'));
ok('the validator demands a real yes-or-no on the results day', mr.includes('results next day must be yes or no'));
ok('the JAMB settings body carries a schedule', mr.includes("validateSchedule(jamb.schedule, 'JAMB')"));
ok('the WAEC/NECO settings body carries a schedule', mr.includes("validateSchedule(waecNeco.schedule, 'WAEC/NECO')"));
ok('single-paper exams run the WAEC/NECO block', /programmeScheduleKey[\s\S]{0,200}isSinglePaperExam[\s\S]{0,120}waecNeco/.test(mr));
ok('scheduleOf picks the programme block', mr.includes('export function scheduleOf(settings: MockSettings, examType: string)'));
ok('Lagos instants stay the UTC+1 math', mr.includes('(hour - 1) * 3600_000'));

// 3. Freeze: a scheduled mock keeps its own schedule.
ok('scheduling freezes the programme schedule onto the mock', mr.includes("const schedule = scheduleOf(settings, String(mock.examType || ''))") && mr.includes('schedule,'));
ok('the freeze comment explains the rule', mr.includes('freezes with the paper'));

// 4. Student side: the window is enforced on the server.
ok('the start route reads the frozen schedule first', sm.includes('scheduleFromStored(mock.schedule, settings.releaseHourLagos, settings.releaseMinuteLagos)'));
ok('a start before the window is refused with the opening time', sm.includes('Come back then'));
ok('a start that no longer fits the window is refused with the closing time', sm.includes('so a full attempt no longer fits'));
ok('the window never runs past midnight', sm.includes('Math.min(lagosInstantMs(today, sched.windowEndHourLagos, sched.windowEndMinuteLagos), lagosDayEndMs(today))'));
ok('the attempt copies the programme results time', sm.includes('sched.resultsNextDay ? 1 : 0'));
ok('the status route opens only inside the window', sm.includes('openNow && now >= windowStart && now + durationMs <= windowEnd'));
ok('the open-before-window state exists', sm.includes('its window has not opened yet'));
ok('the status body carries the window for the phone', sm.includes('opensAt:') && sm.includes('windowEndsAt:'));
ok('past days read the mock schedule for results', sm.includes('scheduleFromStored(m?.schedule'));
ok('the finished-attempt message uses the real results time', sm.includes('Results arrive at ${lagosClockFromIso(relMs)}.'));
ok('the hardcoded 6:00 am message is gone', !sm.includes('Results arrive at 6:00 am.'));
ok('the open announcement waits for the real open', sm.includes("state === 'open' && canStart && todayMock"));
ok('the week strip carries the schedule through', sm.includes('schedule: (m as any).schedule || null'));

// 5. Release: per-programme results times, hourly sweep.
ok('the sweep includes today for same-day results', rl.includes(".where('date', '<=', today)"));
ok('the sweep filters candidates by their own results time', rl.includes('if (Date.now() >= dueAt) due.push(r)'));
ok('the manual release respects the programme results time', rl.includes('Nothing to release yet.'));
ok('the old morning-after-only rule is gone', !rl.includes('Results release the morning after the mock, not earlier.'));
ok('the frozen schedule answers before settings', rl.includes('scheduleFromStored(mock.schedule, 6, 0)'));

// 6. The scheduler fires hourly.
ok('the cloud sweep runs hourly', fn.includes("schedule: '0 * * * *'"));
ok('the hourly comment explains why', fn.includes('hourly, not once at 06:00 Lagos'));

// 7. The TOS settings screen carries the fields.
ok('the JAMB block shows mocks per day', tm.includes("'Mocks per day', 'jamb.schedule.mocksPerDay'"));
ok('the WAEC/NECO block shows mocks per day', tm.includes("'Mocks per day', 'waecNeco.schedule.mocksPerDay'"));
ok('both blocks show the window and results fields', ["'Attempts open at (hour)', 'jamb.schedule.windowStartHourLagos'", "'Window closes at (hour)', 'jamb.schedule.windowEndHourLagos'", "'Results release at (hour)', 'jamb.schedule.resultsHourLagos'", "'Attempts open at (hour)', 'waecNeco.schedule.windowStartHourLagos'", "'Window closes at (hour)', 'waecNeco.schedule.windowEndHourLagos'", "'Results release at (hour)', 'waecNeco.schedule.resultsHourLagos'"].every((k) => tm.includes(k)));
ok('the results day is a dropdown, not a free box', tm.includes('<option value="next">The morning after</option>') && tm.includes('<option value="same">Same day</option>'));
ok('the setter reaches three-level paths', tm.includes('schedule paths go three deep'));
ok('the save body carries both schedules', tm.includes('scheduleBody(s.jamb)') && tm.includes('scheduleBody(s.waecNeco)'));
ok('the legacy fields are labelled as the fallback', tm.includes("'Fallback results hour (Lagos)'"));
ok('the stale 6:00 am copy is gone from the console', !tm.includes('Results release automatically at 6:00 a.m. Lagos'));

// 8. The student phone copy follows the programme.
ok('the phone shows when the mock opens', st.includes('Opens at {fmtClock(status.opensAt)}'));
ok('the phone no longer promises tomorrow', !st.includes('Results drop tomorrow at'));
ok('the closed copy names the window, not midnight', st.includes('The window closes at {fmtClock(status.windowEndsAt)}'));

// 9. Chain guards: the 400s belong here, the sequential chain stays below.
ok('no batch number beyond 401 exists yet', !Array.from({ length: 24 }, (_, i) => 402 + i).some((n) => {
  const f = join('src/components/tos', `batch${n}.test.ts`);
  return existsSync(f) && readFileSync(f, 'utf8').includes(`batch${n}`);
}));
ok('batch401 is the newest chain file', existsSync('src/components/tos/batch401.test.ts') && !existsSync('src/components/tos/batch402.test.ts'));
ok('the sequential ceiling scans cover the 402+ band too', readFileSync('src/components/tos/batch262.test.ts', 'utf8').includes('Batch\\s*40[2-9]') && readFileSync('src/components/tos/batch265.test.ts', 'utf8').includes('Batch\\s*40[2-9]') && readFileSync('src/components/tos/batch275.test.ts', 'utf8').includes('Batch\\s*40[2-9]'));

if (fails.length) { console.error(`batch401: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch401: ${pass.length} passed`);
