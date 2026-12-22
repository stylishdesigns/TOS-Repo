// Batch 1004: the shorts feed carries its own back control. The feed holds
// the Classes tab's switch row and the bottom navigation while it plays, and
// a facility with the lessons switched off has no Lessons pill to leave by,
// so the feed itself hands the student a way out wherever it renders: the
// back chip over the covered top band while shorts play, and a back row above
// the loading, error and empty states. Back returns a lessons facility to the
// lesson list and a shorts-only facility to the timetable view.
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const feed = readFileSync(join(root, 'src/components/student-portal/tabs/classes/ShortsFeed.tsx'), 'utf8');
const section = readFileSync(join(root, 'src/components/student-portal/tabs/classes/VideoClassesSection.tsx'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/TimetableTab.tsx'), 'utf8');
const chainState = readFileSync(join(root, 'src/components/tos/chainState.test.ts'), 'utf8');

// 1. the feed owns the way out
ok(feed.includes('onExit?: () => void'), 'the feed takes an onExit');
ok(feed.includes('aria-label="Back"'), 'the back control is labelled');
ok(feed.includes('absolute left-3 top-3 z-30'), 'the chip rides the covered top band while shorts play');
ok((feed.match(/\{backRow\}/g) || []).length >= 3, 'the back row renders in the loading, error and empty states');
ok((feed.match(/onClick=\{onExit\}/g) || []).length >= 2, 'every back control leaves the feed');

// 2. the section wires it
ok(section.includes('onExitSection?: () => void'), 'the section takes the section exit');
ok(section.includes("onExit={() => { if (lessonsAllowed) setMode('lessons'); else onExitSection?.(); }}"), 'back returns to lessons when they exist and leaves the section when they do not');

// 3. the tab hosts it
ok(tab.includes("onExitSection={() => setActiveSection('timetable')}"), 'the Classes tab sends the student back to the timetable view');

// 4. chain tail
ok(chainState.includes('const NEWEST = 1026;'), 'the chain horizon records batch 1004');
ok(readFileSync(join(root, 'src/components/tos/batch1003.test.ts'), 'utf8').includes('NEWEST = 1026'), 'batch 1003 rides the new horizon');

console.log(`ok batch1004: ${passed} passed`);
