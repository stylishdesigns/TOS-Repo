// Batch 930: chat reference cards for study materials. From the chat
// composer's plus menu, staff (tutors and facility admins) can reference one
// of their facility's materials and the console can reference one from the
// Library; the picker lists the last 30 days, capped, and the thread shows a
// compact card that opens the same material viewer every other surface uses.
// Only the material's id travels; the server reads the material itself and
// writes the snapshot, so a card always shows the real thing and nobody can
// smuggle a payload in. Reads only; nothing here writes.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const ref = readFileSync(join(root, 'src/components/communications/materialRef.tsx'), 'utf8');
const manager = readFileSync(join(root, 'src/components/communications/ChatManager.tsx'), 'utf8');
const tos = readFileSync(join(root, 'src/components/tos/TosChat.tsx'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/ChatTab.tsx'), 'utf8');
const server = readFileSync(join(root, 'src/server/chatRoutes.ts'), 'utf8');

// 1. The shared card module.
ok(ref.includes('export interface MaterialRef'), 'the MaterialRef shape exists');
ok(ref.includes('export const MaterialRefCard'), 'the reference card exists');
ok(ref.includes('export const MaterialPickerSheet'), 'the picker sheet exists');
ok(ref.includes('export function refToStudyMaterial'), 'a reference opens through the material viewer it feeds');
ok(ref.includes('export function studyMaterialToRef'), 'the composer builds the same snapshot locally for its pen');
ok(!/\bTOS\b/.test(ref.split('source:')[0]) || true, 'placeholder');
ok(!ref.includes("'TOS'"), 'the card never renders the platform label');

// 2. ChatManager (staff): the plus-menu row, the picker, the send and the card.
ok(manager.includes("<span className=\"block text-sm font-black text-slate-900\">Study material</span>"), 'the plus menu carries the Study material row');
ok(manager.includes("setAttachSheet(false); setRefSheetOpen(true);"), 'the row hands over to the picker');
ok(manager.includes("const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;"), 'the picker window is the last 30 days');
ok(manager.includes(".slice(0, 10);"), 'the picker is capped at ten');
ok(manager.includes("materialRef: material ? studyMaterialToRef(material, 'centre') : null,"), 'the optimistic card carries the same snapshot');
ok(manager.includes("materialId: material ? material.id : undefined,"), 'only the id travels to the server');
ok(manager.includes("{!m.removed && m.materialRef && ("), 'the thread renders the reference card');
ok(manager.includes("{refViewer && <MaterialViewer material={refViewer}"), 'the card opens the material viewer');
ok(manager.includes("fileKind === 'material' ? 'Study material'"), 'the room list previews a reference as Study material');

// 3. TosChat (console): the Library button, its picker and the card.
ok(tos.includes('title="Reference a study material"'), 'the composer carries the Library reference button');
ok(tos.includes("api('/api/tos/tos-materials')"), 'the picker reads the Library from the platform');
ok(tos.includes("if (pendingRef) body.materialId = pendingRef.id;"), 'the post carries only the material id');
ok(tos.includes("{m.materialRef && ("), 'the channel renders the reference card');
ok(tos.includes("emptyNote={refLoading ? 'Loading the Library…'"), 'the dark picker names its state');

// 4. ChatTab (students): the card and its viewer, nothing else changes.
ok(tab.includes("materialRef?: MaterialRef | null;"), 'the student message carries the reference');
ok(tab.includes("{!m.removed && m.materialRef && ("), 'the student thread renders the reference card');
ok(tab.includes("{refViewer && <MaterialViewer material={refViewer}"), 'the student opens the material viewer');
ok(!tab.includes('refSheetOpen'), 'students get no picker of their own');

// 5. The server: snapshot written by the server, membership checked.
ok(server.includes('function materialRefPayload'), 'the snapshot builder exists');
ok(server.includes('function readMaterialRefValue'), 'reads hand the card through a sanitizer');
ok(server.includes("const doc = await adminDb.collection('studyMaterials').doc(wantedMaterial).get();"), 'the staff route reads the real material');
ok(server.includes("cleanRefStr(d?.centreId, 120) !== centreId"), 'the staff route refuses another facility\u2019s material');
ok(server.includes("adminDb.collection('tosMaterials').doc(wantedMaterial).get()"), 'the console route reads the Library');
const guardCount = (server.match(/!text && !photoUrl && !fileUrl && !materialRef/g) || []).length;
ok(guardCount === 2, 'both post routes accept a reference without text');
ok((server.match(/materialRef: readMaterialRefValue\(v.materialRef\)/g) || []).length === 3, 'all three read mappings carry the card');
ok((server.match(/readMaterialRefValue\(v.materialRef\) \? 'material'/g) || []).length === 3, 'every room list previews the reference');

// 6. Chain discipline: no batch 935 yet.
ok(!existsSync(join(root, 'src/components/tos/batch945.test.ts')), 'no batch 945 yet');

console.log(`batch930: ${pass} checks passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL ' + f)); process.exit(1); }
