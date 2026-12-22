// BATCH 997: facility chat settings lose the redundant private-chat switch,
// and the pause switch becomes the real lock. "Students can chat each other
// privately" is gone from the settings sheet and the server no longer gates
// student-to-student chats on it; the facility's pause switch is the one
// control. When chat is paused, the student's chat box itself locks (attach,
// input and send all disabled) and the room carries the paused label, so
// there is no open box teasing a send that will never go. The audience label
// admins see on a group chat's header also rides on the group's list row.

import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const manager = readFileSync(join(root, 'src/components/communications/ChatManager.tsx'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/ChatTab.tsx'), 'utf8');
const routes = readFileSync(join(root, 'src/server/chatRoutes.ts'), 'utf8');
const types = readFileSync(join(root, 'src/types.ts'), 'utf8');
const chainState = readFileSync(join(root, 'src/components/tos/chainState.test.ts'), 'utf8');

// 1. The private-chat switch is gone from settings and server.
ok(!manager.includes('Students can chat each other privately'), 'the settings sheet no longer offers the private-chat switch');
ok(!manager.includes('studentsCanChatStudents'), 'the console no longer carries the switch at all');
ok(!routes.includes('studentsCanChatStudents'), 'the server no longer gates chats on the retired switch');
ok(!types.includes('studentsCanChatStudents'), 'the retired switch left the settings type');

// 2. Pause locks the chat box itself.
ok(tab.includes('chatPaused: boolean;'), 'the room knows the facility paused state');
ok(tab.includes('chatPaused={!!overview?.paused}'), 'the room is mounted with the overview pause state');
ok(tab.includes('const canPost = !chatPaused && (resp ? resp.canPost !== false : ((group as any)?.canPost !== false && !(group as any)?.locked));'), 'a paused facility reads as cannot-post before the room even answers');
ok(tab.includes(') : chatPaused || (canPost && resp?.locked) ? ('), 'a paused room renders the locked composer, not a missing one');
ok(tab.includes('Chat is paused for your facility right now.'), 'the room carries the paused label');
ok(!tab.includes("const canPost = resp ? resp.canPost !== false"), 'the composer no longer opens on the pre-response row while paused');

// 3. The audience label rides on the group list rows for admins.
ok(manager.includes("{audienceLabel(g.audience)}</span>"), 'the list row carries the audience label');
ok(manager.includes('{audienceLabel(group.audience)}</span>'), 'the header keeps its own audience label');
const rowChip = manager.indexOf("{audienceLabel(g.audience)}</span>");
ok(rowChip > 0 && manager.slice(0, rowChip).includes('const GroupsSection'), 'the row chip lives in the groups list');

ok(chainState.includes('const NEWEST = 1028;'), 'the horizon stands at 997');

if (fails.length) { console.error(`batch997: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log(`batch997: ${pass} checks passed`);
