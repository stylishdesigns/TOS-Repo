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

// 2. The toggle rule: light track, only the active segment takes the brand.
ok(section.includes("bg-[#f1f5f9] border border-[#E2E8F0]"), 'the track stays light slate with its border');
ok(section.includes("sourceView === seg ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-2xs'"), 'only the active segment takes the facility brand colour');

// 3. The shown list is the picked side, newest first; search runs inside it.
ok(section.includes("const base = sourceView === 'library' ? tosMaterials : materials;"), 'the side picks the centre list or the Library list');
ok(section.includes("const sideMaterials = useMemo"), 'the side list is memoised');
ok(section.includes("if (!q) return sideMaterials;") && section.includes("return sideMaterials.filter((m) => {"), 'search filters the shown side, not the merged list');
ok(section.includes("}, [sideMaterials, searchQuery]);"), 'the search memo tracks the side list');

// 4. Favourites still draw from both sides.
ok(section.includes("const mergedMaterials = useMemo"), 'the merged list survives for favourites');
ok(section.includes("favouriteMaterials = useMemo(\n    () => mergedMaterials.filter"), 'favourites still read the merged list');

// 5. The platform's name never renders on the facility's portal.
ok(section.includes("{sourceView === 'personal' ? (") && section.includes("{material.tutorName || 'Course Tutor'}"), 'the main card names a tutor only on the Personal side');
const favIdx = section.indexOf("String((material as any).source || '') !== 'tos'");
ok(favIdx > -1, 'favourite cards hide the platform label too');
const modalIdx = section.indexOf("String((readingMaterial as any).source || '') === 'tos'");
ok(modalIdx > -1 && !section.includes('Uploaded by {readingMaterial.tutorName}'), 'the reading modal never says Uploaded by the platform name');

// 6. Empty state and pager follow the side.
ok(section.includes("No Library materials have been shared for"), 'the Library side has its own quiet empty note');
ok(section.includes("sourceView === 'personal' && materials.length > 0 && (hasMore || page > 1)"), 'the pager only rides the Personal side, which the server pages');

// 7. Chain discipline: no batch 930 yet.
ok(!existsSync(join(root, 'src/components/tos/batch930.test.ts')), 'no batch 930 yet');

console.log(`batch929: ${pass} checks passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL ' + f)); process.exit(1); }
