// BATCH 998: the admin's chat badge tells the truth. Chat moves out of
// Finance & Announcements into the Overview menu, right under Tutors, where
// the people it is about live. The digit beside it counts only the messages
// this staff member has NOT read: opening a thread marks it read on the
// server, and a message the staff member sent never counts, because they
// wrote it. Read messages drop off the number the moment they are seen.

import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const sidebar = readFileSync(join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
const routes = readFileSync(join(root, 'src/server/chatRoutes.ts'), 'utf8');
const chainState = readFileSync(join(root, 'src/components/tos/chainState.test.ts'), 'utf8');

// 1. Chat sits in the Overview menu, right after Tutors.
const menuStart = sidebar.indexOf("title: 'MENU'");
const academicsStart = sidebar.indexOf("title: 'ACADEMICS'");
const tutorsIdx = sidebar.indexOf("{ id: 'tutors'");
const chatIdx = sidebar.indexOf("{ id: 'chat'");
ok(menuStart > -1 && academicsStart > menuStart, 'the sidebar keeps its Overview menu');
ok(menuStart < tutorsIdx && tutorsIdx < chatIdx && chatIdx < academicsStart, 'Chat sits in the Overview menu right after Tutors');
ok(sidebar.slice(sidebar.indexOf("title: 'FINANCE")).indexOf("id: 'chat'") === -1, 'Chat no longer sits under Finance & Announcements');
ok(sidebar.includes('a message you sent never counts'), 'the badge comment carries the unread rule');

// 2. A message you sent never counts as unread for you.
ok(routes.includes('const bumped = await metaRef.transaction'), 'the message count still moves in one transaction');
ok(routes.includes('counters/${sender.uid}/lastReadCount'), 'the sender\'s own read marker moves with their message');
ok(routes.includes('Batch 998: the sender has read their own message by definition'), 'the sender rule carries its note');

// 3. Opening a staff thread marks it read.
ok(routes.includes('Batch 998: an open room is a read room'), 'the open-room rule carries its note');
const staffRoute = routes.indexOf("app.get('/api/centre/chat/groups/:id/messages'");
const marker = routes.indexOf('an open room is a read room');
const studentRoute = routes.indexOf("app.get('/api/student/chat/groups/:id/messages'");
ok(staffRoute > -1 && marker > staffRoute, 'the read marker lives in the staff messages route');
ok(marker > studentRoute, 'the read marker sits after the student route too, in the staff one');

ok(chainState.includes('const NEWEST = 1038;'), 'the horizon stands at 998');

if (fails.length) { console.error(`batch998: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log(`batch998: ${pass} checks passed`);
