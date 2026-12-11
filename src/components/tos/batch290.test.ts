// Batch 290: favourites for study materials and video lessons, from the
// owner's Friday ask. A star beside each shrunken search bar opens the
// saved list as a popup reusing the same cards; the star lives under the X
// on the material details sheet and in the zoom pill's old top-right spot
// in the viewer (the zoom pill moved to the top-left); an opened video's
// details carry a star row at the bottom; every save and removal confirms
// with a toast. Favourites ride two arrays on the student's own record
// (favouriteMaterials, favouriteVideos) through the students-only
// /api/student/favourites routes, so the same list follows the student on
// any device and no rules publish is needed.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const server = readFileSync('src/server/extendedRoutes.ts', 'utf8');
ok(server.includes("app.get('/api/student/favourites'"), 'the favourites read route exists');
ok(server.includes("app.post('/api/student/favourites'"), 'the favourites toggle route exists');
ok(server.includes("'favouriteMaterials'") && server.includes("'favouriteVideos'"), 'favourites ride two arrays on the student record');
ok(server.includes('No student record is linked to this sign-in.'), 'the toggle refuses callers with no student record');
ok(server.includes("kind !== 'material' && kind !== 'video'"), 'the toggle only accepts the two kinds');
ok(server.includes('/^[a-zA-Z0-9_-]{1,128}$/.test(id)'), 'the toggle validates the saved id');

const mats = readFileSync('src/components/student-portal/tabs/classes/StudyMaterialsSection.tsx', 'utf8');
ok(mats.includes('<div className="flex items-center gap-2">'), 'the search bar and star share one row');
ok(mats.includes('relative flex-1 min-w-0'), 'the search field shrinks to make room');
ok(mats.includes('aria-label="Open saved materials"'), 'the star beside search opens the saved list');
ok(mats.includes("saved ? 'Saved to favourites' : 'Removed from favourites'"), 'the toast names both directions');
ok(mats.includes('toggleMaterialFavourite(readingMaterial)'), 'the details sheet star toggles under the X');
ok(mats.includes('flex flex-col gap-2 shrink-0'), 'the close button stacks with the star');
ok(mats.includes('No favourites yet'), 'the empty saved list says so plainly');
ok(mats.includes("body: JSON.stringify({ kind: 'material', id, saved })"), 'material toggles post as material kind');
ok(mats.includes("isFavourite={viewing ? favMaterials.has(String(viewing.id || '')) : false}"), 'the viewer learns the saved state');
ok(mats.includes('onToggleFavourite={viewing ? () => toggleMaterialFavourite(viewing) : undefined}'), 'the viewer star toggles the same set');
ok(mats.includes('favouriteMaterials.filter') || mats.includes('mergedMaterials.filter((m) => favMaterials.has'), 'the saved list filters the merged list');
ok(mats.includes('onClick={() => { setFavsOpen(false); setReadingMaterial(material); }}'), 'a saved card opens the details sheet');

const viewer = readFileSync('src/components/common/MaterialViewer.tsx', 'utf8');
ok(viewer.includes('absolute top-2 left-2 sm:top-3 sm:left-3'), 'the zoom pill moved to the top-left');
ok(!viewer.includes('absolute top-2 right-2 sm:top-3 sm:right-3 z-20 flex items-center'), 'the zoom pill left its old top-right spot');
ok(viewer.includes("isFavourite ? 'Remove from favourites' : 'Save to favourites'"), 'the viewer star names both directions');
ok(viewer.includes("isFavourite ? 'fill-amber-400 text-amber-400' : ''"), 'the viewer star fills amber when saved');
ok(viewer.includes('onToggleFavourite && ('), 'the viewer star only renders with a toggle');

const vids = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');
ok(vids.includes('aria-label="Open saved videos"'), 'the star beside the video search opens the saved list');
ok(vids.includes("body: JSON.stringify({ kind: 'video', id, saved })"), 'video toggles post as video kind');
ok(vids.includes("{favVideos.has(v.id) ? 'Saved to favourites' : 'Add to favourites'}"), 'the opened details carry the star row');
ok(vids.includes('e.stopPropagation(); toggleVideoFavourite(v);'), 'the video star row does not toggle the details');
ok(vids.includes('No favourites yet'), 'the video saved list has its empty state');
ok(vids.includes('thumbUrl(vid)'), 'the saved videos popup reuses the thumbnails');
ok(vids.includes('onClick={() => { setFavsOpen(false); setWatching(v); }}'), 'a saved video row opens the player');
ok(vids.includes("'bg-slate-800/80 border-slate-700 text-slate-300 hover:border-slate-500'"), 'the video star button follows dark mode');

// Chain placement: batch 290 is the newest test in the chain.
for (const gn of ['276', '277', '281', '282', '283', '284', '285', '288', '289']) {
  const g = readFileSync(`src/components/tos/batch${gn}.test.ts`, 'utf8');
  ok(g.includes('beyond 300 exists yet') && g.includes('301 + i'), `batch${gn} guard moved to 300`);
}
ok(!Array.from({ length: 24 }, (_, i) => 301 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 300 exists yet');

if (fails.length) { console.error(`batch290: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch290: ${pass} passed`);
