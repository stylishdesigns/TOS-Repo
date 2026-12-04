import { readFileSync } from 'fs';
let pass = 0; let fail = 0; const ok = (m: string, c: boolean) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
// Batch 177: three fixes from the user's Friday report. (1) The full-screen
// shield now uses the pop-up player's system: the bottom band hugs the
// bottom edge and stops just below the timeline, so the copy-link button,
// the More-videos label and the YouTube logo are dead while the timeline,
// pause/play and our own fullscreen button stay live; the batch 173/174
// buttons-row band, which sat ON the timeline and killed scrubbing, is
// gone. (2) The shorts feed hides the bottom navigation while a short is
// really playing and hands it back when it pauses or the feed is left.
// (3) The timetable list tags a class in session Live instead of Later.
const student = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');
const feed = readFileSync('src/components/student-portal/tabs/classes/ShortsFeed.tsx', 'utf8');
const tt = readFileSync('src/components/student-portal/tabs/TimetableTab.tsx', 'utf8');
const wrapper = readFileSync('src/components/student-portal/tabs/ClassesTabWrapper.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// --- full-screen shield: pop-up system, timeline live, bottom dead ---
ok('the old buttons-row band is gone', !student.includes('FS_ROW_BOTTOM') && !student.includes('FS_ROW_HEIGHT') && !student.includes('FS_ROW_LEFT_GAP'));
ok('the full-screen bottom band runs from the bottom edge', student.includes('bottom: 0, height: `${FS_BOTTOM_STRIP}%`'));
ok('the full-screen bottom band keeps a left gap for pause/play', student.includes('left: `${FS_LEFT_GAP}%`, right: 0, bottom: 0'));
ok('the band stops just below the timeline at 12%', student.includes('const FS_BOTTOM_STRIP = 12'));
ok('pause/play keeps its clear strip at 16%', student.includes('const FS_LEFT_GAP = 16'));
ok('the full screen branch keeps the top band', student.includes('isFullscreen ? (') && student.includes("style={{ height: '46%', pointerEvents: 'auto' }}"));
ok('the pop-up shield keeps the batch 43 geometry', student.includes("style={{ height: '25%', pointerEvents: 'auto' }}"));

// --- shorts: the bottom nav hides while a short plays ---
ok('the feed takes the hide-bottom-nav callback', feed.includes('onHideBottomNav?: (hide: boolean) => void'));
ok('the feed tracks real playback state', feed.includes('setPlaying(true)') && feed.includes('setPlaying(false)'));
ok('only the slide in view may move the play state', feed.includes('ev.source !== activeWin'));
ok('the feed holds the navigation hidden for the whole feed', feed.includes('onHideRef.current?.(true)'));
ok('leaving the feed hands the navigation back', feed.includes('onHideRef.current?.(false)'));
ok('the section passes the callback down to the feed', student.includes('<ShortsFeed dark={dark} onHideBottomNav={onHideBottomNav} onHideToggles={onHideToggles} />'));
ok('toggling back to Lessons restores the navigation', student.includes("onHideBottomNav?.(mode === 'shorts');"));
ok('the timetable tab carries the callback to the section', tt.includes('<VideoClassesSection') && tt.includes('onHideBottomNav={onHideBottomNav}'));
ok('the classes wrapper passes the callback to the timetable', wrapper.includes('<TimetableTab student={student} onHideBottomNav={onHideBottomNav} />'));

// --- timetable: Live instead of Later for a class in session ---
ok('the slot status reads the in-session state', tt.includes('const live = isInSession(slot.time, slot.date);'));
ok('the list tags a class in session Live', tt.includes(': live ? (') && tt.includes('animate-pulse" />\n                          Live'));
ok('Live is checked before Next and Later', tt.indexOf(': live ? (') < tt.indexOf(': nextUp ? ('));

// --- the test chain ---
ok('the npm test chain ends at batch 189', pkg.includes('npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts"'));

console.log(`batch177: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
