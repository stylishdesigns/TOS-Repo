/**
 * Batch 180 checks: a tutor homepage consent tap lands on the week actually
 * holding that class (bottom splash when two or more wait); the postponement
 * proposal form is fully app-branded (branded date picker, branded time
 * dropdowns, no native browser inputs); timetable updates reach the admin
 * bell; tutor matching never drops a tutor whose doc id is the uid; every
 * tutor-directed schedule event also emails the assigned tutor; and a failed
 * schedule notification is surfaced instead of swallowed.
 * Run: npx tsx src/components/tos/batch179.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

// --- Tutor homepage: the consent tap carries the class into its own week ---
const home = read('../tutor-portal/tabs/HomeTab.tsx');
ok(home.includes('openConsentClass'), 'the consent tap has one helper for the jump');
ok(home.includes('`class:${c.id}|${c.date}`'), 'the tapped class hands over its id and date as the schedule focus');
ok(home.includes('setConsentSplash(true)'), 'with two or more awaiting classes the tap opens the consent splash');
ok(home.includes('pendingClasses.length > 1'), 'the splash shows only when more than one class waits');
ok(home.includes('Tap a class to open its week on the schedule'), 'the splash tells the tutor what a tap does');
ok(home.includes('dayNameFromDate(c.date)'), 'splash rows name the class day and date');
ok(home.includes('useScrollLock(showSchedule || consentSplash)'), 'the splash locks the page scroll');

// --- ScheduleTab: the focus is consumed on the week the class lives in ---
const sched = read('../tutor-portal/tabs/ScheduleTab.tsx');
ok(sched.includes("initialSection.startsWith('class:')"), 'the classes tab recognises the consent hand-off focus');
ok(sched.includes('mondayOf(target)'), 'the week offset is measured between Mondays');
ok(sched.includes('setHighlightSlot(slotId)'), 'the tapped class flashes on arrival');
ok(sched.includes("ring-2 ring-amber-400 ring-offset-2"), 'the highlighted class carries a visible ring');
ok(!sched.includes('<input type="date"'), 'no native date input survives in the tutor schedule');
ok(!sched.includes('<input type="time"'), 'no native time input survives in the tutor schedule');
ok(sched.includes('<BrandDatePicker value={proposedDate}'), 'the proposed new date is the branded picker');
ok(sched.includes('options={TIME_OPTIONS}'), 'proposed start and end use the branded time dropdowns');
ok(sched.includes('placeholder="Select start"') && sched.includes('placeholder="Select end"'), 'both time dropdowns carry their own placeholder');

// --- Admin bell: timetable updates ride the same bell ---
const nav = read('../layout/TopNav.tsx');
ok(nav.includes("api('/api/tutor/notifications')"), 'the admin bell reads the notifications feed');
ok(nav.includes("kind: 'schedule'"), 'schedule notes merge into the bell list');
ok(nav.includes("section: 'timetable'"), 'tapping a schedule note opens the timetable');
ok(nav.includes("n.kind === 'schedule' || isSectionInList(adminAllowedSections, n.section)"), 'schedule notes are never dropped by the role filter');
ok(nav.includes('scheduleSeenKey'), 'schedule notes carry their own read position');
ok(nav.includes('CalendarClock'), 'schedule notes carry their own icon');
ok(nav.includes('timetable updates and channel messages'), 'the empty state names timetable updates');

// --- Server: matching never drops a tutor, and the tutor gets email ---
const nr = read('../../server/notificationRoutes.ts');
ok(!nr.includes('if (!uid) return false;'), 'a tutor doc whose doc id is the uid is never skipped');
ok(nr.includes('|| d.id'), 'the doc id stands in for an empty uid field');
ok(nr.includes('tutorEmails'), 'tutor-directed events collect the tutor email');
ok(nr.includes('emailProviderConfigured()'), 'email sends only when the mail provider is configured');
ok(nr.includes('sendEmail({'), 'the tutor email goes through the shared mailer');
ok(nr.includes('WRAP(title, body)'), 'the email uses the internal template wrapper');

// --- Client: a failed notification is surfaced, not swallowed ---
const ctx = read('../../context/AppContext.tsx');
ok(ctx.includes('Schedule alert not sent'), 'a failed schedule notification raises a toast');
ok(!/void api\('\/api\/schedule\/notify'[\s\S]*?catch\(\(\) => \{\}\);/.test(ctx), 'the fire-and-forget swallow is gone');

console.log(`batch180: ${passed} checks passed`);
