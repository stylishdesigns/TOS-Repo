// Batch 1036 guard, realigned by batch 1049: the launch paint is the batch 88
// behaviour again. Batch 1036 stopped every boot painter from painting the
// colour the device remembers, so a facility app opened on a white,
// TOS-looking splash until the live lookup answered; the user reverted it
// (Wed 23 Dec 2026), finding the old-colour flash it aimed at was the device's
// own stored copy (uninstall and reinstall clears it), not a code bug. Batch
// 1049 restores the remembered paint everywhere and KEEPS the live
// centre-by-slug lookup painting the real colour the moment it answers, so a
// first-ever visit and a just-changed colour still self-correct.
// (The original batch 1036 header follows, for the record it still makes.)
// The user's report (Tue 22 Dec 2026 ~4:15 PM WAT, Drive video): whenever a
// facility changes its banner colour, every launch paints the OLD colour
// first (blue in the video) and only then the new one (green). Root cause:
// five boot painters read the colour the DEVICE remembers (index.html strip
// + splash, main.tsx's pre-render paint, App.tsx's door splash fallback,
// LaunchSplash's remembered base, AppOnlyGate's gate splash). After a change
// every device still holds the old colour in those memories, so each cold
// start flashed it before the live record landed. Earlier fixes (293, 996,
// 998) synced the memories AFTER a session, which cleaned the second launch
// but never the first. The fix: the boot never paints a remembered colour.
// The splash holds the facility's name and logo on white, and a live lookup
// (/api/public/centre-by-slug) paints the real colour the moment it answers,
// so the new colour shows as fast as the network allows and the old one is
// never remembered anywhere.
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

// 1. The boot strip never paints a remembered colour.
ok(index.includes("localStorage.getItem('tos:accent:' + String(slug88).toLowerCase())"), 'index: the boot strip reads the remembered accent again (batch 1049)');
ok(!index.includes("localStorage.getItem('tos:launch-brand')") === false || index.includes('var meta88'), 'index: strip script intact');
ok(index.includes("(acc88 && /^#[0-9a-fA-F]{6}$/.test(acc88)) ? acc88 : '#ffffff'"), 'index: the remembered accent paints the strip, white only when nothing is remembered');

// 2. The splash paints the door's remembered name and logo only, never a colour.
ok(index.includes("var hex = dbHex998 || dbAcc998 || (wantFacility && brandOk && !pFacility && !qFacility ? String(b.accent) : '')"), 'index: the splash paints the remembered colour again (batch 1049)');
ok(index.includes("localStorage.getItem('tos:accent:' + slugKey998)"), 'index: the splash reads the per-door colour cache again (batch 1049)');
ok(index.includes("localStorage.getItem('tos:door-brand:'"), 'index: the door name/logo memory still dresses the splash');
ok(index.includes('el.style.background = hex;') && index.includes("el.style.color = darkText ? '#0f172a' : '#ffffff';"), 'index: the splash paints the colour with readable text (batch 1049)');

// 3. The live lookup paints the real colour the moment it answers.
ok(index.includes("fetch('/api/public/centre-by-slug?centre='"), 'index: the splash fetches the facility record live');
ok(index.includes('el36.style.background = hex36;'), 'index: the live accent paints the splash background');
ok(index.includes("meta36.setAttribute('content', hex36 || '#ffffff')"), 'index: the live accent paints the browser strip');
ok(index.includes("rs36.setProperty('--color-orange-500', hex36);"), 'index: the live accent paints the root brand vars');
ok(index.includes('if (nm36 && d.centreName) nm36.textContent = String(d.centreName);'), 'index: the live name outranks the memory');

// 4. main.tsx never paints a remembered colour before the app renders.
ok(main.includes('applyAccentToRoot(cachedAccentFor(doorSlug()))') && main.indexOf('applyAccentToRoot(cachedAccentFor(doorSlug()))') < main.indexOf('createRoot('), 'main: the remembered paint runs before the app renders again (batch 1049)');
ok(main.includes("Batch 88: paint the facility's remembered colour"), 'main: the batch 88 paint is documented in place');

// 5. App.tsx: the door splash fallback carries the name and logo only.
ok(app.includes('cachedAccentFor'), 'App: the door colour helper is imported and used again (batch 1049)');
ok(app.includes("accent, logoUrl: String(doorBrand?.logo || '')"), 'App: the door splash fallback carries the remembered colour');
ok(app.includes('cachedDoorBrand'), 'App: the door name/logo memory still feeds the splash');

// 6. LaunchSplash: the remembered base and the install-flow memory carry no colour.
ok(splash.includes("readPersisted() || { logo: '', name: '', accent: '' }"), 'LaunchSplash: the remembered base carries its colour again (batch 1049)');
ok(splash.includes('next.accent = next.accent ||'), 'LaunchSplash: the install-flow remembered colour is back (batch 1049)');
ok(splash.includes('? String(brandAccent)'), 'LaunchSplash: the live accent still colours the splash');

// 7. The gate splash holds white, never a remembered colour.
ok(gate.includes("b?.accent || '#EA580C'"), 'GateSplash: the remembered colour paints again, TOS orange only when nothing is remembered (batch 1049)');

// Batch 1036 follow-up (the user's launch report Tue 22 Dec ~7 PM WAT): the
// splash's TOS-mode branch caught every facility door whose colour had not
// landed yet, so Tutorial OS's own wordmark loading screen appeared between
// the boot and the live colour. The wordmark now shows only on TOS's own
// surfaces; a facility splash with no colour yet holds the facility's name
// and logo on white.
ok(!splash.includes('tos || !branding.accent'), 'LaunchSplash: the TOS wordmark no longer catches the facility splash before its colour lands');
ok(splash.includes('if (tos) {'), 'LaunchSplash: the TOS wordmark shows only on TOS surfaces');
ok(splash.includes("backgroundColor: branding.accent || '#ffffff'"), 'LaunchSplash: a facility splash with no colour yet holds white');
ok(splash.includes('const dark = !branding.accent || readableOn(branding.accent)'), 'LaunchSplash: no colour yet means dark text and dots on white');

ok(gate.includes('const dark = (() => {') && gate.includes('backgroundColor: accent'), 'GateSplash: the colour paints and text readability follows it (batch 1049)');

// 8. The chain guards.
ok(read('src/components/tos/chainState.test.ts').includes('const NEWEST = 1055;'), 'the horizon stands at 1037');
let stale = 0;
for (let n = 1056; n <= 1057; n++) { if (existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, `no batch beyond 1041 exists (found ${stale})`);

console.log(`batch1036: ${pass} passed${fails.length ? `, ${fails.length} FAILED:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) process.exit(1);
