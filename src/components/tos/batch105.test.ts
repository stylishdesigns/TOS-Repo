/**
 * Batch 105: three approved fixes.
 * (1) Timetable consent expiry: a pending-consent slot whose period has
 *     already passed stops showing "Awaiting Consent" — it leaves the Pending
 *     bucket, shows a distinct "Not consented to" state (card chip, detail
 *     chip, its own Not Consented filter) and no consent actions.
 * (2) The tutor's next-pay flash opens a details popup (home card and the
 *     More tab's pay line): next pay date, cycle, pay day, last paid, overdue
 *     status.
 * (3) Study-material facility isolation: the listener never runs unfiltered,
 *     the hydrated cache and the local-merge keep only the active facility's
 *     documents, and sign-out clears the cache.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

const scheduleTab = read('src/components/tutor-portal/tabs/ScheduleTab.tsx');
const homeTab = read('src/components/tutor-portal/tabs/HomeTab.tsx');
const moreTab = read('src/components/tutor-portal/tabs/MoreTab.tsx');
const nextPayDetails = read('src/components/tutor-portal/tabs/NextPayDetails.tsx');
const appContext = read('src/context/AppContext.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// --- 1. Consent expiry ---
ok('ScheduleTab: a pending slot whose period passed reads as expired, not pending',
  scheduleTab.includes("const pendingClasses = myClasses.filter(c => c.status === 'pending_tutor_consent' && !consentExpired(c));"));
ok('ScheduleTab: the Pending status filter can no longer pull expired slots back in',
  scheduleTab.includes("!(s.status === 'pending_tutor_consent' && consentExpired(s))"));
// Batch 206: the Reschedule/Rejected/Not Consented pills are retired as
// filters; an expired slot still reads "Not consented to" on its chips and
// keeps the passed-period note, it just lives under All Classes.
ok('ScheduleTab: the Not Consented filter pill is retired (batch 206)',
  !scheduleTab.includes("{ id: 'expired_consent', label: 'Not Consented' }"));
ok('ScheduleTab: main card carries the Not consented to chip',
  scheduleTab.includes('>Not consented to</span>'));
ok('ScheduleTab: the detail status chip reads Not consented to for expired slots',
  scheduleTab.includes("consentExpired(viewingSession) ? 'Not consented to' : "));
ok('ScheduleTab: expired slots show the passed-period note instead of consent actions',
  scheduleTab.includes('This period has already passed without consent.'));
ok('ScheduleTab: the mandatory topic form is skipped for expired slots',
  scheduleTab.includes('!viewingSession.topic && !consentExpired(viewingSession)'));
ok('ScheduleTab: Add Material stays a live-pending action only',
  scheduleTab.includes("cls.status === 'pending_tutor_consent' && !consentExpired(cls) && ("));

// --- 2. Next-pay popup ---
ok('HomeTab: the pending-consent count no longer counts expired slots',
  homeTab.includes("const pendingCount = myClasses.filter(c => c.status === 'pending_tutor_consent' && !consentExpired(c)).length;"));
ok('NextPayDetails: the popup reads the pay setup and shows next pay, cycle, pay day, last paid and overdue state',
  nextPayDetails.includes('computeNextPayDate') &&
  nextPayDetails.includes('payDueStatus') &&
  nextPayDetails.includes('overdueDays') &&
  nextPayDetails.includes('formatPayInfo') &&
  nextPayDetails.includes('formatDateLong') &&
  nextPayDetails.includes("'Pay day'") &&
  nextPayDetails.includes("'Last paid'"));
ok('HomeTab: the next-pay card is the way in (batch 209: a tap opens the details splash)',
  homeTab.includes('>Next Pay</p>') &&
  homeTab.includes("formatDateLong(nextPay)") &&
  homeTab.includes('onClick={() => setNextPayOpen(true)}') &&
  homeTab.includes('<NextPayDetails open={nextPayOpen}'));
ok('MoreTab: the pay line no longer opens the popup; only the payment history shows there (batch 209 moved the splash to home)',
  !moreTab.includes('Tap for details') &&
  !moreTab.includes('NextPayDetails') &&
  moreTab.includes('Payment History'));

// --- 3. Study-material facility isolation ---
ok('AppContext: the study-materials listener never runs without the facility filter',
  appContext.includes("const unsubStudyMaterials = !activeCentreId ? null : onSnapshot(centreQuery('studyMaterials')"));
ok('AppContext: the hydrated cache only holds the active facility documents',
  appContext.includes("(m as any).centreId === centre);"));
ok('AppContext: a facility switch drops the previous facility materials immediately',
  appContext.includes('setStudyMaterials((prev) => prev.filter((m: any) => (m as any).centreId === activeCentreId));'));
ok('AppContext: locally-added materials can only merge into their own facility',
  appContext.includes("m.id.startsWith('mat-') && (m as any).centreId === activeCentreId)"));
ok('AppContext: signing out clears the materials cache',
  appContext.includes("['settings', 'cms', 'testimonials', 'attendanceSettings', 'studyMaterials'].forEach") &&
  appContext.includes('setStudyMaterials([]);'));

console.log(`batch 105: all checks pass (${passed})`);
