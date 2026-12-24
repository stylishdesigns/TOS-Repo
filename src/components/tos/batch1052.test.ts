// Batch 1052: every facility rename is logged on the centre document (old
// name, new name, who changed it, when) and the TOS console's facility page
// shows that history newest-first; the facility app rewrites its own address
// to the facility's current slug at launch, so the URL follows the name while
// old addresses still resolve (batch 1050).
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

const lar = read('src/server/landingAdminRoutes.ts');
const ext = read('src/server/extendedRoutes.ts');
const app = read('src/App.tsx');
const tos = read('src/components/tos/TosCentres.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

ok(chainState.includes('const NEWEST = 1054;'), 'the chain horizon records batch 1052');
let stale = 0;
for (let n = 1055; n <= 1073; n++) { if (existsSync(join(root, `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, 'no batch number beyond 1054 exists yet');

// Rename history: the name route logs every real rename on the centre doc.
ok(lar.includes("app.put('/api/centre/name'"), 'the facility name route exists');
ok(lar.includes('Batch 1052: every real rename is logged'), 'the rename log sits on the route');
ok(lar.includes('await centreRef.get()'), 'the route reads the current name before saving');
ok(lar.includes("if (!current.exists) return res.status(404).json({ error: 'Facility not found.' });"), 'a missing facility document is refused');
ok(lar.includes('if (from && from !== name)'), 'saving the same name logs nothing');
ok(lar.includes("nameHistory.push({ from, to: name, at: new Date().toISOString(), by: 'facility admin', byName });"), 'the log entry carries the old name, the new one, when and who');
ok(lar.includes('while (nameHistory.length > 50) nameHistory.shift();'), 'the log is capped at 50 entries');
ok(lar.includes('.set({ name, nameHistory }, { merge: true })'), 'the log rides the centre document');
ok(lar.includes("db.collection('admins').doc(admin.uid).get()"), 'the admin record names who changed the name');
ok(lar.includes('.set({ name }, { merge: true })'), 'an unchanged save still writes the name');

// The launch lookup carries the current slug so the app can rewrite its address.
ok(ext.includes("slug: slugifyName(String(data.name || '')),") , 'the lookup payload carries the facility current slug');

// The facility app rewrites its address at launch.
ok(app.includes("const urlSlug = new URLSearchParams(window.location.search).get('centre')"), 'the boot reads the centre parameter');
ok(app.includes("window.history.replaceState(null, '', nextUrl.toString());"), 'the boot rewrites the address in place');
ok(app.includes('urlSlug !== wantedSlug'), 'the rewrite only fires when the address differs from the current name');
ok(app.includes("nextUrl.searchParams.set('centre', wantedSlug);"), 'only the centre parameter changes');

// The TOS console shows the history on the facility's page.
ok(tos.includes('const nameHistory: any[] = Array.isArray(centre.nameHistory)'), 'the facility page reads the logged history');
ok(tos.includes('>Name history</h3>'), 'the facility page shows the name history card');
ok(tos.includes('No name changes recorded yet.'), 'an unrenamed facility shows a quiet empty state');
ok(tos.includes('nameHistory.slice().reverse().map('), 'the history shows newest first');
ok(tos.includes("String(h?.byName || 'Facility admin')"), 'each entry names who changed it');
ok(tos.includes('fmtDate(h?.at)'), 'each entry shows when it happened');

console.log(`batch1052: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);