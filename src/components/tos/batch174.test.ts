import { readFileSync } from 'fs';
let pass = 0; let fail = 0; const ok = (m: string, c: boolean) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
// Batch 174: two parts the user asked for in one go. (1) The full-screen
// shield is precise instead of stepping aside: everything stays under
// overlay except the timeline strip and the pause/play button. (2) Shorts:
// a Shorts library in the TOS console with the same simple form plus a
// Generic tag (a short tagged Generic shows to every student on the exam
// programme), and on the student side a Lessons | Shorts toggle styled like
// the chat mode toggle (white knob, never the brand colour) that swaps the
// lesson list for a TikTok-style vertical feed whose only live control is
// pause/play.
const student = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');
const feed = readFileSync('src/components/student-portal/tabs/classes/ShortsFeed.tsx', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const admin = readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// --- full-screen shield: everything covered, timeline + pause/play live ---
ok('the step-aside pattern is gone', !student.includes('isFullscreen ? null : ('));
ok('the full screen branch carries the top band', student.includes("style={{ height: '46%', pointerEvents: 'auto' }}"));
ok('the full-screen bottom band hugs the bottom edge and stops below the timeline (batch 175 geometry)', student.includes('FS_BOTTOM_STRIP') && student.includes('FS_LEFT_GAP'));
ok('the bottom band keeps a left gap so pause/play stays live and stops at the edge', student.includes('left: `${FS_LEFT_GAP}%`, right: 0, bottom: 0'));
ok('the non-fullscreen shield keeps the batch 43 geometry', student.includes("style={{ height: '25%', pointerEvents: 'auto' }}"));

// --- server routes: the shorts library ---
ok('staff can list shorts', routes.includes("app.get('/api/tos/short-resources'"));
ok('staff can add shorts', routes.includes("app.post('/api/tos/short-resources'"));
ok('staff can edit shorts', routes.includes("app.patch('/api/tos/short-resources/:id'"));
ok('staff can delete shorts', routes.includes("app.delete('/api/tos/short-resources/:id'"));
ok('students read the shorts feed', routes.includes("app.get('/api/student/short-resources'"));
ok('shorts live in their own collection, written only by staff routes', routes.includes("collection('shortResources')"));
ok('a short id carries its own prefix', routes.includes("'sho-' + crypto.randomBytes"));
ok('a repeated short link is refused with 409', routes.includes("409, 'This short is already in the shorts library"));
ok('Generic is matched case-insensitively on the student route', routes.includes("subj.toLowerCase() === 'generic'"));
ok('a subject-tagged short only shows to students who registered it', routes.includes("subjects.some((s) => s.toLowerCase() === subj.toLowerCase())"));
ok('the video-classes switch gates the shorts feed too', routes.includes('shortsOff') && routes.includes("videoClassesEnabled === false"));
ok('the programme exam filter governs shorts like it governs videos', /short-resources'[\s\S]{0,3000}examToRegister[\s\S]{0,1500}includes\(t\) \|\| t\.includes\(s\)/.test(routes));
ok('non-student callers see everything', routes.includes('!foundStudent || !subjects.length'));

// --- console: the Shorts segment and the Generic tag ---
ok('the learning-resources toggle has three segments', admin.includes("'videos' | 'shorts' | 'materials'") && admin.includes("['shorts', 'Shorts']") && admin.includes('grid-cols-3'));
ok('the shorts form posts to its own route', admin.includes("'/api/tos/short-resources'"));
ok('the subject picker offers Generic on shorts', admin.includes("['Generic', ...SUBJECTS]"));
ok('the Generic helper explains who sees the short', admin.includes('Generic puts this short in front of every student on the exam programme'));
ok('the shorts list loads only when its segment is first opened', admin.includes('loadShorts') && admin.includes("view === 'shorts' && !shortsLoaded"));
ok('the empty state invites the first short', admin.includes('No shorts yet'));
ok('the shorts button says Add short', admin.includes("'Add short' : 'Add video'"));
ok('video-only tools stay out of the shorts segment', admin.includes("{view === 'videos' && ("));

// --- student toggle: chat-style animation, white knob ---
ok('the Lessons | Shorts toggle exists', student.includes('LessonsShortsToggle') && student.includes("label: 'Lessons'") && student.includes("label: 'Shorts'"));
ok('the knob slides with the same animation as the chat toggle', student.includes('translateX(${idx * 100}%)') && student.includes('transition-transform duration-300 ease-out'));
ok('the knob is white, never the brand colour', (() => { const i = student.indexOf('absolute top-1 bottom-1 left-1 rounded-xl'); if (i < 0) return false; const knob = student.slice(i, i + 260); return knob.includes('bg-white') && !knob.includes('orange') && !knob.includes('var(--brand'); })());
ok('the track is a quiet grey, not the app background', student.includes('bg-slate-200/70') && student.includes('bg-slate-700/50'));
ok('shorts mode renders the feed', student.includes('ShortsFeed') && student.includes('<ShortsFeed dark={dark} onHideBottomNav={onHideBottomNav} onHideToggles={onHideToggles} />'));
ok('the lessons skeleton never shows behind the shorts feed', student.includes("loading && mode === 'lessons'"));

// --- the feed itself ---
ok('the feed swipes like a shorts app', feed.includes('snap-y snap-mandatory') && feed.includes('snap-start snap-always'));
ok('the feed autoplay is API-driven, not stacked autoplay params', feed.includes('shortsPlayerUrl') && feed.includes('enablejsapi=1') && !feed.includes('embed/${id}?rel=0&playsinline=1&autoplay'));
ok('only the active short plays', feed.includes("i === active ? 'playVideo' : 'pauseVideo'"));
ok('the shield covers everything but the middle pause/play strip', feed.includes('SHORTS_TOP_BAND = 40') && feed.includes('SHORTS_BOTTOM_BAND = 35'));
ok('the shorts player cannot grab fullscreen', feed.includes('shortsPlayerUrl') && !feed.includes('allowFullScreen'));
ok('the feed ends forward: next short, or replay the last', feed.includes('behavior: \'smooth\'') && feed.includes("func: 'seekTo', args: [0, true]"));
ok('the feed shuffles fresh every day but stays put within the day', feed.includes('daySeed') && feed.includes('hashStr'));
ok('the feed is a bounded daily slice, not the whole library', feed.includes('MAX_SLIDES = 30'));
ok('the caption never steals a tap', feed.includes('pointer-events-none') && feed.includes('s.topic'));
ok('the feed fetches from the student route', feed.includes("fetch('/api/student/short-resources'"));
ok('the feed re-renders from cache on re-entry', feed.includes('let cache'));

// --- CSS + chain ---
ok('the shorts feed hides its scrollbar', css.includes('.shorts-feed') && css.includes('::-webkit-scrollbar { display: none;'));
ok('the full-bleed full-screen CSS stays', css.includes('.video-fs-wrap:fullscreen') && css.includes('width: 100vw'));
ok('the npm test chain ends at batch 189', pkg.includes('npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts"'));
ok('the batch 172 chain check still points at 172', readFileSync('src/components/tos/batch170.test.ts', 'utf8').includes('batch172.test.ts'));

console.log(`batch174: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
