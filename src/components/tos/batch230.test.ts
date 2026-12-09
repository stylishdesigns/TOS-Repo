// Batch 230: the greeting cards get their text centred and the profile
// picture becomes a proper circle.
//
// The batch 227 greeting cards filled the card's left edge with the profile
// photo top to bottom and sat every line of text against the right margin:
// the tall crop made every picture look zoomed in and the text huddled on
// one side. All three portals (student, tutor, admin) now show the photo as
// a round avatar filled with object-cover, and the greeting, the name, the
// date and the tag lines sit centred.

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const studentHome = p('src/components/student-portal/tabs/HomeTab.tsx');
const tutorHome = p('src/components/tutor-portal/tabs/HomeTab.tsx');
const adminDash = p('src/components/dashboard/DashboardOverview.tsx');

// 1. the student card: round photo, centred text
const stuCard = studentHome.slice(studentHome.indexOf('Student Hero Welcome Card'), studentHome.indexOf('Attendance Check Card'));
ok(stuCard.includes('relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-full overflow-hidden border-2 border-orange-500/70'), 'the student photo is a round avatar');
ok(stuCard.includes('absolute inset-0 w-full h-full object-cover'), 'the student photo fills its circle with object-cover');
ok(stuCard.includes('flex items-center gap-5 px-5 py-5'), 'the student card lays out avatar and text side by side');
ok(stuCard.includes('<div className="text-center">'), 'the student greeting block sits centred');
ok(stuCard.includes('justify-center gap-1'), 'the student date line centres its icon and text');
ok(stuCard.includes('mt-auto pt-4 flex justify-center'), 'the programme tag still closes the student card bottom centre');
ok(!stuCard.includes('flex items-stretch'), 'the old full-height photo strip is gone from the student card');
ok(!stuCard.includes('border-r-2 border-orange-500/70'), 'the old left-edge border is gone from the student card');
ok(!stuCard.includes('text-right'), 'no right-aligned text is left in the student card');

// 2. the tutor card: round photo, centred text
const tutCard = tutorHome.slice(tutorHome.indexOf('Tutor Hero Welcome Card'), tutorHome.indexOf('1b. Pay flash'));
ok(tutCard.includes('relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-full overflow-hidden border-2 border-orange-500/70'), 'the tutor photo is a round avatar');
ok(tutCard.includes('absolute inset-0 w-full h-full object-cover'), 'the tutor photo fills its circle with object-cover');
ok(tutCard.includes('flex items-center gap-5 px-5 py-5'), 'the tutor card lays out avatar and text side by side');
ok(tutCard.includes('<div className="text-center">'), 'the tutor greeting block sits centred');
ok(tutCard.includes('justify-center gap-1'), 'the tutor date line centres its icon and text');
ok(tutCard.includes('bg-slate-50 flex items-center justify-center text-2xl font-black'), 'the initials fallback fills the round avatar');
ok(!tutCard.includes('flex items-stretch'), 'the old full-height photo strip is gone from the tutor card');
ok(!tutCard.includes('border-r-2 border-orange-500/70'), 'the old left-edge border is gone from the tutor card');
ok(!tutCard.includes('text-right'), 'no right-aligned text is left in the tutor card');

// 3. the admin card: round photo, centred text
const admCard = adminDash.slice(adminDash.indexOf('admin-greeting-card'), adminDash.indexOf('My Pay flash'));
ok(admCard.includes('relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-full overflow-hidden border-2 border-orange-600/70'), 'the admin photo is a round avatar');
ok(admCard.includes('absolute inset-0 w-full h-full object-cover'), 'the admin photo fills its circle with object-cover');
ok(admCard.includes('flex items-center gap-5 px-6 py-6 sm:px-7 sm:py-7'), 'the admin card lays out avatar and text side by side');
ok(admCard.includes('justify-center gap-2.5'), 'the admin badge row centres');
ok(admCard.includes('tracking-tight flex flex-wrap items-center justify-center gap-2'), 'the admin greeting centres');
ok(admCard.includes('text-[15px] font-bold text-slate-700 mt-2 leading-relaxed text-center'), 'the admin snapshot line sits centred');
ok(admCard.includes('pt-4 flex justify-center'), 'the session tag still closes the admin card bottom centre');
ok(!admCard.includes('flex items-stretch'), 'the old full-height photo strip is gone from the admin card');
ok(!admCard.includes('border-r-2 border-orange-600/70'), 'the old left-edge border is gone from the admin card');
ok(!admCard.includes('leading-relaxed text-right'), 'the admin snapshot line is no longer right-aligned');

// 4. the npm test chain ends at batch 234
const pkg = p('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(239|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

console.log(`\nbatch230: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
