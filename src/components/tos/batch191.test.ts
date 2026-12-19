import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (msg: string, cond: boolean) => (cond ? passed : failed).push(msg);
const tm = readFileSync('src/components/academics/TimetableManager.tsx', 'utf8');
const st = readFileSync('src/components/tutor-portal/tabs/ScheduleTab.tsx', 'utf8');
const pp = readFileSync('src/components/student-portal/PushPrompt.tsx', 'utf8');
const nr = readFileSync('src/server/notificationRoutes.ts', 'utf8');
const ac = readFileSync('src/context/AppContext.tsx', 'utf8');
const guard = readFileSync('src/lib/stepTimeout.ts', 'utf8');
const pkg = readFileSync('package.json', 'utf8');
const b190 = readFileSync('src/components/tos/batch190.test.ts', 'utf8');
const toml = readFileSync('netlify.toml', 'utf8');

// The stall guard itself.
ok('the step-timeout guard exists and names the stalled step',
  guard.includes('export function withStepTimeout') && guard.includes('class StepTimeoutError') && guard.includes('ms = 12000'));

// 1. Modify gating: the tutor's verdict takes the button away until it is handled.
ok('Modify is hidden while the tutor has postponed, requested a reschedule, or rejected the class',
  tm.includes("sess.status !== 'postponed' && sess.status !== 'reschedule_requested' && sess.status !== 'rejected'"));
ok('only those three verdicts hide Modify (no other gating was narrowed)',
  tm.split("sess.status !== 'postponed' && sess.status !== 'reschedule_requested' && sess.status !== 'rejected'").length === 2);

// 2. Hover contrast fix on Modify.
ok('the Modify button no longer paints invisible white-on-white on hover',
  tm.includes('hover:bg-[#0F172A] hover:border-[#0F172A] hover:text-white') && !tm.includes('hover:brightness-110 hover:text-white'));

// 3. Accept action in the View dialog.
ok("the tutor's postponement or rejection can be accepted from the View dialog",
  tm.includes('handleAcceptDecision') && tm.includes('Accepting puts the class back in front of the tutor for consent'));
ok('accepting returns the class to pending consent so the Modify button returns',
  tm.includes("status: 'pending_tutor_consent', postponedNote: undefined, cancellationReason: undefined, rejectionReason: undefined"));
ok('accepting wakes the assigned tutor to review the class again',
  tm.includes("notifySchedule('reinstated', sess.id, { reason: 'Please review this class again.' })"));

// 4. Stall guard wired into every timetable action.
// Realigned in batch 290: the save now carries the None-tutor branch
// (tutor picked keeps consent, None goes active) inside the same guard.
ok('saving and reinstating run under the stall guard',
  tm.includes("withStepTimeout(\n          updateTimetableSlot(editingSession.id, formData.tutorName ? slotBase : { ...slotBase, status: 'active' }),\n          'Saving the class'\n        )")
  && tm.includes("'Saving the postponement'")
  && tm.includes("'Putting the class back on'"));
ok('approve and decline in the View dialog run under the stall guard',
  tm.includes('withStepTimeout(approveTimetableReschedule(sess)') && tm.includes('withStepTimeout(declineTimetableReschedule(sess)'));
ok('deleting a class cannot hang the dialog',
  tm.includes("withStepTimeout(deleteTimetableSlot(showDeleteConfirm), 'Deleting the class')"));
ok('the tutor portal schedule actions run under the stall guard',
  st.includes('withStepTimeout(consentToTimetableSlot(')
  && st.includes("'Sending the postponement request'")
  && st.includes("'Sending your decline'")
  && st.includes("'Attaching the material'")
  && st.includes("'Removing the material'"));

// 5. The tutor push ask: per session, and a blocked explainer.
ok('staff devices are asked for notifications every session, not once forever',
  pp.includes("window.sessionStorage.getItem(dismissKey) === '1'"));
ok('a browser with notifications blocked gets an explainer, not silence',
  pp.includes('blocked') && pp.includes('Notifications are turned off in this browser.'));
ok('students keep the once-only banner rule', pp.includes("localStorage.getItem(dismissKey) === '1'"));

// 6. The schedule alert says why nobody was reached.
ok('the schedule alert response reports why nobody was reached',
  nr.includes('let deadEnd: string | null = null;')
  && nr.includes('notified: uids.length, ...(deadEnd ? { deadEnd } : {})'));
ok('the two dead ends are named: no matched tutor and unresolvable login',
  nr.includes("'no tutor account matched this class'")
  && nr.includes("the tutor's login could not be resolved (no email linked on the tutor profile)"));
ok('the admin sees a toast when the alert could not reach the tutor',
  ac.includes("'Saved, but the alert could not be delivered'") && ac.includes('res.deadEnd'));

// Regression anchors: the batch 190 cutover stays untouched.
ok('the /api and /proposal proxies to the tosApi Cloud Run URL stay intact',
  toml.includes('from = "/api/*"') && toml.includes('to = "https://tosapi-a5hewjbziq-uc.a.run.app/api/:splat"')
  && toml.includes('from = "/proposal/*"'));

console.log(`batch191: ${passed.length} passed, ${failed.length} failed`);
if (failed.length) { failed.forEach((f) => console.log('FAIL: ' + f)); process.exit(1); }
