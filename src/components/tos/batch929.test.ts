// Batch 929: the Personal | Library toggle on the student study materials
// section. The centre's own uploads and the Library that came with the
// system are two separate lists behind one segmented toggle, so the facility
// never has to guess whose material they are looking at. The platform's own
// name never renders on a facility surface: the Library side carries no
// person's name anywhere, cards included. Reads only; nothing here writes.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const section = readFileSync(join(root, 'src/components/student-portal/tabs/classes/StudyMaterialsSection.tsx'), 'utf8');

// 1. The toggle exists with the agreed names, Personal first.
ok(section.includes("useState<'personal' | 'library'>('personal')"), 'the source view state exists, Personal the default');
ok(section.includes("['personal', 'Personal'], ['library', 'Library']"), 'the toggle reads Personal | Library, in that order');
ok(section.includes("aria-pressed={sourceView === seg}"), 'the toggle is a real pressed control');

// 2. The toggle rule: light track, the white knob on both sides.
ok(section.includes("bg-[#f1f5f9] border border-[#E2E8F0]"), 'the track stays light slate with its border');
ok(section.includes("'bg-white border border-black/5 text-[#0F172A] shadow-md'"), 'the active segment is the white knob with dark text, on both sides');
ok(!section.includes("bg-orange-600 text-white shadow-2xs"), 'no side-colour fill is left on the toggle');

// 3. The shown list is the picked side, newest first; search runs inside it.
ok(section.includes("const splashMaterials: StudyMaterial[] = sourceView === 'personal'"), 'the shown list is the picked side, splash pages on the centre side or the Library list');
ok(section.includes("const librarySearch = useMemo"), 'the Library list filters through its own memo');
ok(section.includes("if (!q || sourceView !== 'library') return null;") && section.includes("return tosMaterials.filter((m) => [m.title, m.topic, m.tutorName, m.description, m.subject]"), 'search follows the shown side: the Library filters its own list, the Personal side asks the server');
ok(section.includes("}, [searchQuery, sourceView, tosMaterials]);"), 'the Library search memo tracks the Library list');

// 4. Favourites still draw from both sides.
ok(section.includes("const mergedMaterials = useMemo"), 'the merged list survives for favourites');
ok(section.includes("favouriteMaterials = useMemo(\n    () => mergedMaterials.filter"), 'favourites still read the merged list');

// 5. The platform's name never renders on the facility's portal.
ok(section.includes("{!isLibrary ? (") && section.includes("{material.tutorName || 'Course Tutor'}"), 'the main card names a tutor only on the Personal side');
const favIdx = section.indexOf("String((material as any).source || '') !== 'tos'");
ok(favIdx > -1, 'favourite cards hide the platform label too');
const modalIdx = section.indexOf("String((readingMaterial as any).source || '') === 'tos'");
ok(modalIdx > -1 && !section.includes('Uploaded by {readingMaterial.tutorName}'), 'the reading modal never says Uploaded by the platform name');

// 6. Empty state and pager follow the side.
ok(section.includes("isLibrary ? 'No Library Materials Yet' : 'No Study Materials Yet'"), 'the Library side has its own quiet empty note');
ok(section.includes("const splashHasMore = sourceView === 'personal'") && section.includes("'Materials that come with the system will appear here, grouped by subject. Check back soon.'"), 'the splash pages from the server on the Personal side and pages the Library list beside it');

// 7. Chain discipline: no batch 935 yet.
ok(!existsSync(join(root, 'src/components/tos/batch942.test.ts')), 'no batch 942 yet');

console.log(`batch929: ${pass} checks passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL ' + f)); process.exit(1); }
