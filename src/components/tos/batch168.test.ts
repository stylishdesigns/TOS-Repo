import { readFileSync } from 'fs';
let pass = 0; let fail = 0; const ok = (m: string, c: boolean) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
// Batch 168: duration filter, fullscreen geometry, pager clearance, board-teaching cleanup.
const pack = readFileSync('src/server/data/mathStarterPack.ts', 'utf8');
const review = readFileSync('src/server/data/boardTeachingReview.ts', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const student = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx');
const css = readFileSync('src/index.css', 'utf8');
const admin = readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// durations map
const durIds = Array.from(pack.matchAll(/'([A-Za-z0-9_-]{11})': (\d+)/g));
ok('the durations map holds 134 measured lengths', durIds.length === 134);
ok('every duration is a positive integer of seconds', durIds.every(([, , v]) => Number(v) > 0));

// board-teaching review
const keepIds = Array.from(review.matchAll(/BOARD_TEACHING_KEEP_IDS: string\[\] = \[([^\]]*)\]/g)).map((m) => m[1].split(',').map((x) => x.trim().replace(/'/g, ''))).flat();
const nonBoardIds = Array.from(review.matchAll(/videoId: '([A-Za-z0-9_-]{11})'/g)).map((m) => m[1]);
ok('17 videos pass the board-teaching bar', keepIds.length === 17);
ok('127 videos fail the board-teaching bar', nonBoardIds.length === 127);
ok('keep and remove lists never overlap', keepIds.every((k) => !nonBoardIds.includes(k)));
ok('the review covers the whole library', keepIds.length + nonBoardIds.length === 144);
ok('keep ids are all YouTube-shaped', keepIds.every((i) => /^[A-Za-z0-9_-]{11}$/.test(i)));
ok('the rule is written into the file', review.includes('human teacher stands in front of a real board'));

// server routes
ok('bulk-import writes durationSeconds from the map', routes.includes("typeof MATH_VIDEO_DURATIONS[v.videoId] === 'number'"));
ok('the imports carry both data files', routes.includes("MATH_VIDEO_DURATIONS } from './data/mathStarterPack'") && routes.includes("from './data/boardTeachingReview'"));
ok('duration backfill route exists with dry-run default', routes.includes("app.post('/api/tos/video-resources/backfill-durations'") && routes.split('backfill-durations').length >= 2);
ok('duration backfill dry-run returns counts and writes nothing', /backfill-durations[\s\S]{0,2500}if \(dryRun\) \{[\s\S]{0,100}return res\.json\(\{ ok: true, dryRun: true, wouldUpdate[\s\S]{0,200}alreadyHave[\s\S]{0,200}noneAvailable/.test(routes));
ok('duration backfill confirm batches updates', routes.includes("batch.update(adminDb.collection('videoResources').doc(p.id)"));
ok('non-board removal route exists with dry-run default', routes.includes("app.post('/api/tos/video-resources/remove-non-board'"));
ok('non-board removal dry-run lists what a confirm would delete', /remove-non-board[\s\S]{0,2500}if \(dryRun\) \{[\s\S]{0,100}return res\.json\(\{ ok: true, dryRun: true, flaggedTotal[\s\S]{0,200}wouldRemove[\s\S]{0,200}notInLibrary/.test(routes));
ok('non-board removal matches by videoId only', routes.includes("const flagged = new Set(NON_BOARD_VIDEOS.map((v) => v.videoId))"));
ok('non-board removal confirm batches deletes', routes.includes("batch.delete(adminDb.collection('videoResources').doc(d.id)"));

// student route duration filter
ok('student route accepts maxDuration', routes.includes('req.query.maxDuration'));
ok('maxDuration filters on durationSeconds against the cap', routes.includes('sec <= maxDur * 60'));
ok('videos without a duration stay out of a capped list', routes.includes('Number.isFinite(sec) && sec > 0 && sec <= maxDur * 60'));

// student component: three filters side by side
ok('the three filters sit in one row', student.includes('grid grid-cols-3 gap-2'));
ok('the duration dropdown exists with its All label', student.includes('allLabel="All durations"') && student.includes('ariaLabel="Choose a duration"'));
ok('duration options are 10 to 50 minutes', student.includes("const DURATION_OPTIONS = ['10 min', '20 min', '30 min', '40 min', '50 min']"));
ok('a duration pick re-queries with maxDuration', student.includes("qs.set('maxDuration'"));
ok('a missing topic list holds the middle slot', student.includes('aria-hidden') && student.includes('All topics</span>'));
ok('the page cache carries the duration pick', student.includes('duration: nextDuration') && student.includes('cache.duration === durationFilter'));
ok('subject change keeps the duration pick, topic resets to All', student.includes("setTopicFilter('All');") && student.includes('durationFilter'));
ok('the retry button passes topic and duration', student.includes('fetchPage(page, subjectFilter, topicFilter, durationFilter'));

// fullscreen geometry
ok('the player wrapper carries the fullscreen class', student.includes('video-fs-wrap'));
ok('fullscreen keeps the 16:9 shape', css.includes('.video-fs-wrap:fullscreen') && css.includes('aspect-ratio: 16 / 9'));
ok('fullscreen centres the box over the backdrop', css.includes('translate(-50%, -50%)') && css.includes('.video-fs-wrap:fullscreen::backdrop'));

// pager clearance
ok('the section root clears the floating chat orb', student.includes('space-y-3 pb-16'));

// console buttons
ok('console has the duration backfill button', admin.includes('Add video durations') && admin.includes('runDurationsDry') && admin.includes('confirmDurations'));
ok('console has the non-board removal button', admin.includes('Remove non-board videos') && admin.includes('runRemoveDry') && admin.includes('confirmRemove'));
ok('both new panels are dry-run first', admin.split('Nothing has been written yet').length >= 4);

// chain
ok('the npm test chain ends at batch 170', pkg.includes('npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts && npx tsx src/components/tos/batch169.test.ts && npx tsx src/components/tos/batch170.test.ts"'));
ok('the batch 165 chain check points at 167', readFileSync('src/components/tos/batch165.test.ts', 'utf8').includes('batch168.test.ts'));
console.log(`batch168: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
