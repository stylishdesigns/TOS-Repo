import { readFileSync } from 'fs';
let pass = 0; let fail = 0; const ok = (m: string, c: boolean) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
// Batch 179: three fixes from the user's Friday afternoon report. (1) Study
// material videos with a YouTube Shorts link fell through to the
// open-on-source fallback: toEmbedUrl now turns a /shorts/<id> link into a
// real embed, so the video plays in-app under the shield. (2) The bottom
// navigation in the shorts feed stays hidden for the whole feed, paused
// shorts included, instead of only while a short is playing. (3) The tutor
// timetable status pills wear the Lessons/Shorts toggle's look: a white knob
// with dark text on a quiet grey track, light and dark, never the dark or
// facility brand fill.
const viewer = readFileSync('src/components/common/MaterialViewer.tsx', 'utf8');
const student = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');
const feed = readFileSync('src/components/student-portal/tabs/classes/ShortsFeed.tsx', 'utf8');
const schedule = readFileSync('src/components/tutor-portal/tabs/ScheduleTab.tsx', 'utf8');
const portal = readFileSync('src/components/tutor-portal/TutorPortal.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// --- shorts links embed in the app ---
ok('toEmbedUrl turns a /shorts/ link into an embed', viewer.includes("u.pathname.match(/^\\/shorts\\/([A-Za-z0-9_-]{5,25})/)") && viewer.includes('`https://www.youtube.com/embed/${sm[1]}`'));
ok('watch links still embed as before', viewer.includes("u.searchParams.get('v')"));
ok('youtu.be links still embed as before', viewer.includes("u.hostname === 'youtu.be'"));

// --- the bottom nav is gone for the whole shorts feed ---
ok('the section hides the navigation for the whole shorts mode', student.includes("onHideBottomNav?.(mode === 'shorts');"));
ok('leaving shorts hands the navigation straight back', student.includes('}, [mode, onHideBottomNav, onHideToggles]);'));
ok('the feed holds the navigation hidden while it is mounted', feed.includes('onHideRef.current?.(true);'));
ok('leaving the feed restores the navigation', feed.includes('return () => { onHideRef.current?.(false); };'));

// --- tutor timetable status pills wear the toggle look ---
ok('the pill track switches with the portal theme', schedule.includes("dark ? 'bg-slate-700/50' : 'bg-slate-200/70'"));
ok('the toggled-on pill is a white knob with dark text', schedule.includes("'bg-white border-black/5 text-[#0F172A] shadow-md'"));
ok('the dark fill pill is gone', !schedule.includes('bg-slate-900 border-slate-900 text-white'));
ok('the inactive pill is a quiet label on the track', schedule.includes('text-slate-400 hover:text-slate-200') && schedule.includes('text-slate-500 hover:text-slate-700'));
ok('the portal passes the theme to the schedule tab', portal.includes("dark={bgTheme === 'dark'}"));

// --- the test chain ---
ok('the npm test chain ends at batch 189', pkg.includes('npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts"'));
ok('batch 179 no longer ends the chain (batch 180 rides after it)', pkg.includes('batch179.test.ts &&'));

console.log(`batch179: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
