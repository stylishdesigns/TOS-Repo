// Batch 943: the notification splash headers wear the facility brand and the
// View more button hugs its text. Batch 944 moved the header and filter
// text to plain white: --on-brand resolves dark on light facility brands.
// The user's request Thu 17 Dec 2026: the notification bottom-splash popup
// header sat on a dark background no matter the facility's colour, and the
// View more button stretched edge to edge instead of wrapping its label.

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const bell = readFileSync(join(root, 'src/components/student-portal/NotificationsBell.tsx'), 'utf8');

// 1. the splash header paints the facility brand
ok(bell.includes('bg-[var(--brand,#0f172a)] text-white px-4 py-3.5 flex items-center justify-between shrink-0'), 'the splash header is facility-branded (batch 944: the text went white)');
// 2. the history screen it opens matches
ok(bell.includes('bg-[var(--brand,#0f172a)] text-white px-4 py-3.5 flex items-center gap-3 shrink-0'), 'the All notifications header is facility-branded (batch 944: the text went white)');
// 3. no dark notification header survives
ok(!bell.includes('bg-slate-950 text-white px-4 py-3.5'), 'no dark notification header remains');
// 4. header titles inherit on-brand instead of hardcoded white
ok(!bell.includes('font-black text-white">Notifications'), 'the splash title carries no hardcoded white');
ok(!bell.includes('font-black text-white">All notifications'), 'the history title carries no hardcoded white');
// 5. View more hugs its text
ok(bell.includes('inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[var(--brand,#0f172a)]'), 'View more wraps only its label');
ok(!bell.includes('w-full py-3 rounded-2xl'), 'the full-width View more bar is gone');
// 6. the footer centres the button
ok(bell.includes('shrink-0 border-t border-slate-100 p-3 bg-white flex justify-center'), 'the View more footer centres the button');
// 7. the bell badge and the dim overlay stay untouched
ok(bell.includes('border-2 border-slate-950'), 'the bell badge ring is untouched');
ok(bell.includes('bg-slate-950/60 backdrop-blur-sm'), 'the splash dim overlay is untouched');

ok(!existsSync(join(root, 'src/components/tos/batch945.test.ts')), 'no batch 945 yet');

console.log(`batch943: ${passed} checks passed`);
process.exit(0);
