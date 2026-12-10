// Batch 280: four fixes from the owner's live test of batch 278. (1) The
// status clock runs slower: photos seven seconds, text at least five and a
// half scaled by its length, videos still on their own media clock. (2) The
// clock pauses the moment the reply box opens and only moves again once the
// reply has actually been sent (the box closes on send) or the user backs
// out of it; holding a finger on the update no longer fights that pause.
// (3) Tapping a status-reply quote in the chat opens the status AT ONCE:
// the status screen now shows over the open thread (the thread keeps the
// bottom nav hidden, which used to hide the status screen too), and closing
// the deep-linked viewer hands the user back to the conversation. (4) Old
// chats tick from every later message a member sent, not just their first,
// so the later turns of a back-and-forth chat tick too. This file also
// carries the batch 278 status-and-chat checks again: the essay-seeding
// commit overwrote batch278.test.ts on the shared branch.

import { readFileSync } from 'fs';
import { tickFor } from '../../server/chatTicks';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const server = readFileSync('src/server/chatRoutes.ts', 'utf8');
const ticks = readFileSync('src/server/chatTicks.ts', 'utf8');
const status = readFileSync('src/components/student-portal/tabs/StatusTab.tsx', 'utf8');
const chat = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const manager = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const studentPortal = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
const tutorPortal = readFileSync('src/components/tutor-portal/TutorPortal.tsx', 'utf8');

// 1. Slower status clock.
ok(status.includes("if (st.kind === 'text') return Math.min(12000, Math.max(5500, 3000 + (st.text || '').length * 50));"), 'text updates run slower and scale by length');
ok(status.includes("if (st.kind === 'photo') return 7000;"), 'photos run seven seconds');
ok(status.includes('if (!st) return 7000;'), 'the fallback clock is slower too');
ok(!status.includes("Math.min(9000, Math.max(4000, 2200 +"), 'the old fast clock is gone');

// 2. The clock pauses while the reply box is open and resumes once the
// reply is actually sent.
ok(status.includes('if (ownerSheet || replyOpen) {'), 'the clock pauses for the reply box too');
ok(status.includes('}, [ownerSheet, replyOpen]);'), 'the pause effect re-runs when the reply box opens or closes');
ok(!status.includes("onFocus={() => { pausedRef.current = true; }}"), 'the input focus toggle is gone');
ok(!status.includes("onBlur={() => { pausedRef.current = false; }}"), 'the input blur toggle is gone');
const holdGuard = status.split('if (!ownerSheet && !replyOpen) {').length - 1;
ok(holdGuard === 3, 'all three hold handlers leave the reply pause alone');
ok(status.includes("setReplyNote('Reply sent');\n        replyInputRef.current?.blur();\n        // Batch 280: the box closes the moment the reply is out, so the\n        // white line starts moving again exactly then.\n        setReplyOpen(false);"), 'the reply box closes the moment the reply is sent');
ok(status.includes('onClick={() => { replyInputRef.current?.blur(); pausedRef.current = false; setReplyOpen(false); }}'), 'backing out of the reply box still unpauses');

// 3. The quote opens the status at once, over the open thread.
ok(studentPortal.includes('const [statusOverChat, setStatusOverChat] = useState(false);'), 'the portal remembers the status opened over the chat');
ok(studentPortal.includes('setStatusScreenOpen(true); setStatusOverChat(true); }}'), 'a quote tap opens the status over the open thread');
ok(studentPortal.includes('statusScreenOpen && (!hideBottomNav || statusOverChat)'), 'the status screen shows even while the thread hides the bottom nav');
ok(studentPortal.includes('onDeepLinkExit={() => { setStatusScreenOpen(false); setStatusOverChat(false); }}'), 'closing the deep-linked status lands the user back in the chat');
ok(status.includes('onDeepLinkExit?: () => void') && status.includes('onDeepLinkConsumed, onDeepLinkExit'), 'the status core takes the exit callback');
ok(status.includes('const dlOpenedRef = React.useRef(false);'), 'the core remembers a deep-linked viewer');
ok(status.includes('dlOpenedRef.current = true;'), 'the deep link marks its viewer');
ok(status.includes('if (dlOpenedRef.current) {\n      dlOpenedRef.current = false;\n      onDeepLinkExit?.();\n    }'), 'closing that viewer hands control back');
ok(tutorPortal.includes("onOpenStatusReply={(link) => { setStatusDeepLink({ ...link, nonce: Date.now() }); setChatMode('status'); }}"), 'the staff chat still jumps to its status screen');

// 4. Old chats tick from every later message, not just the first.
ok(!ticks.includes('floors?: Record<string, number>'), 'the first-message floors rule is gone');
ok(ticks.includes('memberMsgAts?: Record<string, number[]>'), 'the tick rule takes every member message time');
ok(ticks.includes('(memberMsgAts[uid] || []).some((t) => t > at)'), 'any later member message counts as seen');
ok(server.split('memberMsgAts').length >= 6, 'both message readings build the member message times');
ok(server.split('tickFor(m.at, readStates, caller.uid, otherUids, memberMsgAts)').length === 3, 'both readings pass them to the tick rule');
const now = 1000000;
ok(tickFor(now, {}, 'me', ['you']) === 'sent', 'no receipts: single tick');
ok(tickFor(now, { you: { deliveredAt: now + 5 } }, 'me', ['you']) === 'delivered', 'delivered receipt: double tick');
ok(tickFor(now, { you: { seenAt: now + 5 } }, 'me', ['you']) === 'seen', 'seen receipt: yellow tick');
ok(tickFor(now, {}, 'me', ['you'], { you: [now + 500] }) === 'seen', 'old chat: their later reply counts as seen');
ok(tickFor(now, {}, 'me', ['you'], { you: [now - 500] }) === 'sent', 'their earlier message proves nothing about later ones');
ok(tickFor(now, {}, 'me', ['you'], { you: [now - 500, now + 900] }) === 'seen', 'a later turn proves a later message was read (batch 280)');
ok(tickFor(now, {}, 'me', ['you', 'them'], { you: [now + 500] }) === 'sent', 'groups still tick all-or-nothing');
ok(tickFor(now, {}, 'me', ['you', 'them'], { you: [now + 500], them: [now + 500] }) === 'seen', 'groups tick seen when every member proves it');
ok(tickFor(now, { them: { deliveredAt: now + 5 } }, 'me', ['you', 'them'], { you: [now + 500] }) === 'delivered', 'receipt + reply proof together tick delivered');

// 5. The batch 278 checks, carried again: the mirror and the three
// readings, locked replies, skeletons, and the deep link wiring.
ok(!server.includes('function tickFor'), 'the tick rule no longer lives in chatRoutes');
ok(server.includes("import { tickFor } from './chatTicks';"), 'chatRoutes imports the tick rule');
ok(server.includes('ownerUid: cleanStr(ownerUid, 64),'), 'the mirror stores the status it answers');
ok(server.split('statusId: cleanStr(v.statusReply.statusId, 64)').length >= 4, 'all three readings hand the ids to the app');
ok(status.includes("return typeof known === 'boolean' ? !mine && known : true;"), 'the lock starts on for an unknown owner, so no Comment flash (batch 282 re-anchor)');
ok(status.includes("setRepliesLocked(typeof knownLock === 'boolean' ? !mine && knownLock : true);"), 'moving to the next person still locks an unknown owner before the fetch (batch 282 re-anchor)');
ok(!status.includes('Replies are switched off on this status'), 'the replies-are-off caption is gone');
ok(status.includes('<div className="flex flex-col items-center gap-2">{loveButton}</div>'), 'the locked box is the love button alone');
ok(status.includes('const StatusSkeleton'), 'the status page has a skeleton');
ok(status.includes('{!data && !failed && <StatusSkeleton />'), 'the skeleton shows while the first sync runs');
ok(status.includes('{data && !showLists && ('), 'the no-updates card only speaks once data is in');
ok(chat.includes('aria-label="Loading chats"'), 'the chat list loads as skeleton rows');
ok(!chat.includes('rounded-3xl p-8 border border-slate-200/90 shadow-sm flex items-center justify-center'), 'the chat list spinner card is gone');
ok(chat.includes('aria-label="Loading messages"'), 'the thread loads as skeleton bubbles');
ok(manager.includes('aria-label="Loading chats"'), 'the staff chat list loads as skeleton rows too');
ok(chat.includes('onOpenStatusReply?: (link: { ownerUid: string; statusId: string'), 'ChatTab takes the open-status callback');
ok(chat.includes('aria-label="Open the status this reply answers"'), 'the student quote is a button when the ids are in');
ok(manager.includes('aria-label="Open the status this reply answers"'), 'the staff chat quote opens the status too');
ok(chat.includes('statusId?: string; ownerUid?: string'), 'the message type carries the ids');
ok(manager.includes('statusId?: string; ownerUid?: string'), 'the staff message type carries the ids');
ok(status.includes('export interface StatusDeepLink') && status.includes('startStatusId: deepLink.statusId'), 'the status viewer opens the exact quoted status');
ok(studentPortal.includes('deepLink={statusDeepLink} onDeepLinkConsumed'), 'the student status page receives and consumes the link');
ok(tutorPortal.includes('<StaffStatusScreen deepLink={statusDeepLink}'), 'the staff status screen receives the link');

console.log(`batch280: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
