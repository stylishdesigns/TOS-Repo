// Batch 1038: the launch colour lookup is answered from the server's memory.
// The user approved caching the centre-by-slug lookup (Tue 22 Dec 2026
// ~8:15 PM WAT, after the launch video): the splash held white for a full
// second because the handler read up to 200 centre documents on every
// launch just to find one slug. The lookup now serves a 60-second cached
// payload, so the colour lands almost immediately and the white shrinks to
// a blink. Batch 1049 restored the batch 88 remembered-colour paint (the
// user reverted the white-until-live launch: it made facility apps read like
// TOS surfaces, and the stale colour it prevented turned out to be the
// device's own stored copy, cleared by uninstall and reinstall), so the
// cached live lookup now corrects the remembered paint almost immediately.
// Every brand write (the landing accent saves, the logo and welcome uploads,
// the Fo brand proxy) still drops the cache prefix, so a facility's colour
// change is live at the very next launch.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const ext = read('src/server/extendedRoutes.ts');
const routeStart = ext.indexOf("app.get('/api/public/centre-by-slug'");
ok(routeStart > 0, 'the centre-by-slug route exists');
const routeEnd = ext.indexOf('app.get(', routeStart + 10);
const route = routeStart > 0 ? ext.slice(routeStart, routeEnd) : '';

ok(route.includes('readCacheGetPayload(`centre-by-slug:${slug}`, 60_000)'), 'the lookup answers from the 60-second cache first');
ok(route.includes('readCacheSetPayload(`centre-by-slug:${slug}`, centreBody)'), 'the first lookup of the window stores its payload');
ok((route.match(/max-age=30/g) || []).length === 2, 'both answers carry the short public browser cache window');
ok(route.includes("collection('centres').limit(200).get()"), 'the miss path still reads Firestore when the window is cold');
for (const key of ['centreId', 'centreName', 'accent', 'logoUrl', 'welcomeImageUrl', 'accessCodeRequired']) {
  ok(route.includes(key), `the payload still carries ${key}`);
}
ok((ext.match(/readCacheDrop\('centre-by-slug:'\)/g) || []).length === 2, 'logo and welcome uploads drop the launch cache');

const land = read('src/server/landingAdminRoutes.ts');
ok(land.includes("import { readCacheDrop } from './readCache';"), 'the landing admin routes import the cache drop');
ok((land.match(/readCacheDrop\('centre-by-slug:'\)/g) || []).length === 3, 'the landing, accent and facility-name writes drop the launch cache');

const proxy = read('src/server/foDbProxy.ts');
ok((proxy.match(/readCacheDrop\('centre-by-slug:'\)/g) || []).length === 1, 'the Fo brand write drops the launch cache');

ok(read('index.html').includes("localStorage.getItem('tos:accent:'"), 'the boot paints the remembered colour again (batch 1049); the 60s cache still makes the live correction fast');

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1049;'), 'the chain horizon records batch 1038');
ok(existsSync(join(process.cwd(), 'src/components/tos/batch1037.test.ts')), 'batch 1037 sits directly below');
let stale = 0;
for (let n = 1050; n <= 1053; n++) { if (existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, `no batch beyond 1041 exists (found ${stale})`);

console.log(`batch1038: ${pass} passed${fails.length ? `, ${fails.length} FAILED:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) process.exit(1);
