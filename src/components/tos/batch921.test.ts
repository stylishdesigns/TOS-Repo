// Batch 921: the admin's CBT mock section opens ready to read. The day under
// the user lands on today the moment the section answers, so the strip arrows
// work and the day card binds before any calendar pick, and the first exam
// programme the facility signed up for sits ON with its information showing.
// Every leaderboard row also carries the student's profile picture the way the
// student board does, with the initials tile standing in for a missing one.
// Reads only; nothing here writes.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const routes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const admin = readFileSync(join(root, 'src/components/academics/AdminCbtMockTab.tsx'), 'utf8');

// 1. The section lands the user on today the moment it answers.
ok(admin.includes('The section settles its own defaults'), 'the defaults carry their marker');
ok(admin.includes('if (!selected && section.today) setSelected(section.today);'), 'the day under the user lands on today');
ok(admin.includes('if (!progName && section.programmes.length > 1)'), 'the first programme sits ON only where a choice exists');
ok(admin.includes('setProgName(section.programmes[0]);'), 'the first programme is the pick');
ok(admin.includes('void loadSection(section.programmes[0]);'), 'the first programme drives its own fetch');
ok(admin.includes('shiftDate(selected, -1)'), 'the previous-day arrow steps back from today');
ok(admin.includes('disabled={!selected || Boolean(minDate && selected <= minDate)}'), 'the arrows gate on the selected day, which now always answers');

// 2. The board carries the student's picture like the student board does.
const boardStart = routes.indexOf("app.get('/api/admin/mock/leaderboard'");
const boardBlock = routes.slice(boardStart, routes.indexOf('// POST start: one attempt', boardStart));
ok(boardBlock.includes("const avatar = list.map((r) => (typeof r?.avatar === 'string' ? r.avatar : '')).find(Boolean);"), 'the board pulls the picture off the attempts');
ok(boardBlock.includes('avatar: avatar || undefined'), 'the leaderboard rows carry the picture');
ok(boardBlock.includes("const avatar = list.map((r) => (typeof r?.avatar === 'string' ? r.avatar : '')).find(Boolean);"), 'the board pulls the picture off the attempts');
ok(boardBlock.includes("the students record fills the"), 'older attempts fall back to the students record');
ok(boardBlock.includes(".where('uid', 'in', chunk)"), 'the fallback reads the board\'s own students in one chunked pass');
ok(boardBlock.includes("data.avatar.slice(0, 2000)"), 'the fallback reads the same picture the student record holds');

ok(admin.includes('score: number; avatar?: string | null'), 'the admin board type carries the face');
ok(admin.includes("import { initialsAvatar } from '../../lib/avatar';"), 'the initials tile stands in for a missing picture');
ok(admin.includes("src={e.avatar || initialsAvatar(String(e.username || ''))}"), 'the admin row renders the student picture');
ok(admin.includes('rounded-full object-cover border border-slate-200 bg-white shrink-0'), 'the picture sits in the row like the student rows');

// 2b. The student board fills the same gaps by name: boards written before
// the face ride stored rows by username alone, and the tapped card already
// resolves a name, so the list now does too.
ok(boardBlock.includes('Batch 921: boards written before the face ride') === false, 'the admin block keeps its own wording');
const studentBoard = routes.indexOf("app.get('/api/student/mock/leaderboard'");
const studentBlock = routes.slice(studentBoard, routes.indexOf("app.get('/api/student/mock/leaderboard/student'", studentBoard));
ok(studentBlock.includes('boards written before the face ride'), 'the student board names the older-board gap');
ok(studentBlock.includes("const namedMissing = [...new Set(entries.filter((e) => !e.avatar && !e.uid && e.username)"), 'rows without a key fall to the name pass');
ok(studentBlock.includes("adminDb.collection('usernames').where('username', 'in', chunk)"), 'the name pass resolves through the usernames ledger in chunks');
ok(studentBlock.includes("idByName.get(String(e.username).toLowerCase())"), 'the row takes the picture its name resolved to');
ok(studentBlock.includes('if (!e.avatar && e.uid && faces.has(e.uid)) e.avatar = faces.get(e.uid);'), 'the uid pass still runs first');

// 3. Chain placement: batch 921 is the newest test in this lane.
ok(!existsSync('src/components/tos/batch924.test.ts'), 'batch923 is the newest test in this lane');

console.log(`batch921: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
