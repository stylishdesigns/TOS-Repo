// Batch 278: the status and chat pages load like WhatsApp - skeleton shapes
// instead of spinners - the locked reply box is the love button alone with no
// caption and it never flashes the Comment button while the owner's settings
// are still on the way; a status-reply quote in the chat opens the status it
// answers, WhatsApp-style; and the delivered/seen ticks survive on old chats
// whose members last spoke before the receipts feature shipped.

import { readFileSync } from 'fs';
import { tickFor } from '../../server/chatTicks';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const server = readFileSync('src/server/chatRoutes.ts', 'utf8');
const status = readFileSync('src/components/student-portal/tabs/StatusTab.tsx', 'utf8');
const chat = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const manager = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const studentPortal = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
const tutorPortal = readFileSync('src/components/tutor-portal/TutorPortal.tsx', 'utf8');

// 1. Tick rules: moved to their own file, with the reply-history floor.
ok(!server.includes('function tickFor'), 'the tick rule no longer lives in chatRoutes');
ok(server.includes("import { tickFor } from './chatTicks';"), 'chatRoutes imports the tick rule');
ok(server.split('replyFloors').length >= 6, 'both message readings build the reply-history floors');
const now = 1000000;
ok(tickFor(now, {}, 'me', ['you']) === 'sent', 'no receipts: single tick');
ok(tickFor(now, { you: { deliveredAt: now + 5 } }, 'me', ['you']) === 'delivered', 'delivered receipt: double tick');
ok(tickFor(now, { you: { seenAt: now + 5 } }, 'me', ['you']) === 'seen', 'seen receipt: yellow tick');
ok(tickFor(now, {}, 'me', ['you'], { you: now + 500 }) === 'seen', 'old chat: their later reply counts as seen');
ok(tickFor(now, {}, 'me', ['you'], { you: now - 500 }) === 'sent', 'their earlier message proves nothing about later ones');
ok(tickFor(now, {}, 'me', ['you', 'them'], { you: now + 500 }) === 'sent', 'groups still tick all-or-nothing');
ok(tickFor(now, {}, 'me', ['you', 'them'], { you: now + 500, them: now + 500 }) === 'seen', 'groups tick seen when every member proves it');
ok(tickFor(now, { them: { deliveredAt: now + 5 } }, 'me', ['you', 'them'], { you: now + 500 }) === 'delivered', 'receipt + reply floor together tick delivered');

// 2. The mirror and the three readings carry the ids.
ok(server.includes('ownerUid: cleanStr(ownerUid, 64),'), 'the mirror stores the status it answers');
ok(server.split('statusId: cleanStr(v.statusReply.statusId, 64)').length >= 4, 'all three readings hand the ids to the app');

// 3. Locked replies: love alone, no caption, no flash.
ok(status.includes('const [repliesLocked, setRepliesLocked] = useState(true);'), 'the lock starts on, so no Comment flash');
ok(status.includes('setRepliesLocked(true);'), 'moving to the next person resets the lock before the fetch');
ok(!status.includes('Replies are switched off on this status'), 'the replies-are-off caption is gone');
ok(status.includes('<div className="flex flex-col items-center gap-2">{loveButton}</div>'), 'the locked box is the love button alone');

// 4. Skeletons on both pages, three portals.
ok(status.includes('const StatusSkeleton'), 'the status page has a skeleton');
ok(status.includes('{!data && !failed && <StatusSkeleton />'), 'the skeleton shows while the first sync runs');
ok(status.includes('{data && !showLists && ('), 'the no-updates card only speaks once data is in');
ok(chat.includes('aria-label="Loading chats"'), 'the chat list loads as skeleton rows');
ok(!chat.includes('rounded-3xl p-8 border border-slate-200/90 shadow-sm flex items-center justify-center'), 'the chat list spinner card is gone');
ok(chat.includes('aria-label="Loading messages"'), 'the thread loads as skeleton bubbles');
ok(manager.includes('aria-label="Loading chats"'), 'the staff chat list loads as skeleton rows too');

// 5. Deep link from chat to status.
ok(chat.includes('onOpenStatusReply?: (link: { ownerUid: string; statusId: string'), 'ChatTab takes the open-status callback');
ok(chat.includes('aria-label="Open the status this reply answers"'), 'the student quote is a button when the ids are in');
ok(manager.includes('aria-label="Open the status this reply answers"'), 'the staff chat quote opens the status too');
ok(chat.includes('statusId?: string; ownerUid?: string'), 'the message type carries the ids');
ok(manager.includes('statusId?: string; ownerUid?: string'), 'the staff message type carries the ids');
ok(status.includes('export interface StatusDeepLink') && status.includes('startStatusId: deepLink.statusId'), 'the status viewer opens the exact quoted status');
ok(studentPortal.includes('onOpenStatusReply={(link) => { setStatusDeepLink({ ...link, nonce: Date.now() }); setStatusScreenOpen(true); }}'), 'the student portal jumps from chat to status');
ok(studentPortal.includes('deepLink={statusDeepLink} onDeepLinkConsumed'), 'the student status page receives and consumes the link');
ok(tutorPortal.includes("onOpenStatusReply={(link) => { setStatusDeepLink({ ...link, nonce: Date.now() }); setChatMode('status'); }}"), 'the staff chat jumps to the status screen');
ok(tutorPortal.includes('<StaffStatusScreen deepLink={statusDeepLink}'), 'the staff status screen receives the link');

console.log(`batch278: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
