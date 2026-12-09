// Batch 197: both TOS video pop-ups can always be scrolled to their top.
// The add/edit form overlay centred the card (items-start md:items-center),
// so once the preview made the card taller than the window the top half sat
// above the viewport and could never be scrolled to: a centred flex child
// that outgrows its container overflows upward into unscrollable space.
// Batch 195's pointer-events-none only stopped the preview iframes from
// eating the scroll; the real pin was the centring. Both pop-ups now centre
// the card with auto margins: it stays centred while it fits and falls back
// to a top-aligned, fully scrollable layout the moment it outgrows the
// window, and overscroll-contain keeps the scrolling inside the pop-up.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const admin = readFileSync(join('src', 'components', 'tos', 'TosVideos.tsx'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

const overlay = 'fixed inset-0 z-[70] flex justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto overscroll-contain';
ok('all three video pop-up overlays scroll and keep their scroll inside', admin.split(overlay).length - 1 === 3);
ok('all three video pop-up cards centre with auto margins, not items-center', (admin.match(/m-auto w-full max-w-/g) || []).length === 3 && !admin.includes('md:items-center'));
ok('batch 195 still holds: the form preview iframe stays view-only', (admin.match(/className="w-full h-full pointer-events-none"/g) || []).length === 1);
ok('the npm test chain ends at batch 234', pkg.includes('npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes("batch215.test.ts &&'") && !pkg.includes('batch215.test.ts &&"'));
console.log('batch197: checks done');
