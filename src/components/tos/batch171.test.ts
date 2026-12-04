import { readFileSync, existsSync } from 'fs';
let pass = 0; let fail = 0; const ok = (m: string, c: boolean) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
// Batch 171: drop the bulk non-board removal (the owner reviews and deletes
// videos herself now), the Classes sheet row becomes "Timetable and
// resources" without the Schedule badge, and the fullscreen fix is rebuilt
// around a shell so the timeline scrubs in full view.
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

// fullscreen shell
ok('the shell ref exists around the player box', student.includes('shellRef') && student.includes('video-fs-shell'));
ok('fullscreen targets the shell, not the player box', student.includes('shellRef.current?.requestFullscreen') && student.includes('document.fullscreenElement === shellRef.current'));
ok('a stray iframe fullscreen is retargeted to the shell', student.includes('shellRef.current.contains(fsEl)'));
ok('the old stretched-wrapper fullscreen rules are gone', !css.includes('.video-fs-wrap:fullscreen'));
ok('the shell fills the screen and centres the player', css.includes('.video-fs-shell:fullscreen') && css.includes('justify-content: center') && css.includes('.video-fs-shell:fullscreen::backdrop'));
ok('the player box keeps its 16:9 shape inside the shell', css.includes('.video-fs-shell:fullscreen .video-fs-wrap') && css.includes('min(100%, calc(100vh * 16 / 9))'));

// non-board removal dropped
ok('the board-teaching review data file is gone', !existsSync('src/server/data/boardTeachingReview.ts'));
ok('the removal route is gone from the server', !routes.includes('remove-non-board') && !routes.includes('NON_BOARD_VIDEOS'));
ok('the console no longer carries the bulk removal button', !admin.includes('Remove non-board videos') && !admin.includes('runRemoveDry') && !admin.includes('confirmRemove'));
ok('the durations backfill stays', routes.includes("app.post('/api/tos/video-resources/backfill-durations'") && admin.includes('Add video durations'));

// chain
ok('the npm test chain ends at batch 171', pkg.includes('npx tsx src/components/tos/batch171.test.ts"'));
ok('the batch 170 chain check points at 171', readFileSync('src/components/tos/batch170.test.ts', 'utf8').includes('batch171.test.ts'));
console.log(`batch171: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
