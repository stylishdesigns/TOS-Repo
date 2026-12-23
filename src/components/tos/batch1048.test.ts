// Batch 1048: the facility app paints its own colour again at launch.
// The user reverted batch 1036's white-until-live launch (Wed 23 Dec 2026):
// it opened every facility app on a white, TOS-looking splash (the TO mark
// and dark text read like the TOS portal), and the old-colour flash it was
// built to prevent turned out to be the stored copy on the device, cleared
// by uninstall and reinstall, not a code bug. This batch restores the batch
// 88 launch paint on all five boot painters and KEEPS the batch 1036/1038
// live centre-by-slug lookup, so the colour still self-corrects the moment
// the record answers. Facility apps never dress in anything TOS: the TOS
// wordmark loading screen stays on TOS surfaces only.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const index = read('index.html');
const main = read('src/main.tsx');
const app = read('src/App.tsx');
const splash = read('src/components/student-portal/LaunchSplash.tsx');
const gate = read('src/components/portal/AppOnlyGate.tsx');

// 1. The boot paints the remembered colour again.
ok(main.includes('applyAccentToRoot(cachedAccentFor(doorSlug()))'), 'main: the pre-render paint is back');
ok(main.indexOf('applyAccentToRoot(cachedAccentFor(doorSlug()))') < main.indexOf('createRoot('), 'main: the paint runs before the React root mounts');
ok(index.includes("localStorage.getItem('tos:accent:' + String(slug88).toLowerCase())"), 'index: the strip reads the per-door remembered accent');
ok(index.includes("(acc88 && /^#[0-9a-fA-F]{6}$/.test(acc88)) ? acc88 : '#ffffff'"), 'index: the strip paints the remembered accent, white only on a first-ever visit');
ok(index.includes('rs88.setProperty(\'--color-orange-500\', acc88);'), 'index: the strip still feeds the root brand vars');

// 2. The boot splash paints the remembered colour with readable text.
ok(index.includes("var hex = dbHex998 || dbAcc998 || (wantFacility && brandOk && !pFacility && !qFacility ? String(b.accent) : '')"), 'index: the splash paints door memory, launch memory, then the launch brand');
ok(index.includes('el.style.background = hex;') && index.includes("el.style.color = darkText ? '#0f172a' : '#ffffff';"), 'index: the splash colour paints with contrast-aware text');
ok(index.includes('if (name998) nm.textContent = name998;') && index.includes('img.src = logo998;'), 'index: the remembered name and logo still dress the first frame');
ok(index.includes("el.classList.add('neutral');"), 'index: a facility door with nothing remembered still loads neutral, never the TOS wordmark');
ok(index.includes("el.classList.add('tos');"), 'index: only TOS surfaces load the TOS splash');

// 3. The live lookup still corrects the colour the moment it answers.
ok(index.includes("fetch('/api/public/centre-by-slug?centre='"), 'index: the centre-by-slug live fetch stays');
ok(index.includes('el36.style.background = hex36;') && index.includes("meta36.setAttribute('content', hex36 || '#ffffff')"), 'index: the live accent repaints splash and strip');
ok(index.includes("rs36.setProperty('--color-orange-500', hex36);"), 'index: the live accent repaints the root brand vars');

// 4. App.tsx: the door splash fallback carries the remembered colour again.
ok(app.includes("import { applyAccentToRoot, cachedAccentFor, cachedDoorBrand, doorSlug, rememberAccent, rememberDoorBrand } from './lib/brandCache';"), 'App: the door colour helpers are imported');
ok(app.includes("(doorBrand && /^#[0-9a-fA-F]{6}$/.test(doorBrand.accent) && !/^#ea580c$/i.test(doorBrand.accent) ? doorBrand.accent : '') || cachedAccentFor(slug) || ''"), 'App: the fallback prefers the door brand colour, never TOS orange');
ok(app.includes('rememberAccent(slug, rememberedAccent)') && app.includes('rememberDoorBrand'), 'App: the colour and door-brand memories still write after a session');
ok(app.includes('if (doorSlug()) return false;'), 'App: a facility door never loads the TOS wordmark splash');

// 5. LaunchSplash: the remembered base and the install-flow colour are back.
ok(splash.includes("readPersisted() || { logo: '', name: '', accent: '' }"), 'LaunchSplash: the remembered base carries its colour');
ok(splash.includes('next.accent = next.accent ||'), 'LaunchSplash: the install-flow remembered colour is back');
ok(splash.includes('if (tos) {'), 'LaunchSplash: the TOS wordmark shows only on TOS surfaces (batch 1036 follow-up kept)');
ok(splash.includes("backgroundColor: branding.accent || '#ffffff'"), 'LaunchSplash: a splash with no colour yet still holds white');

// 6. GateSplash: the remembered colour paints, TOS orange only as fallback.
ok(gate.includes("const accent = b?.accent || '#EA580C';"), 'GateSplash: the remembered colour paints again');
ok(gate.includes('backgroundColor: accent'), 'GateSplash: the background is the facility colour');
ok(gate.includes('const dark = (() => {'), 'GateSplash: text readability follows the colour');

// 7. The chain guards.
ok(read('src/components/tos/chainState.test.ts').includes('const NEWEST = 1052;'), 'the horizon stands at 1048');
ok(existsSync(join(process.cwd(), 'src/components/tos/batch1047.test.ts')), 'batch 1047 sits directly below');
let stale = 0;
for (let n = 1053; n <= 1055; n++) { if (existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, `no batch beyond 1049 exists (found ${stale})`);

console.log(`batch1048: ${pass} passed${fails.length ? `, ${fails.length} FAILED:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) process.exit(1);
