// Batch 944: notification text on the brand fill goes white, the open-material
// file strip centres when a material holds 2-4 files, and the lessons player's
// full view covers the copy-link rail.
// The user's report Thu 17 Dec 2026 ~9 PM WAT: (1) the notification splash
// headers and filter pills sat on the facility brand with dark text, because
// --on-brand resolves to #0F172A for light facility brands; (2) the row of
// added files at the bottom of an open material hugged the left edge and
// students missed it; (3) the copy-link button still responded in the video's
// full view, where the right-hand share rail below the letterboxed video sat
// outside the two shield bands.

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const bell = readFileSync(join(root, 'src/components/student-portal/NotificationsBell.tsx'), 'utf8');
const viewer = readFileSync(join(root, 'src/components/common/MaterialViewer.tsx'), 'utf8');
const lessons = readFileSync(join(root, 'src/components/student-portal/tabs/classes/VideoClassesSection.tsx'), 'utf8');

// 1. notification text on the facility brand is white, never the computed
//    on-brand colour (dark for light brands)
ok(bell.includes('bg-[var(--brand,#0f172a)] text-white px-4 py-3.5 flex items-center justify-between shrink-0'), 'the splash header text is white');
ok(bell.includes('bg-[var(--brand,#0f172a)] text-white px-4 py-3.5 flex items-center gap-3 shrink-0'), 'the All notifications header text is white');
ok(bell.includes("rounded-full bg-[var(--brand,#0f172a)] text-white text-[13px] font-black"), 'the View more button text is white');
ok(bell.includes("'bg-[var(--brand,#0f172a)] text-white' : 'bg-slate-100 text-slate-500"), 'the active history filter pill text is white');
ok(!bell.includes('var(--on-brand'), 'no on-brand text colour remains on the bell');

// 2. the open-material file strip centres for two to four files, keeps its
//    scroll and stays left-aligned from five on
ok(viewer.includes("${files.length >= 2 && files.length <= 4 ? 'justify-center' : ''}"), 'the file strip centres for 2-4 files');
ok(viewer.includes('flex gap-2 overflow-x-auto scrollbar-none p-3 border-t border-white/10 shrink-0'), 'the file strip keeps its scroll and padding');

// 3. the lessons player's full view covers the copy-link rail
ok(lessons.includes("style={{ top: '46%', height: '24%', right: 0, width: '24%', pointerEvents: 'auto' }}"), 'the full view carries the right rail band');
const fsBottom = lessons.match(/FS_BOTTOM_STRIP = (\d+)/);
const fsLeftGap = lessons.match(/FS_LEFT_GAP = (\d+)/);
ok(fsBottom && fsLeftGap && fsBottom[1] === '12' && fsLeftGap[1] === '16', 'the full view keeps the verified timeline and pause/play gaps');

ok(!existsSync(join(root, 'src/components/tos/batch949.test.ts')), 'no batch 949 yet');

console.log(`batch944: ${passed} checks passed`);
process.exit(0);
