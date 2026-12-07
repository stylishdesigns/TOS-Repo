/**
 * Planner-reminder push sender, fired by its Google Cloud twin's scheduler every 10 minutes.
 *
 * Sends every due, not-yet-sent job in the server-only `pushQueue`
 * collection (one job per saved planner reminder) to that member's
 * registered devices, using the same VAPID keys the browser used to
 * subscribe. Devices that answer 404/410 are cleaned out of pushTokens.
 *
 * Safe to re-run: sent jobs are stamped with a timestamp, and a job that
 * keeps failing is given up on after 3 attempts.
 *
 * Note: Netlify only fires scheduled functions from the site's production
 * deploy, so this becomes automatic once this branch reaches main. Until
 * then POST /api/push/send-due (staff token) does the same work, and the
 * sweep no-ops with a clear reason until WEB_PUSH_PRIVATE_KEY is set in
 * Netlify's environment variables.
 */
import { runPushSweep } from '../../src/server/pushSender';
import { runAnnouncementSweep } from '../../src/server/announcementRoutes';
import { runCheckInReminderSweep } from '../../src/server/checkInReminders';
import { runSeatDaysSweep } from '../../src/server/seatDaysSweep';

export default async () => {
  const result = await runPushSweep({ limit: 20 });
  // Scheduled broadcasts (compose page, "Schedule" mode) ride the same
  // 10-minute cadence: due ones deliver here, minutes after their moment.
  const announcements = await runAnnouncementSweep({ limit: 10 });
  // Check-in reminders ride the same cadence: on open days, once the
  // facility's check-in time passes, students who have not checked in get
  // one in-app notification and one push.
  const checkins = await runCheckInReminderSweep();
  // Seat-days ride the same cadence: seats whose 30 (or trial 14) days ran out
  // lock themselves, and admins get a reminder at 7, 3 and 1 days left.
  const seatdays = await runSeatDaysSweep();
  console.log('[push-sender]', JSON.stringify(result), '[announcements]', JSON.stringify(announcements), '[checkin-reminders]', JSON.stringify(checkins), '[seat-days]', JSON.stringify(seatdays));
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};

// Batch 193: the Netlify schedule is retired. The same sweep runs as a Google
// Cloud Function twin (functions/src/index.ts), which fires on its own from
// Cloud Scheduler, so nothing on Netlify needs to run it anymore.
