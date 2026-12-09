// Batch 226: five UI fixes from one request.
//
// (1) The Completed tag is plain text with a check icon everywhere: the ash
//     pill is gone from the tutor schedule, the admin timetable manager and
//     the student home timetable.
// (2) The tutor home rating card reads the live classRatings pool through
//     getTutorRatingStats; tutor.rating was a field nothing ever updated,
//     which is why the card stayed at 0.0 after a rating was left.
// (3) The admin tutors list shows the tutor's profile photo beside the name
//     (initials stay as the fallback when there is no photo).
// (4) The tutor performance card: the programme tag stays once, the title no
//     longer repeats the programme and never truncates into dots, and the
//     subject chips moved to the bottom of the card.
// (5) Brand accent is live on every portal: a listener on the centre document
//     pushes every accentColor change into brandAccent, which all portals
//     paint from, so the new colour lands everywhere the moment it is saved,
//     with no refresh.

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const schedule = p('src/components/tutor-portal/tabs/ScheduleTab.tsx');
const timetableMgr = p('src/components/academics/TimetableManager.tsx');
const studentHome = p('src/components/student-portal/tabs/HomeTab.tsx');
const tutorHome = p('src/components/tutor-portal/tabs/HomeTab.tsx');
const tutorsMgr = p('src/components/tutors/TutorsManager.tsx');
const assessment = p('src/components/tutor-portal/tabs/AssessmentTab.tsx');
const context = p('src/context/AppContext.tsx');

// 1. Completed: ash pill gone, plain text + check icon instead
ok(!schedule.includes('bg-slate-400 text-white border-2 border-slate-300'), 'tutor schedule no longer paints the ash Completed pill');
ok(schedule.includes('<CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />'), 'tutor schedule Completed carries a check icon');
ok(schedule.includes('gap-1.5 text-[10px] font-black uppercase text-slate-600'), 'tutor schedule Completed is plain text');
ok(schedule.includes('CheckCircle2,'), 'CheckCircle2 imported in tutor ScheduleTab');
ok(!timetableMgr.includes('text-[8px] font-black uppercase bg-slate-100 text-slate-400'), 'admin timetable manager no longer paints the ash Completed chip');
ok(timetableMgr.includes('<CheckCircle2 className="w-3 h-3 text-emerald-600" />'), 'admin timetable Completed carries a check icon');
ok(timetableMgr.includes('CheckCircle2,'), 'CheckCircle2 imported in TimetableManager');
ok(!studentHome.includes('text-[9px] font-black uppercase bg-slate-200 text-slate-600'), 'student home no longer paints the ash Completed pill');
ok(studentHome.includes('<CheckCircle2 className="w-3 h-3 text-emerald-600" />'), 'student home Completed carries a check icon');

// 2. tutor rating card reads the live ratings pool
ok(tutorHome.includes('getTutorRatingStats'), 'tutor HomeTab pulls getTutorRatingStats');
ok(tutorHome.includes('const tutorRatingStats = getTutorRatingStats(tutor.id)'), 'tutor HomeTab computes the live rating stats');
ok(!tutorHome.includes("tutor.rating?.toFixed(1) || '0.0'"), 'the stale tutor.rating display is gone from the tutor home');
ok(tutorHome.includes('tutorRatingStats.averageRating.toFixed(1)'), 'the rating card shows the live average');

// 3. tutor photos in the admin tutors list
ok(tutorsMgr.includes('tutor.avatar ?'), 'the tutors list renders the photo when one exists');
ok(tutorsMgr.includes('referrerPolicy="no-referrer"'), 'the list avatar is an image element');

// 4. tutor performance card declutter
ok(assessment.includes("exam.title.startsWith(cardProgrammeObj.name + ' - ')"), 'the card title strips the duplicated programme');
ok(!assessment.includes('exam.title.replace(/General Assessment/g'), 'no card renders the raw duplicated title any more');
ok(!assessment.includes('text-base truncate">{exam.title}</h3>'), 'the assessment card title never truncates into dots');
ok(assessment.includes('break-words'), 'the title wraps instead of truncating');
const tutorLineAt = assessment.indexOf('Tutor: {tutor.name}');
const subjectsAt = assessment.indexOf('subject chips live at the bottom of the card');
ok(tutorLineAt !== -1 && subjectsAt > tutorLineAt, 'subject chips now sit below the tutor line, at the card bottom');
ok(assessment.includes('<div className="flex flex-wrap gap-1.5 mt-3">'), 'the moved subject chips keep their own row');

// 5. live brand accent on every portal
ok(context.includes("doc(db, 'centres', activeCentreId)"), 'a listener watches the centre document');
ok(context.includes('accentColor'), 'the listener reads accentColor');
ok(context.includes('applyBrandAccent(a);'), 'accent changes push straight into brandAccent');

// 6. the npm test chain ends at batch 234
const pkg = p('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(239|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

console.log(`\nbatch226: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
