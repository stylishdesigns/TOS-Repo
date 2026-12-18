// Batch 934: the chat unread badge, personal chats only.
//
// The user's ask (Thu 17 Dec 2026): the student's chat orb badge must count
// ONLY unread personal messages, never groups or channels, must tally
// exactly, and must pick messages up live with no delay; the admin sidebar's
// Chat row and the tutor's Chat nav button get the same live personal-only
// number, sitting beside the label the way the Students and Tutors counts
// do; and the student channels screen's General/Subjects toggle goes white,
// not the facility colour.
//
// Shape:
//  - One cheap server route per portal (/api/student/chat/unread-badge and
//    /api/centre/chat/unread-badge) built on one shared personal-list rule:
//    kind 'personal', active, exactly two members including the caller, the
//    same personal loop the chat home and the staff bootstrap use.
//  - The student's orb polls its badge endpoint from the hub every 12
//    seconds while the app is visible (yielding to the open chat tab, whose
//    own overview already drives the badge) and at once on focus.
//  - The admin sidebar and the tutor nav poll the staff badge endpoint every
//    15 seconds on the same visible guard, the house standard for the chat
//    lists.
//  - The badge counts hidden at zero; the tutor badge caps at 99+.
//  - The General/Subjects toggle becomes a white knob on a quiet track, the
//    same look as the Personal/Library toggle, no brand fill.

import { existsSync } from 'fs';
import { readFileSync } from 'fs';

const pass: string[] = [];
const fails: string[] = [];
const ok = (msg: string, cond: any) => (cond ? pass.push(msg) : fails.push(msg));
const read = (f: string) => readFileSync(f, 'utf8');

const server = read('src/server/chatRoutes.ts');
const portal = read('src/components/student-portal/StudentPortal.tsx');
const chatTab = read('src/components/student-portal/tabs/ChatTab.tsx');
const nav = read('src/components/student-portal/tabs/chatNav.ts');
const navTest = read('src/components/student-portal/tabs/chatNav.test.ts');
const sidebar = read('src/components/layout/Sidebar.tsx');
const tutor = read('src/components/tutor-portal/TutorPortal.tsx');

// 1. The server: one badge number per portal, personal chats only.
ok('the student badge route exists', server.includes("app.get('/api/student/chat/unread-badge'"));
ok('the staff badge route exists', server.includes("app.get('/api/centre/chat/unread-badge'"));
ok('one shared personal-unread helper drives both', server.includes('async function personalUnreadTotal('));
ok('the helper keeps only kind personal and active', server.includes("if (v.kind !== 'personal' || v.active === false) return;"));
ok('the helper requires exactly two members', (server.match(/members\.length !== 2/g) || []).length >= 2);
ok('the badge reads with the overview parity seed', server.includes('unreadFor(id, callerUid, { seedIfNew: true })'));
ok('the staff badge admits owner admin tutor', server.includes("await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);"));
ok('chat off the plan reads zero, not an error', server.includes("if (entitlements.chat !== true) return res.json({ ok: true, unread: 0 });"));

// 2. The student orb: personal only, and it keeps itself live on the hub.
ok('the orb badges from personal unread only', portal.includes('setOrbUnread(personalUnread(cached.groups))'));
ok('the cached rows carry kind', portal.includes("groups?: { unread?: number; kind?: string; locked?: boolean }[]"));
ok('the orb polls its own badge endpoint', portal.includes("api('/api/student/chat/unread-badge')"));
ok('the hub poll keeps the house cadence', portal.includes('setInterval(tick, 12000)'));
ok('the poll yields to the open chat tab', portal.includes("activeTabRef.current !== 'chat'"));
ok('coming back to the app refreshes at once', portal.includes("window.addEventListener('focus', onVisible);"));
ok('the chat tab reports personal-only totals', chatTab.includes('onUnreadTotal?.(personalUnread((res as ChatOverview).groups || []));'));
ok('the old all-groups badge total is gone from the chat tab', !chatTab.includes('onUnreadTotal?.(totalUnread('));

// 3. The helper itself is unit tested.
ok('chatNav exports personalUnread', nav.includes('export function personalUnread('));
ok('the helper skips groups and channels', nav.includes("if (g.kind !== 'personal' || g.locked) continue;"));
ok('the tests cover the helper', navTest.includes('personalUnread counts only personal chats'));

// 4. The admin sidebar: Chat wears its badge like Students and Tutors.
ok('the chat row carries the badge', sidebar.includes("badge: chatUnread > 0 ? chatUnread : undefined"));
ok('the sidebar polls the staff badge endpoint', sidebar.includes('/api/centre/chat/unread-badge'));
ok('the sidebar poll keeps its cadence', sidebar.includes('setInterval(tick, 15000)'));

// 5. The tutor nav: the same badge on the Chat button.
ok('the tutor chat button carries the badge', tutor.includes('{chatUnread > 0 && ('));
ok('the tutor badge caps at 99+', tutor.includes("chatUnread > 99 ? '99+' : chatUnread"));
ok('the tutor polls the staff badge endpoint', tutor.includes('/api/centre/chat/unread-badge'));

// 6. The channels toggle is a white knob, no brand fill.
const toggleBlock = (chatTab.split('aria-label="Channels filter"')[1] || '').slice(0, 1200);
ok('the toggle sits on a quiet track', chatTab.includes('rounded-full bg-slate-100 p-1'));
ok('the active toggle is white with dark text', toggleBlock.includes('bg-white text-slate-900 shadow-sm'));
ok('no brand fill on either toggle half', !chatTab.includes("channelFilter === 'general' ? 'bg-orange-600") && !chatTab.includes("channelFilter === 'subjects' ? 'bg-orange-600"));

// 7. Chain placement: batch 934 is the newest test in the chain.
ok('no batch 952 yet', !existsSync('src/components/tos/batch952.test.ts'));

if (fails.length) { console.error(`batch934: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch934: ${pass.length} passed`);
