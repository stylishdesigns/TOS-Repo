// Batch 227: greeting cards on all three portals, the popup Completed tag,
// the accent repeat bug and the View Details button.
//
// (1) Greeting cards on the student, tutor and admin portals (batch 227
//     shipped them; batch 230 restyled them: the photo is a proper round
//     avatar instead of a full-height strip, every line of text sits centred,
//     and the programme/session tag still closes the card at the bottom
//     centre).
// (2) The Completed status inside the timetable class-details popup (student
//     timetable, tutor schedule, admin timetable manager) drops the grey pill
//     and carries the emerald check icon, matching the batch 226 card style.
// (3) Accent colour bug: the first change propagated to other portals but
//     later ones only landed after a logout. Two causes fixed: the shared
//     surface variables are repainted in the same tick the accent state
//     changes, and the remembered-accent chain now lets the live brandAccent
//     outrank the stale boot-time snapshots.
// (4) The View Details button on the tutor schedule card shrinks from px-6
//     py-2 to px-4 py-1.5.

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const studentHome = p('src/components/student-portal/tabs/HomeTab.tsx');
const tutorHome = p('src/components/tutor-portal/tabs/HomeTab.tsx');
const adminDash = p('src/components/dashboard/DashboardOverview.tsx');
const studentTT = p('src/components/student-portal/tabs/TimetableTab.tsx');
const schedule = p('src/components/tutor-portal/tabs/ScheduleTab.tsx');
const timetableMgr = p('src/components/academics/TimetableManager.tsx');
const context = p('src/context/AppContext.tsx');
const app = p('src/App.tsx');

// 1a. student greeting card: full-height photo, right text, centre tag
const stuCard = studentHome.slice(studentHome.indexOf('Student Hero Welcome Card'), studentHome.indexOf('Attendance Check Card'));
ok(stuCard.includes('absolute inset-0 w-full h-full object-cover'), 'student card photo still fills its circle with object-cover');
ok(stuCard.includes('rounded-full overflow-hidden border-2 border-orange-500/70'), 'the student card photo is a round avatar');
ok(!stuCard.includes('flex items-stretch') && !stuCard.includes('border-r-2 border-orange-500/70'), 'the old full-height photo strip is gone from the student card');
ok(stuCard.includes('flex items-center gap-5 px-5 py-5'), 'the student card lays out photo and content side by side');
ok(stuCard.includes('text-center') && !stuCard.includes('text-right'), 'student card text sits centred');
ok(stuCard.includes('justify-center gap-1'), 'the date line centres its icon and text');
ok(stuCard.includes('mt-auto pt-4 flex justify-center'), 'the programme tag closes the student card bottom centre');
ok(!stuCard.includes('w-14 h-14 rounded-2xl object-cover'), 'the small corner avatar is gone from the student card');
ok(!stuCard.includes('border-t border-slate-800/80'), 'the old left-aligned programme banner row is gone');

// 1b. tutor greeting card
const tutCard = tutorHome.slice(tutorHome.indexOf('Tutor Hero Welcome Card'), tutorHome.indexOf('1b. Pay flash'));
ok(tutCard.includes('absolute inset-0 w-full h-full object-cover'), 'tutor card photo still fills its circle with object-cover');
ok(tutCard.includes('rounded-full overflow-hidden border-2 border-orange-500/70'), 'the tutor card photo is a round avatar');
ok(!tutCard.includes('flex items-stretch') && !tutCard.includes('border-r-2 border-orange-500/70'), 'the old full-height photo strip is gone from the tutor card');
ok(tutCard.includes('text-center') && !tutCard.includes('text-right'), 'tutor card text sits centred');
ok(tutCard.includes('mt-auto pt-4 flex justify-center'), 'the department/session tag closes the tutor card bottom centre');
ok(!tutCard.includes('w-14 h-14 rounded-2xl object-cover'), 'the small corner avatar is gone from the tutor card');
ok(tutCard.includes("bg-slate-50 flex items-center justify-center text-2xl font-black"), 'the initials fallback fills the photo column');

// 1c. admin greeting card
const admCard = adminDash.slice(adminDash.indexOf('admin-greeting-card'), adminDash.indexOf('My Pay flash'));
ok(admCard.includes('absolute inset-0 w-full h-full object-cover'), 'admin card photo still fills its circle with object-cover');
ok(admCard.includes('rounded-full overflow-hidden border-2 border-orange-600/70'), 'the admin card photo is a round avatar');
ok(!admCard.includes('flex items-stretch') && !admCard.includes('border-r-2 border-orange-600/70'), 'the old full-height photo strip is gone from the admin card');
ok(admCard.includes('justify-center gap-2.5'), 'the admin badge row centres');
ok(admCard.includes('tracking-tight flex flex-wrap items-center justify-center gap-2'), 'the admin greeting centres');
ok(admCard.includes('leading-relaxed text-center') && !admCard.includes('leading-relaxed text-right'), 'the admin snapshot line sits centred');
ok(admCard.includes('pt-4 flex justify-center'), 'the session tag closes the admin card bottom centre');
ok(!admCard.includes('absolute top-6 right-6'), 'the duplicated top-right session text is gone');
ok(!admCard.includes('w-1.5 h-full bg-orange-600'), 'the old left strip is gone under the photo');

// 2. Completed inside the timetable popups: grey pill gone, check icon in
ok(!studentTT.includes("bg-slate-400 border-slate-300 text-white"), 'student timetable popup no longer paints the grey Completed pill');
ok(studentTT.includes('bg-transparent border-transparent text-slate-600 shadow-none'), 'student timetable popup Completed is plain');
ok(studentTT.includes('<CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />'), 'student timetable popup Completed carries the check icon');
ok(studentTT.includes('CheckCircle2,'), 'CheckCircle2 imported in the student timetable');
ok(!schedule.includes("bg-slate-400 border-slate-300 text-white"), 'tutor schedule popup no longer paints the grey Completed pill');
ok(schedule.includes("finished ? 'bg-transparent border-transparent text-slate-600 shadow-none' :"), 'tutor schedule popup Completed is plain');
ok(schedule.includes('<CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />'), 'tutor schedule popup Completed carries the check icon');
ok(!timetableMgr.includes("bg-slate-400 border-slate-300 text-white"), 'admin timetable popup no longer paints the grey Completed pill');
ok(timetableMgr.includes('bg-transparent border-transparent text-slate-600 shadow-none'), 'admin timetable popup Completed is plain');
ok(timetableMgr.includes('<CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />'), 'admin timetable popup Completed carries the check icon');

// 3. accent colour: the live accent always wins
ok(context.includes("applyAccentToRoot(a);"), 'applyBrandAccent repaints the shared surface vars in the same tick');
ok(context.includes("from '../lib/brandCache'"), 'AppContext pulls the brand painter');
ok(app.includes("String(brandAccent || appFacility?.accent"), 'the remembered chain lets the live brandAccent win');
ok(!app.includes("String(appFacility?.accent || authCentre?.accent || brandAccent"), 'the stale boot snapshot no longer outranks the live accent');

// 4. View Details button shrinks
ok(schedule.includes('px-4 py-1.5 bg-[var(--brand,#0f172a)]'), 'the schedule View Details button is medium now');
ok(!schedule.includes('px-6 py-2 bg-[var(--brand,#0f172a)]'), 'the oversized View Details padding is gone');

// 5. the npm test chain ends at batch 234
const pkg = p('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(239|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

console.log(`\nbatch227: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
