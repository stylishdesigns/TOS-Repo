import { readFileSync, existsSync } from 'fs';
let pass = 0; let fail = 0; const ok = (m: string, c: boolean) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
// Batch 172: the full-bleed full screen is back (the player box itself
// fullscreens and stretches edge to edge, like the look the user liked), and
// in full screen the shield bands step aside so the timeline scrubs there
// as of batch 173 the full screen carries precise bands instead: title
// covered on top, the buttons row covered at the bottom, timeline and
// pause/play left live. Keeps batch 171's timetable-row
// rename and the dropped bulk non-board removal.
const portal = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
const student = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const admin = readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// classes sheet row
ok('the timetable sheet row is renamed to Timetable and resources', portal.includes("title: 'Timetable and resources'"));
ok('the Schedule badge is gone', !portal.includes("badge: 'Schedule'"));
ok('the subtitle names videos and study materials', portal.includes('Your classes, videos and study materials'));
ok('the assessment row keeps its Tests & Scores badge', portal.includes("badge: 'Tests & Scores'"));

// fullscreen: full-bleed restored, bands step aside in full screen
ok('no shell wrapper remains around the player box', !student.includes('shellRef') && !student.includes('video-fs-shell'));
ok('fullscreen targets the player box itself', student.includes('wrapRef.current?.requestFullscreen') && student.includes('document.fullscreenElement === wrapRef.current'));
ok('a stray iframe fullscreen is retargeted to the player box', student.includes('wrapRef.current.contains(fsEl)'));
ok('the fullscreen CSS is full-bleed, edge to edge', css.includes('.video-fs-wrap:fullscreen') && css.includes('width: 100vw') && css.includes('height: 100vh') && css.includes('.video-fs-wrap:fullscreen::backdrop'));
ok('no letterboxing shell rules remain', !css.includes('video-fs-shell'));
ok('the full screen shield covers the bottom strip, not the timeline (batch 175)', student.includes('isFullscreen ? (') && student.includes('FS_BOTTOM_STRIP'));
ok('the exit button and Watch again stay in full screen', student.includes("bottom: isFullscreen ? '17%'") && student.includes('Watch again'));

// non-board removal dropped
ok('the board-teaching review data file is gone', !existsSync('src/server/data/boardTeachingReview.ts'));
ok('the removal route is gone from the server', !routes.includes('remove-non-board') && !routes.includes('NON_BOARD_VIDEOS'));
ok('the console no longer carries the bulk removal button', !admin.includes('Remove non-board videos') && !admin.includes('runRemoveDry') && !admin.includes('confirmRemove'));
ok('the durations backfill stays', routes.includes("app.post('/api/tos/video-resources/backfill-durations'") && admin.includes('Add video durations'));

// chain
ok('the npm test chain now ends at batch 234', pkg.includes('npx tsx src/components/tos/batch173.test.ts && npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('the batch 170 chain check points at 172', readFileSync('src/components/tos/batch170.test.ts', 'utf8').includes('batch172.test.ts'));
console.log(`batch172: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
