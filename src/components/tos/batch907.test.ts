// Batch 907: two student-facing fixes. The class rating sheet puts the
// topic on its own line under the subject and shows it in full (no
// ellipsis, long topics wrap), and the facility logo on the sign-in page
// fills its square tile (object-cover) instead of letterboxing into a
// portrait strip.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const sheet = read('src/components/student-portal/tabs/classes/ClassRatingSheet.tsx');
const auth = read('src/components/auth/AuthPortal.tsx');

// 1. the rating sheet shows the topic in full under the subject
ok(sheet.includes('<h2 className="text-xl font-extrabold text-[#0F172A] tracking-tight leading-snug mt-0.5">'), 'the subject heading no longer truncates');
ok(sheet.includes('{slot.subject}'), 'the heading renders the subject alone');
ok(!sheet.includes('{slot.subject} {slot.topic'), 'the old subject · topic one-liner is gone');
ok(!sheet.includes("slot.topic ? `· ${slot.topic}` : ''"), 'the dot separator joined the topic into the heading');
ok(sheet.includes("{slot.topic && ("), 'the topic renders under the subject');
ok(sheet.includes('break-words'), 'long topics wrap instead of clipping');
ok(!sheet.includes('line-clamp'), 'no line clamp on the topic either');
ok(sheet.includes("text-sm font-bold text-[#334155] leading-snug mt-0.5 break-words"), 'the topic line keeps the sheet type scale');

// 2. the sign-in logo fills its square tile
ok(auth.includes('className="w-24 h-24 rounded-2xl object-cover bg-white p-2 mx-auto mb-4 shadow-lg"'), 'the sign-in logo fills the square tile');
ok(!auth.includes('alt="Facility logo" className="w-24 h-24 rounded-2xl object-contain'), 'the portrait letterbox is gone');

// 3. chain guards realigned to 910
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905', 'batch906']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 910 yet'"), `${n}: ahead-guard moved to 910`);
}
ok(!existsSync(join(root, 'src/components/tos/batch910.test.ts')), 'no batch 910 yet');

console.log(`batch907: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log(`  FAIL: ${f}`)); process.exit(1); }
