// Batch 293: three fixes from the owner's Friday video round.
// (1) The TOS console's study materials become reviewable: every card opens a
//     details sheet with the whole record — subject, type, exam reach, the
//     full description, every file with its own open action and the added
//     date — while the card's own buttons keep their own handlers. Batch 294
//     moved the open actions into the shared inline viewer.
// (2) The student portal's two material libraries load together: one
//     Promise.all, both states set in the same tick, and the TOS page rides
//     the module cache so re-entry paints both lists instantly. The facility
//     list never paints a beat ahead of the TOS library again.
// (3) The facility's launch brand memory follows the live accent the moment
//     it lands: a saved brand change reaches tos:launch-brand and the door's
//     accent cache in the same tick, so the next cold start paints the
//     current colour from the first frame, never the previous one first.
//     Tutorial OS orange never enters the launch-brand memory.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const tv = readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
const sms = readFileSync('src/components/student-portal/tabs/classes/StudyMaterialsSection.tsx', 'utf8');
const bc = readFileSync('src/lib/brandCache.ts', 'utf8');
const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

// 1. The details sheet: one click on a card opens the full record.
ok(tv.includes('const [matDetails, setMatDetails] = useState<TosMaterial | null>(null);'), 'the console holds the open material');
ok(tv.includes('setMatDetails(m); }}') && tv.includes('cursor-pointer'), 'the pencil alone opens the details sheet');
ok(tv.includes('{matDetails && ('), 'the details sheet renders for the opened material');
ok(tv.includes('{matDetails.topic || matDetails.title}'), 'the sheet titles itself with the material');
ok(tv.includes('whitespace-pre-wrap">{matDetails.description}'), 'the whole description shows, unclamped');
ok(tv.includes('{matDetails.files.map((f, i) => (') && tv.includes('setViewStart(i);'), 'every file row opens its file in the inline viewer');
ok(tv.includes('Added {fmtDate(matDetails.uploadedAt)}'), 'the added date shows');
ok(tv.includes('const m = matDetails; setMatDetails(null); openMatEdit(m);'), 'the sheet hands over to Edit');
ok(tv.includes('mt-auto flex items-center gap-2 pt-2" onClick={(e) => e.stopPropagation()}'), 'the card buttons keep their own click');

// 2. Both libraries load together, and the TOS page is cached.
ok(sms.includes('tosMaterials: StudyMaterial[]; }'), 'the cache carries the TOS page too');
ok(sms.includes('seed?.tosMaterials || []'), 're-entry seeds the TOS list from the cache');
ok(sms.includes('Promise.all([') && sms.includes('`/api/student/tos-materials?${qs.toString()}`'), 'both libraries load in one Promise.all');
ok(sms.includes('setMaterials(list);\n      setTosMaterials(tosList);'), 'both states set in the same tick');
ok(sms.includes('tosMaterials: tosList }'), 'the cached page remembers the TOS list');
ok(!sms.includes('.then((td: any) => setTosMaterials'), 'the old load-later TOS fetch is gone');

// 3. The launch brand memory follows the live accent.
ok(bc.includes('export function rememberLaunchBrand('), 'brandCache remembers the launch brand');
ok(bc.includes("localStorage.setItem('tos:launch-brand', JSON.stringify(next))"), 'the launch-brand memory is written');
ok(bc.includes('/^#ea580c$/i.test(a)'), 'Tutorial OS orange never enters the launch-brand memory');
ok(ctx.includes('rememberLaunchBrand({ centreId: snap.id'), 'a saved accent reaches the launch memory the moment it lands');
ok(ctx.includes('rememberAccent(doorSlug(), a)'), 'the door accent cache follows too');
ok(ctx.includes("import { applyAccentToRoot, rememberLaunchBrand, rememberAccent, doorSlug } from '../lib/brandCache';"), 'AppContext pulls the brand memory helpers');
ok(app.includes("import { applyAccentToRoot, cachedAccentFor, doorSlug, rememberAccent } from './lib/brandCache';") && app.includes("import { rememberLaunchBrand } from './lib/brandCache';"), 'App pulls the helper');
ok(app.includes('rememberLaunchBrand({') && app.includes('accent: rememberedAccent,'), 'the app effect writes the launch memory with the live accent');

console.log(`batch293: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
process.exit(0);
