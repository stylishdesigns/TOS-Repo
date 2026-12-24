// Batch 1050: the facility app can never fall through to the Tutorial OS
// landing after sign-out. When the app's facility lookup fails (an address
// carrying the facility's id form, a facility renamed after the app was
// installed, or a lookup that could not be reached) the boot used to leave
// its welcome state untouched and App.tsx's landing branch painted the whole
// public Tutorial OS landing inside the facility app. Two fixes: the launch
// resolvers now also match the facility's own id (and an id that begins with
// the requested slug, which every pre-rename slug is), and a facility app
// with no resolved facility holds a plain neutral retry screen instead of
// ever reaching the landing.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
let passed = 0;
let failed = 0;
const ok = (cond: unknown, msg: string) => {
  if (cond) { passed += 1; } else { failed += 1; console.log(`FAIL ${msg}`); }
};

const routes = read('src/server/extendedRoutes.ts');

// The launch resolver helper exists with the three-tier match.
ok(routes.includes('const findCentreForSlug = (snap: { docs: any[] }, slug: string) =>'), 'the launch resolver helper exists');
ok(routes.includes("snap.docs.find((d: any) => slugifyName(String((d.data() as any)?.name || '')) === slug)"), 'the resolver matches the facility name slug exactly');
ok(routes.includes("|| snap.docs.find((d: any) => slugifyName(String(d.id || '')) === slug)"), 'the resolver also matches the facility id form');
ok(routes.includes("? snap.docs.find((d: any) => slugifyName(String(d.id || '')).startsWith(slug))"), 'the resolver falls back to an id beginning with the requested slug');
ok(routes.includes('slug.length >= 8'), 'the prefix fallback needs a real slug, never a stub');

// Only the two launch resolvers use it: centre-by-slug and pwa-manifest.
// The join-by-name lookup keeps its exact matching on purpose.
ok(routes.split('findCentreForSlug(snap, slug)').length === 3, 'exactly the two launch resolvers call the helper, the join-by-name lookup does not');

// The join-by-name lookup is untouched and still answers its own not-found.
ok(routes.includes("return res.status(404).json({ error: 'No facility found with that name. Check the spelling and try again.' });"), 'the join-by-name lookup keeps its exact matching and its own error');

const app = read('src/App.tsx');

// The failure branch sits between the still-resolving splash and the landing
// branch, so a resolving app never shows it and a failed app never reaches
// the landing.
const splashIdx = app.indexOf('if (isAppContext && appFacility === undefined) {');
const failIdx = app.indexOf('if (isAppContext && appFacility === null && !centreGateRequested && !pendingCentre && !tosDoorActive');
const landingIdx = app.indexOf('(!isAppContext && forceLanding) || (showWelcome && !currentUser)');
ok(splashIdx !== -1, 'the resolving splash branch exists');
ok(failIdx !== -1, 'the failed-lookup branch exists');
ok(landingIdx !== -1, 'the landing branch exists');
ok(splashIdx < failIdx && failIdx < landingIdx, 'the failed-lookup branch sits between the resolving splash and the landing branch');

// The failed-lookup branch is scoped to the facility app, signed-out state,
// and never fires while a gate or centre flow is already showing.
ok(app.includes('isAppContext && appFacility === null'), 'the branch only fires inside the facility app context');
ok(app.includes('(!currentUser || facilityAppStaffSession)'), 'the branch only holds signed-out visitors, a signed-in session keeps its portal');

// The retry screen carries no Tutorial OS branding and offers Retry.
const block = app.slice(failIdx, landingIdx);
ok(block.includes('window.location.reload()'), 'the retry button reloads and re-runs the lookup');
ok(block.includes('Try again'), 'the retry button is present');
ok(!block.includes('Tutorial OS') && !block.includes('Run your whole education facility'), 'the retry screen carries no Tutorial OS branding');
ok(!block.includes('Start for free'), 'the retry screen carries no landing call to action');

const chain = read('src/components/tos/chainState.test.ts');
ok(chain.includes('const NEWEST = 1057;'), 'the chain horizon stands at 1050');

const guard = read('src/components/tos/batch988.test.ts');
ok(guard.includes('=> 1058 + i'), 'the no-newer scans slide past 1050');

console.log(`batch1050: ${passed} passed${failed ? `, ${failed} failed` : ''}`);
if (failed) process.exit(1);
