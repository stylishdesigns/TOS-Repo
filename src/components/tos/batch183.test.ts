// Batch 183: three fixes on the student side. (1) In full screen the copy
// link button on the study-material player stayed clickable, so the bands
// close in around the player there and only play/pause stays live.
// (2) The Classes tab's three section toggles now hide for the whole
// shorts feed exactly like the bottom navigation; only the Lessons/Shorts
// pill stays. (3) A facility that turns video classes off loses the Video
// classes toggle entirely; students read the switch from a small
// read-only route and the tab folds back to the timetable.
import { readFileSync } from 'fs';

let passed = 0; let failed = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { passed += 1; } else { failed += 1; console.log(`FAIL ${name}`); }
};
const read = (p: string) => readFileSync(p, 'utf8');

const shield = read('src/components/common/ShieldedVideoPlayer.tsx');
const vc = read('src/components/student-portal/tabs/classes/VideoClassesSection.tsx');
const feed = read('src/components/student-portal/tabs/classes/ShortsFeed.tsx');
const tt = read('src/components/student-portal/tabs/TimetableTab.tsx');
const server = read('src/server/extendedRoutes.ts');
const pkg = read('package.json');

// 1. Full-screen shield: the copy link button is dead there too.
ok('fullscreen has the full-width bottom band', shield.includes("style={{ height: '30%', pointerEvents: 'auto' }}"));
ok('fullscreen covers the right action-rail column', shield.includes("top: '46%', height: '24%', right: 0, width: '24%'"));
ok('exit button sits above the fullscreen band', shield.includes("bottom: isFs ? '32%' : '25.8%'"));
ok('non-fullscreen shield geometry untouched', shield.includes("style={{ height: '25%', pointerEvents: 'auto' }}"));
ok('old fullscreen strip constants are gone', !shield.includes('FS_BOTTOM_STRIP') && !shield.includes('FS_LEFT_GAP'));

// 2. The section toggles hide for the whole shorts feed.
ok('VideoClassesSection takes onHideToggles', vc.includes('onHideToggles?: (hide: boolean) => void'));
ok('the section hides the toggles in shorts mode', vc.includes("onHideToggles?.(mode === 'shorts')"));
ok('the feed receives the toggles callback', vc.includes('onHideToggles={onHideToggles}'));
ok('the feed holds the toggles hidden on mount', feed.includes('onHideTogglesRef.current?.(true)'));
ok('the feed restores the toggles on the way out', feed.includes('onHideTogglesRef.current?.(false)'));
ok('the tab hides its row for the feed', tt.includes('{!togglesHidden && ('));

// 3. A facility that turns video classes off loses the toggle entirely.
ok('the student status route exists', server.includes("app.get('/api/student/video-classes-status'"));
const statusBlock = server.slice(server.indexOf('/api/student/video-classes-status'), server.indexOf("app.post('/api/centre/video-classes'"));
ok('the status read writes nothing', !statusBlock.includes('.set(') && !statusBlock.includes('.update(') && !statusBlock.includes('.add('));
ok('the tab asks for the facility switch', tt.includes("fetch('/api/student/video-classes-status'"));
ok('the row drops to two toggles when the switch is off', tt.includes("videoClassesOn ? 'grid-cols-3' : 'grid-cols-2'"));
ok('the videos button only renders when the switch is on', tt.includes('{videoClassesOn && ('));
ok('the videos section feeds the row-hiding callback', tt.includes('onHideToggles={setTogglesHidden}'));
ok('a student in videos folds back when the switch lands off', tt.includes("if (!videoClassesOn && activeSection === 'videos') setActiveSection('timetable')"));
ok('the guarded section switch uses effectiveSection', tt.includes("{effectiveSection !== 'timetable' ? (") && tt.includes("effectiveSection === 'videos' ? ("));

// Chain guard.
ok('no test extends beyond batch 187', !pkg.includes('batch195.test.ts &&'));

console.log(`batch183: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
