// BATCH 996: the chat surfaces read like the room they belong to. A facility
// group's info sheet says "About this group" (only TOS channels keep
// "About this channel"); the legacy subject tag rides only on TOS subject
// channels' info; a commentable channel says everyone can comment, not that
// everyone can merely read; the composer reads the overview row the moment a
// room opens, so channels and locked rooms never flash a composer that then
// locks away; and the console's group-chat header carries the audience label
// for admins only.

import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/ChatTab.tsx'), 'utf8');
const manager = readFileSync(join(root, 'src/components/communications/ChatManager.tsx'), 'utf8');
const chainState = readFileSync(join(root, 'src/components/tos/chainState.test.ts'), 'utf8');

// 1. The info sheet title follows the room's kind.
ok(tab.includes("resp?.kind === 'tos_channel' ? 'About this channel' : 'About this group'"), 'facility groups say About this group, TOS channels keep About this channel');
ok(!/isPersonal \? 'Contact info' : 'About this channel'/.test(tab), 'the channel title no longer covers every room');

// 2. The legacy subject tag shows only on TOS subject channels.
ok(tab.includes("resp?.kind === 'tos_channel' && group?.subject ? ` · ${group.subject}` : ''"), 'the subject tail rides only on TOS subject channels');

// 3. A commentable channel reads as commentable.
ok(tab.includes("(resp as any)?.commentsEnabled === false ? 'Posting is closed in this channel. Everyone can read.' : 'Posting is closed in this channel. Everyone can comment.'"), 'a channel without comments closed says everyone can comment');
ok(tab.includes("'Posting is closed in this channel. Everyone can read.'"), 'the closed-comments copy survives for channels that close them');

// 4. The composer reads the overview row before the room response lands.
ok(tab.includes('const canPost = !chatPaused && (resp ? resp.canPost !== false : ((group as any)?.canPost !== false && !(group as any)?.locked));'), 'the composer opens from the overview row the moment the room opens, locked while the facility is paused (batch 997)');
ok(tab.includes("// Batch 995: the composer's open/closed state reads the overview row the"), 'the row-first composer carries its note');

// 5. The console header shows the audience to admins only.
ok(manager.includes("isAdmin && group.kind !== 'personal' && group.kind !== 'tos_channel'"), 'the audience chip is admin-only and skips personal chats and TOS channels');
ok(manager.includes('{audienceLabel(group.audience)}</span>'), 'the header chip carries the audience label');
ok(manager.includes("return a === 'tutors' ? 'For tutors only' : a === 'students' ? 'For students only' : 'For everyone';"), 'the label keeps its three audiences');

ok(chainState.includes('const NEWEST = 1053;'), 'the horizon stands at 997');

if (fails.length) { console.error(`batch996: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log(`batch996: ${pass} checks passed`);
