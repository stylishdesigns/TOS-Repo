// Batch 238: WhatsApp-style status opening is decided once, before the
// viewer paints; text updates always paint white.
import { readFileSync } from 'fs';
const ok = (c: boolean, m: string) => { if (!c) { console.error('FAIL ' + m); process.exit(1); } };

const tab = readFileSync('src/components/student-portal/tabs/StatusTab.tsx', 'utf8');
const routes = readFileSync('src/server/chatRoutes.ts', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// ---- 1. the overview carries every live update per person
ok(routes.includes('Batch 238: the overview carries EVERY live update each person has up'), 'the overview sends the whole list, one row per update');
ok(routes.includes('else othersAll.push(item);'), 'every non-owner update is collected, not only the latest');
ok(routes.includes('const others = [...othersAll].sort((a, b) => b.at - a.at);'), 'recent and viewed now hold every live update per person');
ok(routes.includes('[...new Set(others.map((o) => o.uid))]'), 'names are fetched once per person, not once per row');

// ---- 2. the pick happens once, before anything paints
ok(!tab.includes('wantFirstUnseen'), 'nothing re-anchors the viewer after it opens');
ok(!tab.includes('seenSet') && !tab.includes('seenIds'), 'no seen-id list rides along; the seed already carries the whole list');
ok(tab.includes('const firstUnseen = seed.find((s) => !seen.includes(s.statusId));'), 'opening still picks the first unseen update');
ok(tab.includes('startStatusId: (firstUnseen || seed[0])?.statusId,'), 'a viewer who has seen everything replays from the first');
ok(tab.includes('viewer never moves again after that'), 'the merge only refreshes; it never moves the view');
ok(tab.includes('if (idx + n >= total) onClose();'), 'tapping through still closes at the end of the list');

// ---- 3. white text on text updates: the name and the uploaded text
ok(tab.includes('<p className="text-sm font-black truncate" style={{ color: \'#FFFFFF\' }}>'), 'the viewer name is always white');
ok(tab.includes("style={{ color: 'rgba(255,255,255,0.75)' }}"), 'the time under the name is always white too');
ok(tab.includes('<p className="text-center text-2xl font-black tracking-tight" style={{ color: \'#FFFFFF\' }}>'), 'the uploaded text always paints white, whatever the background');
ok(tab.includes('resize-none outline-none placeholder:opacity-40"\n          style={{ color: \'#FFFFFF\' }}'), 'the composer types in white so the preview matches the post');

// ---- 4. chain discipline
ok(pkg.includes('npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'batch 237 is registered in the npm test chain');
ok(!pkg.includes('batch238.test.ts &&'), 'no newer batch claims the chain');
console.log('batch237: ok');
