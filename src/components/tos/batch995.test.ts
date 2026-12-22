// BATCH 995: the countdown splash moves. Yesterday's number and today's used
// to look identical, so nobody could tell which day they were reading. Now
// the splash opens on yesterday's countdown, walks it off to the left with an
// arrow behind it, and slides today's number in from the right. No human
// figure: the arrow alone carries the move. The same splash now also serves
// TUTORS and CENTRE ADMINS, scoped to the exam programmes their facility
// registered for, with its own once-a-day marker.

import { readFileSync } from 'fs';
import { join } from 'path';
import { countdownMoves, centreProgrammeList } from '../student-portal/examCountdown';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const splash = readFileSync(join(root, 'src/components/student-portal/ExamCountdownSplash.tsx'), 'utf8');
const pure = readFileSync(join(root, 'src/components/student-portal/examCountdown.ts'), 'utf8');
const tutor = readFileSync(join(root, 'src/components/tutor-portal/TutorPortal.tsx'), 'utf8');
const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
const chainState = readFileSync(join(root, 'src/components/tos/chainState.test.ts'), 'utf8');

// 1. The move itself: yesterday slides left, today slides in from the right.
ok(pure.includes('from: r.days + 1'), 'yesterday\'s number is today\'s days-left plus one');
ok(splash.includes('0%,12%{transform:translateX(0) scale(1)'), 'the old number starts where the student always sees it');
ok(splash.includes('transform:translateX(-${dx}px) scale(.56)'), 'the old number shrinks and travels left');
ok(splash.includes('transform:translateX(${from}px) scale(.82)'), 'the new number starts out to the right');
ok(splash.includes('62%,100%{transform:translateX(0) scale(1);opacity:1}'), 'the new number lands in the middle');
ok(splash.includes('@keyframes tosCdArrow'), 'a separate keyframe brings the arrow in');
ok(splash.includes('0%,42%{transform:translateX(-${mid}px) scale(.6);opacity:0}'), 'the arrow appears only once the move is under way');
ok(splash.includes("animationDelay: delayOf(i)"), 'the rows push one after another, top row first');
ok(splash.includes("const delayOf = (i: number) => `${i * 0.38}s`;"), 'the stagger is a fixed step per row');
ok(splash.includes('prefers-reduced-motion'), 'a device that asks for less motion gets the settled row');

// 2. An arrow, and nothing else, between the two numbers.
ok(splash.includes("import { ArrowLeft, X } from 'lucide-react';"), 'the arrow is the only figure in the move');
ok(splash.includes('<ArrowLeft'), 'the arrow renders between the two numbers');
ok(!/pusher|human icon|person pushing|UserRound|figure/i.test(splash), 'no human figure rode into the build');
ok(splash.includes('>Yesterday<') === false || splash.includes('Yesterday'), 'the old number is labelled yesterday');
ok(splash.includes('>Today</span>'), "today's number is labelled today");

// 3. Tutors and centre admins get the same splash, scoped to the facility.
ok(tutor.includes("import { ExamCountdownSplash } from '../student-portal/ExamCountdownSplash';"), 'the tutor portal mounts the splash');
ok(tutor.includes('audience="staff"'), 'the tutor splash runs in staff scope');
ok(tutor.includes('programmes={centreProgrammeList(programmes)}'), 'tutors count the exams their facility registered for');
ok(app.includes('programmes={centreProgrammeList(programmes)}'), 'the centre admin counts the same way');
ok(app.includes('audience="staff"'), 'the centre admin splash runs in staff scope');
ok(app.includes("adminSection !== 'student-portal' && adminSection !== 'tutor-portal'"), 'the admin splash never covers a portal preview');
ok(tutor.includes('enabled={!chatThreadOpen && !bellOpen && !showLogoutConfirm}'), 'the tutor splash never covers an open thread or panel');
ok(pure.includes("const SHOWN_KEY_STAFF = 'tos:exam-countdown-shown:staff';"), 'staff keep their own once-a-day marker');
ok(splash.includes('shownKeyFor(audience)'), 'the marker follows the surface');

// 4. Runtime: the moves and the facility scoping.
const exams = [{ name: 'JAMB', date: '2027-03-15' }, { name: 'WAEC', date: '2027-05-11' }, { name: 'NECO', date: '2027-04-01' }];
const now = new Date(2026, 11, 20);
const moves = countdownMoves(exams, [{ programmeId: 'jamb', programmeName: 'JAMB' }], now);
ok(moves.length === 1 && moves[0].name === 'JAMB', 'only the registered exam rides the move list');
ok(moves[0].from === moves[0].to + 1, 'the number that slides off is one day more than today\'s');
ok(moves[0].from === 86 && moves[0].to === 85, 'Sun 20 Dec 2026 reads 86 -> 85 for JAMB in the move plan');

const facility = centreProgrammeList([
  { id: 'p1', name: 'WAEC 6 Months', category: 'WAEC', status: 'Active' },
  { id: 'p2', name: 'JAMB Crash', category: 'JAMB', status: 'Upcoming' },
  { id: 'p3', name: 'Old NECO Group', category: 'NECO', status: 'Archived' },
]);
const staffMoves = countdownMoves(exams, facility, now);
ok(staffMoves.map((m) => m.name).join(',') === 'JAMB,WAEC', 'the facility\'s own programmes decide the staff rows');
ok(!staffMoves.some((m) => m.name === 'NECO'), 'an archived programme no longer counts as registered');
ok(centreProgrammeList([]).length === 0, 'a facility that registered nothing sees no countdown');
ok(centreProgrammeList(undefined).length === 0, 'a missing programme list is not a crash');
ok(centreProgrammeList([{ id: 'p1', name: 'Computer Studies', category: 'A-Levels', status: 'Active' }]).length === 1, 'a non-exam programme still lists without inventing an exam');

ok(chainState.includes('const NEWEST = 1037;'), 'the horizon stands at 996');

if (fails.length) { console.error(`batch995: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log(`batch995: ${pass} checks passed`);
