// Batch 93: the phone-browser strip (the coloured band behind the address
// bar) follows the facility's own colour on every facility surface. It used
// to flash Tutorial OS orange at boot and then settle near-black, because
// the app's theme setter ignored whatever colour it was given and always
// painted slate-950. Now: the boot paints the remembered facility accent
// straight away on a facility door (neutral white on a first-ever visit,
// like the splash), the app setter paints the accent it is given and never
// paints dark, and a repaint of the colour already showing is skipped, so
// the strip never cycles colours again.

import { readFileSync } from 'fs';
const root = process.cwd();

let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failures++; };

const brand = readFileSync(`${root}/src/lib/brand.ts`, 'utf8');
check('the theme setter paints the accent it is given', brand.includes('meta.content = next;'));
check('the forced dark strip colour is gone', !brand.includes('#020617'));
check('an unknown accent paints nothing, keeping the boot paint', brand.includes('if (!isBrandHex(accent)) return;'));
check('a repaint of the colour already showing is skipped', brand.includes("meta.content.toLowerCase() === next.toLowerCase()"));

const index = readFileSync(`${root}/index.html`, 'utf8');
check('the boot paints the browser strip on a facility door', index.includes('meta88') && index.includes("meta[name=\"theme-color\"]"));
check('a first-ever facility visit loads the strip neutral white', index.includes("? acc88 : '#ffffff'"));
check('the remembered facility accent paints the strip straight away (batch 1048)', index.includes("(acc88 && /^#[0-9a-fA-F]{6}$/.test(acc88)) ? acc88 : '#ffffff'"));
check('the strip paint sits inside the facility-door gate', index.indexOf('meta88') > index.indexOf('wantFacility88 = '));
check('TOS surfaces keep their orange: the boot returns before painting their strip', /if \(tosRoute88\) return;[\s\S]*?var hint88/.test(index) && index.indexOf('if (tosRoute88) return;') < index.indexOf('meta88'));
check('the root colour paint still runs when the accent is known', index.includes('color-mix(in oklab'));

if (failures) { console.log(`BATCH93 FAILED (${failures})`); process.exit(1); }
console.log('BATCH93 OK');
