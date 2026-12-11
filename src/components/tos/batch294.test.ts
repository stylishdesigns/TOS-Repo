// Batch 294: two fixes from the owner's study-material round.
// (1) The TOS console reads materials the way the portals do: one click on a
//     card opens the shared inline MaterialViewer — PDFs render on canvas,
//     images fill the screen, videos play under the shield — and nothing
//     leaves the app, no Cloudinary link is shown anywhere. The pencil alone
//     opens the details sheet, whose video and every file row open the
//     viewer inline instead of handing out links.
// (2) The student TOS-material route matches subjects on the same family key
//     the facility route uses (subjectKey), so the student dropdown's slashed
//     family label (e.g. MATHEMATICS / GENERAL MATHEMATICS) finds TOS
//     materials filed under any member name, exactly like facility
//     materials already do. The registered-subject gate matches the same way.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const tv = readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
const mv = readFileSync('src/components/common/MaterialViewer.tsx', 'utf8');
const route = readFileSync('src/server/tosMaterialRoutes.ts', 'utf8');

// 1. The console reads materials inline, never through a link.
ok(tv.includes("import { MaterialViewer } from '../common/MaterialViewer';"), 'the console pulls the shared inline viewer');
ok(tv.includes("import type { VideoResource, TosExamType, StudyMaterial } from '../../types';"), 'the material type is imported for the viewer');
ok(tv.includes('const [viewing, setViewing] = useState<TosMaterial | null>(null);'), 'the console holds the material being read');
ok(tv.includes('const [viewStart, setViewStart] = useState(0);'), 'the viewer remembers which file to open');
ok(tv.includes('onClick={() => { setViewing(m); setViewStart(0); }}'), 'one click on a card loads the material');
ok(tv.includes('onClick={(e) => { e.stopPropagation(); setMatDetails(m); }}'), 'the pencil alone opens the details sheet');
ok(tv.includes('aria-label="Material details and edit"'), 'the pencil is labelled');
ok(tv.includes('{viewing && ('), 'the viewer renders for the opened material');
ok(tv.includes('material={{ ...viewing, type: viewing.materialType || viewing.type } as unknown as StudyMaterial}'), 'the material reaches the viewer with its type');
ok(tv.includes('startFileIndex={viewStart}'), 'the viewer opens on the asked-for file');
ok(tv.includes('onClose={() => { setViewing(null); setViewStart(0); }}'), 'closing the viewer clears the read state');
ok(tv.includes('setViewStart(i);'), 'each file row in the sheet opens its own file');
ok(tv.includes('Play in the viewer'), 'the video plays in the viewer');
ok(!tv.includes('href={f.url}') && !tv.includes('href={matDetails.videoUrl}'), 'no file or video link is shown anywhere in the console');

// 2. The viewer lands on the asked-for file.
ok(mv.includes('startFileIndex?: number;'), 'the viewer takes a start-file index');
ok(mv.includes('setIdx(startFileIndex ?? 0);'), 'the viewer opens on it');
ok(mv.includes('[material?.id, startFileIndex]'), 'a fresh open re-anchors even for the same material');

// 3. The student route matches subjects the way the facility route does.
ok(route.includes("import { subjectKey } from '../lib/subjectFamilies';"), 'the route pulls the shared subject key');
ok(route.includes("const subjectParam = subjectKey(String(req.query?.subject || ''));"), 'the subject query arrives as a family key');
ok(route.includes('subjectKey(m.subject) !== subjectParam'), 'the stored subject compares on the family key');
ok((route.match(/const key = subjectKey\(s\);/g) || []).length === 2, 'both subject lists file into family keys');
ok(route.includes('subjectSet.has(subjectKey(m.subject))'), 'the registered-subject gate matches on the family key');
ok(!route.includes("String(m.subject || '').trim().toLowerCase()"), 'the old raw lowercase compare is gone');

// Chain placement: batch 294 is the newest test in the chain.
const GUARDS = ['batch276', 'batch277', 'batch281', 'batch282', 'batch283', 'batch284', 'batch285', 'batch288', 'batch289', 'batch290', 'batch291', 'batch292'];
for (const g of GUARDS) {
  const f = `src/components/tos/${g}.test.ts`;
  const src = readFileSync(f, 'utf8');
  const gn = g.replace('batch', '');
  ok(src.includes('beyond 299 exists yet') && src.includes('300 + i'), `batch${gn} guard moved to 299`);
}
ok(!Array.from({ length: 24 }, (_, i) => 300 + i).some((n) => {
  const f = join('src/components/tos', `batch${n}.test.ts`);
  return existsSync(f) && readFileSync(f, 'utf8').includes(`batch${n}`);
}), 'no batch number beyond 299 exists yet');
ok(existsSync('src/components/tos/batch299.test.ts') && !existsSync('src/components/tos/batch300.test.ts'), 'batch299 is the newest chain file');

console.log(`batch294: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
process.exit(0);
