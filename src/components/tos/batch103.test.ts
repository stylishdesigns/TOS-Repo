/**
 * Batch 103: the tutor's weekly schedule view flips weeks, so a class
 * repeated for every <weekday> of the month shows on every one of its dates
 * (the old view was locked to the current week), and the calendar planners
 * keep carrying every repeated day.
 */
import { mondayOf, weekRangeFromOffset, slotsToActivities } from '../../lib/planner';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');
const scheduleTab = read('src/components/tutor-portal/tabs/ScheduleTab.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// Tuesday 1 Dec 2026: the week that holds it starts Monday 30 Nov.
const tues = new Date(2026, 11, 1);
const key = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
ok('mondayOf rolls a Tuesday back to its Monday', mondayOf(tues).getDay() === 1);
ok('mondayOf keeps local date parts', key(mondayOf(tues)) === '2026-11-30');

// The repeat checkbox writes one class per occurrence of the weekday in the
// month (December 2026 Mondays: 7, 14, 21, 28). The current week (offset 0)
// holds none of them; flipping forward one week per Monday must reach each.
const mondays = ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'];
const inRange = (dateStr: string, range: { monday: Date; sunday: Date }) => {
  const d = new Date(dateStr + 'T00:00:00');
  return d >= range.monday && d <= range.sunday;
};
ok('this week holds none of the December Mondays', !mondays.some((m) => inRange(m, weekRangeFromOffset(tues, 0))));
ok('next week holds the first repeated Monday', inRange('2026-12-07', weekRangeFromOffset(tues, 1)));
ok('every repeated Monday lands in its own week', mondays.every((m, i) => inRange(m, weekRangeFromOffset(tues, i + 1))));
ok('repeated Mondays never share one week', mondays.every((m) => mondays.filter((n) => inRange(n, weekRangeFromOffset(new Date(m + 'T00:00:00'), 0))).length === 1));

// The planners read every dated slot, so the admin Calendar Planner and the
// tutor's own planner show all four Mondays whatever the week.
const repeated = mondays.map((date, i) => ({
  id: `tt-${i}`, date, startTime: '09:00', endTime: '11:00', subject: 'Maths', status: 'pending_tutor_consent',
})) as any[];
const acts = slotsToActivities(repeated);
ok('planner carries one activity per repeated Monday', acts.length === 4 && acts.every((a, i) => a.date === mondays[i]));
ok('planner activity keeps the class time and kind', acts[0].time === '09:00' && acts[0].kind === 'class');

// The ScheduleTab itself: week navigation wired in, current-week lock gone.
ok('tutor schedule flips weeks', scheduleTab.includes('weekRangeFromOffset') && scheduleTab.includes('setWeekOffset'));
ok('current-week-only lock is gone', !scheduleTab.includes('CURRENT WEEK') && !scheduleTab.includes('currentWeekRange'));
ok('week filter reads the selected week', scheduleTab.includes('weekRange.monday') && scheduleTab.includes('weekRange.sunday'));

console.log(`batch 103: ${passed} checks pass`);
