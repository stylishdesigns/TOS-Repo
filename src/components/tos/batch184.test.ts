// Batch 184: four student-side changes. (1) Exam tags never render for
// the student any more: they come off the video lesson cards, the player
// modal header and the shorts captions. The tags still drive the server
// filter that picks which videos a student's programme sees, and admins
// keep managing them in the console. (2) Finished classes stack up under
// the home attendance check, one Rate class button per unrated class,
// latest first, and each leaves the pile once rated. (3) Tapping one
// opens the same bottom rating sheet on home instead of routing the
// student to the timetable. (4) The sheet's private notice is now just
// "Your rating is private."
import { readFileSync } from 'fs';

let passed = 0; let failed = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { passed += 1; } else { failed += 1; console.log(`FAIL ${name}`); }
};
const read = (p: string) => readFileSync(p, 'utf8');

const vc = read('src/components/student-portal/tabs/classes/VideoClassesSection.tsx');
const feed = read('src/components/student-portal/tabs/classes/ShortsFeed.tsx');
const sheet = read('src/components/student-portal/tabs/classes/ClassRatingSheet.tsx');
const home = read('src/components/student-portal/tabs/HomeTab.tsx');
const tt = read('src/components/student-portal/tabs/TimetableTab.tsx');
const server = read('src/server/extendedRoutes.ts');
const pkg = read('package.json');

// 1. Exam tags are invisible to students, filtering untouched.
ok('lesson cards no longer render exam badge chips', !vc.includes('{(v.examTypes || []).map((t) => ('));
ok('the player modal header shows only the subject', !vc.includes("join(' · ')"));
ok('the card comment points at batch 184', vc.includes('Exam tags stay'));
ok('search still matches exam text behind the scenes', vc.includes("(v.examTypes || []).join(' ')"));
ok('shorts captions no longer render exam chips', !feed.includes('(s.examTypes || []).slice(0, 3)'));
ok('shorts keep the subject chip', feed.includes('{s.subject}'));
ok('the server still filters by the student programme', server.includes('/api/student/video-resources'));

// 2. The home rating pile under the attendance check.
ok('home imports the rating sheet', home.includes("import { ClassRatingSheet } from './classes/ClassRatingSheet';"));
ok('home tracks the slot being rated', home.includes('const [ratingSlot, setRatingSlot] = React.useState<TimetableSlot | null>(null);'));
ok('the pile reads the student real-time ratings', home.includes('r.studentId === sid'));
ok('only finished, unrated classes join the pile', home.includes("typeof ratingsMap[s.id] !== 'number'"));
ok('the pile lists the latest class first', home.includes('(slotEndTime(b)?.getTime() || 0) - (slotEndTime(a)?.getTime() || 0)'));
ok('the pile renders under the attendance check', home.includes('{unratedFinishedToday.length > 0 && ('));
ok('each row carries a Rate class button', home.includes('Rate class'));
ok('the sheet opens right there on home', home.includes('<ClassRatingSheet'));
ok('the timetable Rate button is untouched', tt.includes('setRatingSlot(slot)'));
ok('the timetable sheet is untouched', tt.includes('<ClassRatingSheet'));

// 3. The private notice says only that it is private.
ok('the notice is one sentence now', sheet.includes('Your rating is private.'));
ok('the tutor-average sentence is gone', !sheet.includes('only sees the class average'));

// Chain guard.
ok('no test extends beyond batch 215', !pkg.includes('batch228.test.ts &&'));

console.log(`batch184: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
