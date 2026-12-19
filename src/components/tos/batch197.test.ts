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
// Batch 293: the material details sheet is the fourth pop-up in this same
// shape (scrolling overlay, auto-margined card), so the guards count four.
ok('all four video pop-up overlays scroll and keep their scroll inside', admin.split(overlay).length - 1 === 4);
ok('all four video pop-up cards centre with auto margins, not items-center', (admin.match(/m-auto w-full max-w-/g) || []).length === 4 && !admin.includes('md:items-center'));
ok('batch 195 still holds: the form preview iframe stays view-only', (admin.match(/className="w-full h-full pointer-events-none"/g) || []).length === 1);
console.log('batch197: checks done');
