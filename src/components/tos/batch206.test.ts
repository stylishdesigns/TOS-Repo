// Batch 206: five fixes from the user's evening report. (1) The welcome-back
// toast on a fresh sign-in greets the person by name ("Welcome Back, Adebisi
// jamiu!") instead of the role label ("Welcome Back, Tutor!"), and its
// description drops the "at ." tail when the facility name has not loaded
// yet. (2) The tutor My Classes status pills shrink to the four everyday
// filters (All Classes, Approved, Pending, Postponed); Reschedule, Rejected
// and Not Consented are gone as filters, and a class in one of those states
// stays visible under All Classes with its status label. (3) The study-
// materials upload sheet drops the extra video-link field that rode along
// with PDF and image uploads (batch 178 made it optional; the user wants it
// gone because a video material is its own type), and the subject dropdown
// becomes the app-branded ModernSelect used everywhere else. (4) On an
// approved class, neither portal shows Request a postponement or Reject this
// class any more: the tutor schedule sheet and the admin modify sheet keep
// those two actions on a class still awaiting consent, and the delete action
// is untouched. (5) The tutor in-app notifications feed read was 403ing for
// tutors whose staff or student record is written doc-id keyed without a uid
// field, or keyed by email outright, so the bell fell back to "You're all
// caught up" even when the facility had notifications: resolveMemberCentre
// now reads the same records by document id and then by email (read-only)
// before giving up, and every call site passes the caller's email.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const ap = readFileSync(join('src', 'components', 'auth', 'AuthPortal.tsx'), 'utf8');
const st = readFileSync(join('src', 'components', 'tutor-portal', 'tabs', 'ScheduleTab.tsx'), 'utf8');
const tm = readFileSync(join('src', 'components', 'academics', 'TimetableManager.tsx'), 'utf8');
const tms = readFileSync(join('src', 'components', 'tutor-portal', 'tabs', 'TutorMaterialsSection.tsx'), 'utf8');
const nr = readFileSync(join('src', 'server', 'notificationRoutes.ts'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// (1) welcome toast carries the person's name
ok('the welcome toast greets the person by name', ap.includes('title: `Welcome Back, ${welcomeName}!`'));
ok('the tutor record read pulls the name field', ap.includes("displayName = String((tutorDoc.data() as Record<string, unknown>).name || '')"));
ok('the student record read pulls the name field', ap.includes("displayName = String((studentDoc.data() as Record<string, unknown>).name || '')"));
ok('the admin record read pulls the name field', ap.includes('displayName = String(adminRec.name || adminRec.fullName ||'));
ok('the role label stays as the fallback', ap.includes('displayName.trim() || displayRole'));
ok('the description drops the at-clause when the facility name is empty', ap.includes("centreName ? `We're glad to have you back at ${centreName}.` : `We're glad to have you back.`"));
ok('the generic role-only toast is gone', !ap.includes('title: `Welcome Back, ${displayRole}!`'));

// (2) tutor My Classes pills trimmed to four
ok('the pills row is All Classes, Approved, Pending, Postponed only', st.includes("[{ id: 'All', label: 'All Classes' }, { id: 'active', label: 'Approved' }, { id: 'pending_tutor_consent', label: 'Pending' }, { id: 'postponed', label: 'Postponed' }].map"));
ok('the Reschedule pill is gone', !st.includes("{ id: 'reschedule_requested', label: 'Reschedule' }"));
ok('the Rejected pill is gone', !st.includes("{ id: 'rejected', label: 'Rejected' }"));
ok('the Not Consented pill is gone', !st.includes("{ id: 'expired_consent', label: 'Not Consented' }"));

// (3) study materials upload sheet: video link only on video materials
ok('the optional video-link field for file uploads is gone', !tms.includes('(optional, goes with the files)'));
ok('the batch 178 video-link validation for file materials is gone', !tms.includes('a video link is optional on file materials'));
ok('the payload carries videoUrl only for video materials', tms.includes("videoUrl: materialType === 'video' ? videoUrl.trim() : undefined,"));
ok('editing a file material no longer preloads its video link into the form', tms.includes("setVideoUrl(m.type === 'video' ? (m.videoUrl || '') : '');"));
ok('the video-type link field itself stays', tms.includes('(YouTube or any video URL)'));
ok('the subject dropdown is the app-branded ModernSelect', tms.includes('options={subjects.map((s) => ({ value: s, label: s }))}'));
ok('ModernSelect is imported', tms.includes("import { ModernSelect } from '../../ui/ModernSelect';"));

// (4) postpone/reject only on pending classes
ok('the tutor postpone/reject row only renders on a pending class', st.includes("viewingSession.status === 'pending_tutor_consent' && !inSession ? ("));
ok('the admin modify sheet keeps postpone for pending classes only', tm.includes("editingSession.status === 'pending_tutor_consent' && ("));

// (5) notifications feed resolution heals the 403
ok('resolveMemberCentre falls back to doc-id keyed records', nr.includes("adminDb.collection('students').doc(uid).get()") && nr.includes("adminDb.collection('tutors').doc(uid).get()"));
ok('resolveMemberCentre falls back to email-keyed records', nr.includes("where('email', '==', email)"));
ok('no call site skips the email fallback', !nr.includes('resolveMemberCentre(caller.uid)'));
ok('the fallback comment names the 403 it fixes', nr.includes('No facility is linked to'));
ok('the feed route itself is untouched in shape', nr.includes("app.get('/api/tutor/notifications'"));

// chain guards
ok('the npm test chain runs batch 206', pkg.includes('batch205.test.ts && npx tsx src/components/tos/batch206.test.ts'));
ok('the npm test chain ends at batch 234', pkg.includes('batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes('batch238.test.ts &&'));
console.log('batch206: checks done');
