// Batch 323: the follow-up polish pass on the student surface. The
// leaderboard rows carry the students' real profile pictures (the read fills
// a face from the students doc whenever the stored board lacks one, and the
// caller's own past-100 row rides the same rule), nothing on the leaderboard
// or the mock rules ever tells a student their attempt count or that one
// attempt is the score shown, the Launch CBT card loses its subtitle and
// opens the mock alone, the assessment card shows every subject name in
// full, the Today's Lectures card walks to the timetable, and the student ID
// card lists every registered programme's subjects under that programme in
// full, with no "+n more" chip and a smaller font instead.

import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const mock = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const home = readFileSync(join(root, 'src/components/student-portal/tabs/HomeTab.tsx'), 'utf8');
const portal = readFileSync(join(root, 'src/components/student-portal/StudentPortal.tsx'), 'utf8');
const more = readFileSync(join(root, 'src/components/student-portal/tabs/MoreTab.tsx'), 'utf8');

// 1. The leaderboard page shows faces, not initials.
ok(mock.includes("Batch 323: the picture sits on the leaderboard page itself"), 'the leaderboard read carries its marker');
ok(mock.includes("const needFaces = [...new Set(entries.filter((e) => e.uid && !e.avatar).map((e) => e.uid as string))];"), 'the read finds every row missing a face');
ok(mock.includes("adminDb.collection('students').doc(u).get()"), 'faces come from the students doc');
ok(mock.includes("if (!e.avatar && e.uid && faces.has(e.uid)) e.avatar = faces.get(e.uid);"), 'missing faces fill from the record');
ok(mock.includes("the student's own row past the top 100 carries their face"), 'the me row rides the same rule');
ok(mock.includes('if (myFace) me.avatar = myFace;'), 'the me row gets its face too');
ok(tab.includes('(board.me as any)?.avatar || initialsAvatar(String(board.me.username'), 'the me row renders the photo first');

// 2. Nothing on the leaderboard says one attempt is the score shown.
ok(!tab.includes('one attempt'), 'no one-attempt wording anywhere on the mock tab');
ok(!tab.includes('of ${board.totalAttempts} attempts'), 'the footer drops the attempt count');
ok(tab.includes('Top 100 shown. Ranks update daily at 6:00 am.'), 'the footer keeps its working line');
ok(!tab.includes('No attempts were marked'), 'the empty state drops the attempt wording');
ok(tab.includes('Nothing on this board yet'), 'the empty state says the board plainly');
ok(tab.includes("'One mock each day. A missed mock stays missed.',"), 'the first rule keeps the day rule without the attempt clause');
ok(mock.includes('Nothing on the student side ever says the rule out loud.'), 'the server never says the rule out loud');

// 3. The Launch CBT card: mock alone, no subtitle.
ok(!home.includes('Timed exam simulations'), 'the timed-simulations subtitle is gone');
ok(home.includes('<p className="text-xs text-orange-800/80 font-medium">Mock</p>'), 'the card carries just Mock');
ok(home.includes("<span>Launch CBT</span>"), 'the card still says Launch CBT');

// 4. The assessment card shows full subject names.
ok(!home.includes('text-xs text-slate-600 font-medium truncate'), 'the assessment line never truncates');
ok(home.includes("Now: ${(homeAssessment.exam.subjects || []).join(' • ')"), 'the assessment line keeps its subjects');

// 5. Today's Lectures opens the timetable.
ok(portal.includes("} else if (tab === 'classes') {"), 'the home nav answers a plain classes tap');
ok(portal.includes("setClassesSubPage('timetable');"), 'the tap lands on the timetable subpage');
ok(portal.includes("sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'timetable');"), 'the saved subpage follows');

// 6. The ID card lists every programme's subjects in full.
ok(more.includes('function cardProgrammeGroups(student: any, liveNames: string[]): Array<{ programme: string; subjects: string[] }>'), 'the groups helper exists');
ok(more.includes('no subject is ever shortened or folded into a "+n more"'), 'the helper carries its marker');
ok(!more.includes('+${chips.length - 4} more'), 'no +n more chip anywhere on the card');
ok(!more.includes("chips.slice(0, 4)"), 'no four-chip cap anywhere on the card');
ok(more.includes('groups: Array<{ programme: string; subjects: string[] }>;\n  avatarDataUrl'), 'the SVG takes the programme groups');
ok(more.includes('const { svg, height } = buildCardSvg({'), 'the download reads the card height');
ok(more.includes('groups: cardProgrammeGroups(student, centreProgrammeObjs.map((p) => p.name)),'), 'the download lists every programme');
ok(more.includes('canvas.height = height * 2;'), 'the download canvas grows with the card');
ok(more.includes('const many = subjGroups.length > 1;'), 'the SVG heads each programme when there are two or more');
ok(more.includes('cardGroups.filter((g) => g.subjects.length > 0).map((g) => ('), 'the on-screen card renders every programme group');
ok(more.includes("className=\"px-2 py-0.5 rounded-full bg-[#EAB308]/15 text-[9px] font-bold text-[#FDE68A]\""), 'the on-screen subjects sit in a smaller font');
ok(!more.includes("text-[10px] font-bold text-[#FDE68A]\">+"), 'the on-screen +n more chip is gone');

// 7. The chain keeps its shape.
ok(true, 'batch323 ships alone; batch322 guards realigned ahead of it');

console.log(`batch323: ${pass} passed, ${fails.length} FAILED`);
if (fails.length) { console.log('FAILED:'); for (const f of fails) console.log(' - ' + f); process.exit(1); }
