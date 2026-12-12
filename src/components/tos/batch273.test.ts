// Batch 273: the slip headers show the facility's own logo, not a hardcoded 'EX'.
// Four surfaces carried the same hardcoded 'EX' tile: the student CBT result
// slip (the Performance Analytics pop-up), the tutor's Student Result slip,
// the student digital ID card and the PWA install guide. Each now renders the
// facility's own logo and falls back to the facility's own initials, so every
// facility stays white-labelled.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };
const hasStandaloneEX = (s: string) => /^\s*EX\s*$/m.test(s);

const cbt = readFileSync('src/components/student-portal/tabs/CbtTab.tsx', 'utf8');
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
const profile = readFileSync('src/components/student-portal/tabs/ProfileTab.tsx', 'utf8');
const pwa = readFileSync('src/components/pwa/PWAInstallButton.tsx', 'utf8');

const LOGO = 'activeCentre?.logoUrl || activeCentre?.branding?.logo || activeCentre?.branding?.logoUrl';
const IMG = '<img src={centreLogo} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />';

// 1. The student CBT result slip (the Performance Analytics pop-up).
ok(cbt.includes(LOGO), 'the student CBT slip resolves the facility logo');
ok(cbt.includes('const centreInitials'), 'the student CBT slip falls back to the facility initials');
ok(cbt.includes(IMG), 'the student CBT slip renders the logo image');
ok(!hasStandaloneEX(cbt), 'no hardcoded EX text left in the student CBT slip');

// 2. The tutor's Student Result slip.
ok(tutor.includes(LOGO), 'the tutor result slip resolves the facility logo');
ok(tutor.includes('const centreInitials'), 'the tutor result slip falls back to the facility initials');
ok(!hasStandaloneEX(tutor), 'no hardcoded EX text left in the tutor result slip');

// 3. The student digital ID card.
ok(profile.includes(LOGO), 'the digital ID card resolves the facility logo');
ok(profile.includes(IMG), 'the digital ID card renders the logo image');
ok(!hasStandaloneEX(profile), 'no hardcoded EX text left in the digital ID card');

// 4. The PWA install guide.
ok(pwa.includes("import { useApp } from '../../context/AppContext';"), 'the install guide reads the app context');
ok(pwa.includes(IMG), 'the install guide renders the logo image');
ok(!hasStandaloneEX(pwa), 'no hardcoded EX text left in the install guide');

// 5. Guard: nothing newer hides in the files this batch touched.
const guarded = ['src/components/student-portal/tabs/CbtTab.tsx', 'src/components/tutor-portal/tabs/AssessmentTab.tsx', 'src/components/student-portal/tabs/ProfileTab.tsx', 'src/components/pwa/PWAInstallButton.tsx'];
let newer = 0;
for (const f of guarded) {
  // Batch 314 realigned: the scan now flags 315+ (batch 314's subjects-only
  // rule now lives in CbtTab.tsx).
  if (/Batch\s*315|Batch\s*31[6-9]|Batch\s*3[2-9][0-9]|Batch\s*4[0-9][0-9]/.test(readFileSync(f, 'utf8'))) newer += 1;
}
ok(newer === 0, 'no batch 315+ refs');

console.log(`batch273: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
