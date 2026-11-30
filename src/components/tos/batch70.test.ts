/**
 * Batch 70: the facility landing's Install button fires the browser's own
 * install pop-up. On Android (Chrome and friends) tapping Install app now
 * fires the native install pop-up straight away, no guide first. On iPhone
 * and iPad, where Safari never offers the pop-up, the button keeps opening
 * the how-to guide. Any browser that has not offered the pop-up at tap time
 * falls back to the guide, and a cancelled pop-up still reloads the page so
 * the pop-up can come back on the next tap.
 */
import { readFileSync } from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const src = readFileSync('src/landing/LandingBody.tsx', 'utf8');

check('iPhone and iPad are detected so the guide stays their route',
  src.includes('const isIOSDevice') && src.includes('/iphone|ipad|ipod/i'));
check('the header Install button no longer opens the guide directly',
  !src.includes('onClick={openInstall}') && src.includes('onClick={handleInstall}'));
check('the button fires the native install pop-up on Android',
  /handleInstall[\s\S]*?await doInstall\(\)/.test(src));
check('a browser that has not offered the pop-up falls back to the guide',
  src.includes("if (outcome === 'none') openInstall();"));
check('iPhone goes straight to the how-to guide',
  src.includes('if (isIOSDevice()) { openInstall(); return; }'));
check('doInstall reports its outcome instead of only mutating state',
  src.includes(": Promise<'installed' | 'dismissed' | 'none'>"));
check('the guide still carries its own Install button wired to the same flow',
  src.includes('onInstall={doInstall}'));
check('a cancelled pop-up still reloads into a fresh page on the next tap',
  /handleInstall[\s\S]*?reloadForFreshInstallPrompt\(\)/.test(src));
check('the busy state still shows while the app installs',
  src.includes("busy ? 'Installing…' : 'Install app'"));

console.log(failed === 0 ? 'batch70: all checks pass' : `batch70: ${failed} failing`);
if (failed > 0) process.exit(1);
