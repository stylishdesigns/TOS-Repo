// Batch 321: the student's favourites pop-up gains a Newest | Oldest sort so
// a student with a long saved list can segment it, and the shared calendar
// planner cleans up after itself: every open starts on the full month, and
// the close button on the day details is white, not red.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const cal = readFileSync(join(root, 'src/components/common/CalendarView.tsx'), 'utf8');
const mats = readFileSync(join(root, 'src/components/student-portal/tabs/classes/StudyMaterialsSection.tsx'), 'utf8');
const vids = readFileSync(join(root, 'src/components/student-portal/tabs/classes/VideoClassesSection.tsx'), 'utf8');

// 1. The planner reopens on the full month, never on a stale day.
ok(cal.includes("import React, { useEffect, useState } from 'react';"), 'the calendar imports useEffect');
ok(cal.includes('Batch 321: every open starts fresh on the full month'), 'the reset effect carries its marker');
ok(cal.includes('if (!isOpen) return;'), 'the reset only runs on open');
ok(cal.includes('setSelectedDate(null);'), 'a stale day is cleared');
ok(cal.includes('resetForm();'), 'a half-written form is cleared with it');
ok(cal.includes('setExpandedId(null);'), 'an open dropdown collapses');
ok(cal.includes('setConfirmDelete(null);'), 'a pending delete confirm clears');
ok(cal.includes('}, [isOpen]);'), 'the reset effect keys on open');

// 2. The close buttons are white, and red stays where it means danger.
ok(cal.includes('w-9 h-9 rounded-full bg-white text-slate-500 border border-slate-200 shadow-md'), 'the close buttons are white');
ok(cal.includes('title="Close planner"'), 'the close buttons keep their title');
ok(!cal.includes('rounded-full bg-rose-500'), 'no round red close circle remains');
ok(cal.includes("mock: 'bg-rose-500'"), 'the mock dot keeps its red');
ok(cal.includes('bg-rose-600'), 'the delete confirm keeps its red');

// 3. The materials favourites popup sorts.
ok(mats.includes("const [favSort, setFavSort] = useState<'newest' | 'oldest'>('newest');"), 'the materials popup holds its sort pick');
ok(mats.includes('Batch 321: newest/oldest inside the favourites popup'), 'the sort state carries its marker');
ok(mats.includes('const shownFavouriteMaterials = useMemo('), 'the shown list is derived');
ok(mats.includes('[...favouriteMaterials].reverse()'), 'oldest walks the merged list backwards');
ok(mats.includes("aria-pressed={favSort === 'newest'}"), 'the newest chip reports its state');
ok(mats.includes("aria-pressed={favSort === 'oldest'}"), 'the oldest chip reports its state');
ok(mats.includes('Newest') && mats.includes('Oldest'), 'the chips read Newest and Oldest');
ok(mats.includes("favSort === 'newest' ? 'bg-orange-700 text-white'"), 'the active chip is TOS orange');
ok(mats.includes('favouriteMaterials.length > 1'), 'the sort row waits for more than one favourite');
ok(mats.includes(') : shownFavouriteMaterials.map((material) => {'), 'the popup lists the sorted picks');

// 4. The video favourites popup sorts the same way, on addedAt.
ok(vids.includes("const [favSort, setFavSort] = useState<'newest' | 'oldest'>('newest');"), 'the video popup holds its sort pick');
ok(vids.includes('const shownFavouriteVideos = useMemo(() => {'), 'the shown video list is derived');
ok(vids.includes("String(b.addedAt || '').localeCompare(String(a.addedAt || ''))"), 'videos sort on their addedAt date');
ok(vids.includes("aria-pressed={favSort === 'oldest'}"), 'the video oldest chip reports its state');
ok(vids.includes('favouriteVideos.length > 1'), 'the video sort row waits for more than one favourite');
ok(vids.includes(') : shownFavouriteVideos.map((v) => {'), 'the video popup lists the sorted picks');
ok(vids.includes("favSort === 'newest' ? { background: 'var(--brand, #EA580C)' }"), 'the active chip takes the brand colour');
ok(vids.includes("dark ? 'bg-slate-800 text-slate-400 hover:bg-slate-700'"), 'the inactive chip keeps its dark-mode shade');

// 5. Chain guards.
ok(existsSync('src/components/tos/batch325.test.ts'), 'batch 325 exists');
ok(existsSync('src/components/tos/batch332.test.ts') && !existsSync('src/components/tos/batch333.test.ts'), 'batch332 is the newest chain file');

console.log(`batch321: ${pass} passed, ${fails.length} failed`);
if (fails.length) {
  console.log(`*** ${fails.length} test(s) failed:`);
  for (const f of fails) console.log(`FAIL: ${f}`);
  process.exit(1);
}
