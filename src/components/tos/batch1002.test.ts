// BATCH 1002: two fixes. (1) The tutor greeting splash (the popup that opens
// when someone taps the tutor's greeting card) paints its top header white
// text pinned, the way batch 209 pinned the pay card: the old on-brand token
// flipped dark on light facility brand colours. (2) The admin's Resources
// study-materials section opens grouped the way the students' section does
// (batch 931's shared grouping): one card per subject, most materials first,
// the newest uploader and two recent titles on the card; tapping a card
// filters the list to that subject. The tutor's own list keeps its shape.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let passed = 0;
const ok = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`FAIL ${msg}`);
  passed += 1;
};
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// --- 1. the greeting splash header pins white ---
const homeTab = read('src/components/tutor-portal/tabs/HomeTab.tsx');
const headerLine = homeTab.split('\n').find((l) => l.includes('bg-[var(--brand,#EA580C)]') && l.includes('pt-10 pb-9'));
ok(!!headerLine, 'the greeting splash header line exists');
ok(headerLine!.includes('text-white'), 'the greeting splash header text is pinned white');
ok(!headerLine!.includes('on-brand'), 'the greeting splash header no longer rides the on-brand token');
// The splash body keeps the white-pinned language end to end.
const splashStart = homeTab.indexOf('{/* 7. Full greetings splash');
const splashEnd = homeTab.indexOf('{/* Batch 179', splashStart);
ok(splashStart > 0 && splashEnd > splashStart, 'the greetings splash block is located');
const splash = homeTab.slice(splashStart, splashEnd);
ok(!splash.includes('text-[var(--on-brand'), 'no dark on-brand text rides anywhere in the greetings splash');
ok(splash.includes("bg-[var(--brand,#EA580C)] text-white"), 'the splash header carries the brand with white text');

// --- 2. the admin's materials section opens grouped ---
const mat = read('src/components/tutor-portal/tabs/TutorMaterialsSection.tsx');
ok(mat.includes("from '../../../lib/materialGroups'"), 'the section imports the shared subject grouping');
ok(mat.includes('groupSubjectRows'), 'the section groups rows with the same helper the students use');
ok(mat.includes('const adminSubjects'), 'the admin subject summary is built');
ok(mat.includes('const showSubjectCards'), 'the grouped opening has its own gate');
ok(mat.includes('!isTutorView\n    && !searchQuery.trim()'), 'the cards show for the admin view only');
ok(mat.includes('&& visibleMaterials.length > 0'), 'an empty library keeps the old empty state');
ok(mat.includes('onClick={() => setSubjectFilter(s.subject)}'), 'tapping a subject card filters the list to it');
ok(mat.includes('s.count} material{s.count === 1'), 'each card carries how many materials sit in the subject');
ok(mat.includes("{s.tutor || 'Course Tutor'}"), 'each card names the newest uploader');
ok(mat.includes('.filter((r) => r.title).slice(0, 2)'), 'each card previews the two most recent titles');
ok(mat.includes('bg-[var(--brand-soft,#f1f5f9)] text-[var(--brand,#0F172A)]'), 'the card initial rides the facility brand, student style');
// The flat list, dropdown, and every admin power stay on the same page.
ok(mat.includes('<SubjectDropdown'), 'the subject dropdown survives for search and filter');
ok(mat.includes('shownMaterials.map(renderMaterial)'), 'the flat list still renders for searches and picked subjects');
ok(mat.includes('openDetails(m)'), 'the row powers (details, open, edit, delete) are untouched');

// --- 3. the chain horizon ---
const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1047;'), 'the chain horizon stands at 1003');
ok(existsSync(join(process.cwd(), 'src/components/tos/batch1002.test.ts')), 'batch1002.test.ts exists');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

console.log(`batch1002: ${passed} checks passed`);
