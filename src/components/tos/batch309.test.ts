// Batch 309: stray text leaves the student's academic details and the admin
// student detail card.
//
// The user's Sat 12 Dec report: stray text at the top of the students'
// academic details. Two leaks found and closed. First, four raw // comment
// lines sat inside the Academic Details modal's view card in MoreTab.tsx
// (batch 279 left them as raw slashes, which JSX renders as literal text:
// "// Batch 120 view: the programme tracks sit above their // subject
// registries. ..."). They are a proper {/* */} JSX comment again. Second, in
// the admin StudentDetailModal tuition card the "Paid:" line, the
// multi-programme note and the "Set total fee" link flowed inline with no
// separating spaces ("Paid: \u20a610,0002 exam programmes priced
// togetherSet total fee"); both spans are block now, so each reads on its
// own line and the link sits beneath them.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const more = readFileSync('src/components/student-portal/tabs/MoreTab.tsx', 'utf8');
const detail = readFileSync('src/components/modals/StudentDetailModal.tsx', 'utf8');

// --- the raw // lines no longer render inside the academic-details view card ---
ok(!more.includes('// Batch 120 view: the programme tracks sit above their\n'), 'the raw // dev-note line is gone from MoreTab');
ok(!more.includes('// subject registries. Tapping a track shows the subjects\n'), 'the second raw line is gone');
ok(!more.includes('// the student registered for it; facilities without exam\n'), 'the third raw line is gone');
ok(!more.includes('// programmes keep the flat list below.\n'), 'the fourth raw line is gone');
ok(more.includes('{/* Batch 120 view: the programme tracks sit above their'), 'the dev-note is a proper JSX comment now');
ok(more.includes('programmes keep the flat list below. */}'), 'the JSX comment closes properly');
ok(more.includes('programmePicksOf(student, viewTrack)'), 'the view card itself is untouched');
ok(more.includes("bg-slate-50 p-3.5 rounded-xl border border-slate-100 space-y-2.5\">\n                    {/* Batch 120 view"), 'the comment sits at the top of the view card, before its first child');

// --- the admin detail card reads line by line ---
ok(detail.includes('text-[10px] text-slate-500 font-medium block"'), 'the Paid line is its own block line');
ok(detail.includes('text-[10px] text-orange-700 font-bold block"'), 'the priced-together note is its own block line');
ok(!detail.includes('text-[10px] text-slate-500 font-medium">'), 'no unblocked Paid span remains');
ok(!detail.includes('text-[10px] text-orange-700 font-bold">'), 'no unblocked note span remains');
ok(detail.includes('{programmeCount} exam programmes priced together'), 'the priced-together note still reads as before, on its own line');

// --- chain guard: no batch number beyond 311 exists yet ---
ok(existsSync('src/components/tos/batch311.test.ts') && !existsSync('src/components/tos/batch312.test.ts'), 'batch311 is the newest chain file');
ok(!Array.from({ length: 24 }, (_, i) => 312 + i).some((n) => {
  const files = [
    `src/components/tos/batch${n}.test.ts`,
    `src/lib/batch${n}.test.ts`,
    `src/server/batch${n}.test.ts`,
    `src/components/tos/batch${n}.ts`,
  ];
  return files.some((f) => existsSync(f));
}), 'no batch number beyond 311 exists yet');

console.log(`batch309: ${pass} passed, ${fails.length} failed`);
