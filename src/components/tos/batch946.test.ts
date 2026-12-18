// Batch 946: the four fixes from the user's Thu 17 Dec ~11:15 PM WAT report:
// (1) the lessons player's full view still let the copy-link respond, so a
// full-width band from 60% to 86% now covers the share/copy row below the
// letterboxed video wherever it sits horizontally; (2) the "Reminders on /
// This device last synced" chip at the bottom of All notifications is gone;
// (3) the search and saved-videos row sits above the Lessons/Shorts toggle,
// the same order study materials uses, and the search filters the shorts
// feed too; (4) the pager's Previous / Next page text buttons became
// directional arrows.

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const bell = readFileSync(join(root, 'src/components/student-portal/NotificationsBell.tsx'), 'utf8');
const lessons = readFileSync(join(root, 'src/components/student-portal/tabs/classes/VideoClassesSection.tsx'), 'utf8');
const shortsFeed = readFileSync(join(root, 'src/components/student-portal/tabs/classes/ShortsFeed.tsx'), 'utf8');

// 1. the full view's copy-link cover widens to the full width below the video
ok(lessons.includes("style={{ top: '60%', height: '26%', pointerEvents: 'auto' }}"), 'the full view covers the below-video share/copy row full width');
ok(lessons.includes("style={{ top: '46%', height: '24%', right: 0, width: '24%', pointerEvents: 'auto' }}"), 'the 944 right rail band stays');

// 2. the Reminders on / device-sync chip is gone from All notifications
ok(!bell.includes('Reminders on'), 'no Reminders on label left on the bell');
ok(!bell.includes('pushStatus'), 'no push status lookup left on the bell');
ok(!bell.includes('push.label') && !bell.includes('push.detail'), 'no device-sync detail rows left');
ok(!bell.includes('border-t border-slate-100 px-4 py-2.5 flex items-start gap-2.5 bg-white'), 'the sync chip container is gone');
// the 944 white-text contracts still hold
ok(bell.includes('bg-[var(--brand,#0f172a)] text-white px-4 py-3.5 flex items-center justify-between shrink-0'), 'the splash header text is still white');
ok(bell.includes('bg-[var(--brand,#0f172a)] text-white px-4 py-3.5 flex items-center gap-3 shrink-0'), 'the All notifications header text is still white');

// 3. search + saved-videos above the mode toggle, search filters the shorts feed
ok(lessons.indexOf('Search video classes') < lessons.indexOf('<LessonsShortsToggle mode={mode}'), 'the search row sits above the Lessons/Shorts toggle');
ok(lessons.includes('<ShortsFeed dark={dark} query={query} '), 'the shorts feed receives the search text');
ok(shortsFeed.includes('query?: string'), 'ShortsFeed takes the search text');
ok(shortsFeed.includes('allShorts.filter'), 'the shorts feed filters on the search text');

// 4. the pager buttons are directional arrows, not text
ok(!lessons.includes('\n            Previous\n          </button>'), 'no Previous text button left');
ok(!lessons.includes('\n            Next page\n          </button>'), 'no Next page text button left');
ok(lessons.includes('aria-label="Previous page"') && lessons.includes('aria-label="Next page"'), 'the pager arrows carry their labels');
ok(lessons.includes('<ChevronLeft className="w-4 h-4" />') && lessons.includes('<ChevronRight className="w-4 h-4" />'), 'the pager buttons carry the directional arrows');

ok(!existsSync(join(root, 'src/components/tos/batch950.test.ts')), 'no batch 950 yet');

console.log(`batch946: ${passed} checks passed`);
process.exit(0);
