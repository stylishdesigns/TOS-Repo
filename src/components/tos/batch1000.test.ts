// BATCH 1000: the facility door paints its own brand at first paint. On a
// refresh of /c/<slug> (or any facility door), the boot splash used to sit
// neutral white until the app fetched the centre: white spinner first, then
// the facility's name and colour. Now the device remembers each door's brand
// the last time it was opened (name, logo URL, accent) and the boot splash
// paints that remembered brand the moment the page loads, while the fetch
// confirms or corrects it underneath.

import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const brandCache = readFileSync(join(root, 'src/lib/brandCache.ts'), 'utf8');
const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
const appContext = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
const chainState = readFileSync(join(root, 'src/components/tos/chainState.test.ts'), 'utf8');

// 1. brandCache remembers the door's brand and hands it back.
ok(brandCache.includes('rememberDoorBrand'), 'brandCache: rememberDoorBrand exists');
ok(brandCache.includes('cachedDoorBrand'), 'brandCache: cachedDoorBrand exists');
ok(brandCache.includes("tos:door-brand:"), 'brandCache: the per-door key');

// 2. App writes the remembered brand on every facility load.
ok(app.includes('rememberDoorBrand'), 'App: the door brand writer runs');
ok(app.includes('cachedDoorBrand'), 'App: the splash falls back to the remembered door brand');

// 3. The app context keeps the remembered brand current (centre fetch + chat listener).
ok(appContext.includes('rememberDoorBrand'), 'AppContext: centre loads refresh the door brand');

// 4. The boot splash paints the remembered door brand at first paint.
ok(indexHtml.includes('tos:door-brand:'), 'index.html: the boot splash reads the remembered door brand');
ok(indexHtml.includes('db998.name') && indexHtml.includes('if (db998.name) nm.textContent'), 'index.html: the remembered name paints on white, the live lookup repaints it (batch 1036)');
ok(indexHtml.includes('img.src = String(db998.logo)') && indexHtml.includes('img36.src = String(d.logoUrl)'), 'index.html: the remembered logo paints on white and the live lookup repaints it (batch 1036)');

// 5. The chain horizon stands at 1000.
ok(/const NEWEST = 10[0-9][0-9];/.test(chainState), 'the chain horizon stands at 1000 or later');

console.log(`chainState: horizon 1000\nbatch1000: ${fails.length ? `${fails.length} failed` : 'all checks passed'} (${pass})`);
if (fails.length) { fails.forEach((f) => console.log('FAIL ' + f)); process.exit(1); }
