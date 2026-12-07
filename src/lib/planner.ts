import { TimetableSlot, PlannerActivity } from '../types';

// Timetable periods become the first-class activities on the academic
// schedule planner: one entry per slot on its own date. Reminders members
// add arrive separately as PlannerActivity values from AppContext.
export function slotsToActivities(slots: TimetableSlot[]): PlannerActivity[] {
  // Batch 194: the day-planner dropdown shows the class's details, so each
  // activity carries the slot's tutor, end time, topic, room and programme.
  const rangeEnd = (slot: TimetableSlot): string =>
    (slot.endTime || (slot.time || '').split('-')[1]?.trim() || '').trim();
  return slots.map((slot) => ({
    id: slot.id,
    date: slot.date,
    time: (slot.startTime || (slot.time || '').split('-')[0]?.trim() || '').trim(),
    title: slot.subject,
    kind: 'class' as const,
    endTime: rangeEnd(slot),
    topic: (slot.topic || '').trim(),
    tutorName: (slot.tutorName || '').trim(),
    room: (slot.room || '').trim(),
    programmeName: (slot.programmeName || '').trim(),
  }));
}

// Weekday name for a YYYY-MM-DD string, parsed as a LOCAL calendar date (not
// UTC midnight), so the weekday always matches the date the user picked.
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export const dayNameFromDate = (dateStr?: string): string => {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return '';
  return WEEKDAYS[new Date(parts[0], parts[1] - 1, parts[2]).getDay()];
};

// Local YYYY-MM-DD key for a Date. toISOString shifts at UTC midnight and can
// hand back yesterday's date in any timezone ahead of UTC (Lagos included).
export const localDateKey = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Monday 00:00 local that starts the week containing d (a Sunday rolls back
// six days, not into next week).
export const mondayOf = (d: Date): Date => {
  const monday = new Date(d);
  monday.setDate(d.getDate() + (d.getDay() === 0 ? -6 : 1 - d.getDay()));
  monday.setHours(0, 0, 0, 0);
  return monday;
};

// Week window for a schedule view: the Monday containing d shifted by
// weekOffset weeks, through that Sunday 23:59. A class repeated for every
// <weekday> of the month exists on each of those dates, so the week a tutor
// opens must carry exactly the classes dated inside it.
export const weekRangeFromOffset = (d: Date, weekOffset: number) => {
  const monday = mondayOf(d);
  monday.setDate(monday.getDate() + weekOffset * 7);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);
  return { monday, sunday };
};
