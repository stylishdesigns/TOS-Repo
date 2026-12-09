/**
 * Batch 176 checks: timetable changes travel on time. An admin assigning or
 * editing a class notifies the assigned tutor (bell + device push) with no
 * refresh needed; the tutor's verdict (approve, a postponement request that
 * proposes a new date and time, reject) notifies the facility's admins; and
 * the admin's verdict on a postponement goes back to the tutor. The
 * postponement is now a request-and-confirm flow, not a silent move.
 * Run: npx tsx src/components/tos/batch176.test.ts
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

// --- Server: the schedule notification route ---
const nr = read('../../server/notificationRoutes.ts');
ok(nr.includes("'/api/schedule/notify'"), 'the schedule notify route exists');
ok(nr.includes('sendPushNow'), 'the route pushes to devices, not just the bell');
ok(nr.includes('TUTOR_DIRECTED'), 'tutor-directed events resolve the assigned tutor');
ok(nr.includes("collection('admins').where('centreId', '==', centreId)"), 'tutor verdicts wake the facility admins');
ok(nr.includes('audienceUid: uid'), 'each bell notification is addressed to one person');
ok(nr.includes("'postponed_request'"), 'the route knows the postponement-request event');
ok(nr.includes("'postpone_approved'"), 'the route knows the approval event');
ok(nr.includes("'rejected'"), 'the route knows the rejection event');
ok(nr.includes("'reinstated'"), 'the route knows the reinstated event');
ok(nr.includes('u !== caller.uid'), 'nobody is notified about their own action');

// --- Types: the rejected status and the proposal fields ---
const types = read('../../types.ts');
ok(types.includes("'rejected'"), 'a tutor can reject a class as its own status');
ok(types.includes('proposedDate?: string;'), 'the slot carries the proposed new date');
ok(types.includes('proposedTime?: string;'), 'the slot carries the proposed new time');
ok(types.includes("prevStatus?: TimetableSlot['status'];"), 'the slot remembers its status before a request');

// --- Context: notify hooks + the request-and-confirm actions ---
const ctx = read('../../context/AppContext.tsx');
ok(ctx.includes("notifySchedule('assigned', id)"), 'a new class wakes its assigned tutor');
ok(ctx.includes("notifySchedule('updated', id)"), 'an admin edit wakes the assigned tutor');
ok(ctx.includes("notifySchedule('accepted', id)"), 'a tutor approval wakes the admins');
ok(ctx.includes("notifySchedule('postponed_request', id"), 'a postponement request wakes the admins');
ok(ctx.includes("notifySchedule('rejected', id"), 'a rejection wakes the admins');
ok(ctx.includes("notifySchedule('postpone_approved', slot.id"), 'an approval verdict goes back to the tutor');
ok(ctx.includes("notifySchedule('postpone_declined', slot.id"), 'a decline verdict goes back to the tutor');
ok(ctx.includes("notifySchedule('admin_postponed', id"), 'an admin postponement wakes the tutor');
ok(ctx.includes('const requestTimetablePostponement'), 'the postponement request action exists');
ok(ctx.includes("status: 'reschedule_requested'"), 'a request parks the slot as reschedule_requested');
ok(ctx.includes('const rejectTimetableSlot'), 'the reject action exists');
ok(ctx.includes("status: 'rejected'"), 'a rejection marks the slot rejected');
ok(ctx.includes('const approveTimetableReschedule'), 'the admin approval action exists');
ok(ctx.includes('const declineTimetableReschedule'), 'the admin decline action exists');
ok(ctx.includes('createdIds.push(id)'), 'a month of repeats can send one tutor wake-up, not one per slot');

// --- Tutor schedule: propose the new time, reject with a reason ---
const sched = read('../tutor-portal/tabs/ScheduleTab.tsx');
ok(sched.includes('<BrandDatePicker value={proposedDate}'), 'the postponement form asks for the new date with the branded picker (batch 179 took the native inputs out)');
ok(sched.includes('options={TIME_OPTIONS}'), 'the postponement form asks for the new start and end times with branded dropdowns (batch 179)');
ok(sched.includes('Reject this class'), 'the tutor can reject a class');
// Batch 206: the Reschedule and Rejected pills are retired as filters; a
// requested move still reads as its own status on the card and sheet.
ok(!sched.includes("id: 'reschedule_requested', label: 'Reschedule'"), 'the Reschedule filter is retired (batch 206)');
ok(!sched.includes("id: 'rejected', label: 'Rejected'"), 'the Rejected filter is retired (batch 206)');
ok(sched.includes('requestTimetablePostponement(viewingSession.id'), 'the confirm button files the proposal');
ok(sched.includes('The facility confirms this proposed time before the class moves.'), 'the form says the admin confirms first');
ok(sched.includes("'Reschedule Requested'"), 'a requested move reads as its own status');

// --- Admin timetable: see the request, approve or decline ---
const tm = read('../academics/TimetableManager.tsx');
ok(tm.includes('Postponement requested'), 'the sheet shows the tutor proposal');
ok(tm.includes('approveTimetableReschedule(viewingSession)') || tm.includes('withStepTimeout(approveTimetableReschedule('), 'the sheet can approve the proposed time');
ok(tm.includes('declineTimetableReschedule(viewingSession)') || tm.includes('withStepTimeout(declineTimetableReschedule('), 'the sheet can decline the proposal');
ok(tm.includes("sess.status === 'reschedule_requested' ? 'bg-amber-600'"), 'requested moves get their own status colour');
ok(tm.includes("sess.status === 'rejected' ? 'bg-rose-600'"), 'rejections get their own status colour');
ok(tm.includes('viewingSession.rejectionReason'), 'the sheet shows why a tutor rejected a class');
ok(tm.includes("notifySchedule('reinstated', sess.id"), 'reinstating a class wakes the tutor');

// --- Chain ---
const pkg = read('../../../package.json');
ok(pkg.includes('npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
ok(pkg.includes('batch179.test.ts &&'), 'batch 179 no longer ends the chain (batch 180 rides after it)');

console.log(`batch176: ${passed} checks passed`);
