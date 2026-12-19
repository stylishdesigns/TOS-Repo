// Batch 255: two chat fixes from the user's feedback.
// (1) A message that mirrors a status reply carries the status it answers:
//     the server attaches owner, kind, text, background and media to the
//     mirrored row, and both portals' thread views show that context at the
//     head of the reply, so a status reply reads as a status reply and not
//     as a plain DM.
// (2) The chat composer's send button no longer hides off the right edge:
//     the student room's message inputs and the tutor thread's textarea
//     shrink with min-w-0 and type at 16px, and the tutor Send button holds
//     its place with shrink-0, the same fix batch 252 gave the status reply
//     row.
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';

let passed = 0;
let failed = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => {
  if (cond) { passed += 1; } else { failed += 1; fails.push(msg); }
};

const server = readFileSync('src/server/chatRoutes.ts', 'utf8');
const chatTab = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const chatMgr = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const statusTab = readFileSync('src/components/student-portal/tabs/StatusTab.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');

// --- 1. The mirrored reply carries the status it answers ---
ok(server.includes('Batch 255: the mirrored reply carries the status it answers'), 'mirror comment names batch 255');
ok(server.includes('const ownerInfo = await chatTargetInfo(ownerUid);'), 'the mirror resolves the status owner for the quote');
ok(server.includes('const statusReply = {'), 'the mirror builds the status context');
ok(server.includes("kind: cleanStr(sv.kind, 10) || 'text',"), 'the context carries the status kind');
ok(server.includes('text: cleanStr(sv.text, 120),'), 'the context carries a truncated status text');
ok(server.includes('photoUrl: cleanStr(sv.photoUrl, 2000),') && server.includes('videoUrl: cleanStr(sv.videoUrl, 2000),'), 'the context carries the status media');
ok(server.includes('          { statusReply },\n        );'), 'writeMessage receives the status context');

// --- 2. Both portals show the status at the head of the reply ---
for (const [name, src] of [['ChatTab', chatTab], ['ChatManager', chatMgr]] as const) {
  ok(src.includes("statusReply?: { ownerName: string; ownerUsername: string; kind: string; text: string; bg?: string; photoUrl?: string | null; videoUrl?: string | null; statusId?: string; ownerUid?: string } | null;"), `${name} message type carries statusReply`);
  ok(src.includes("Replied to {m.statusReply.ownerName || m.statusReply.ownerUsername || 'a status'}'s status"), `${name} quotes the status owner`);
  ok(src.includes("'Photo status'") && src.includes("'Video status'"), `${name} labels media statuses`);
  ok(src.includes('m.statusReply.photoUrl ? (') && src.includes('m.statusReply.videoUrl ? ('), `${name} shows the status media in the quote`);
  ok(src.includes("style={{ background: m.statusReply.bg || '#1e293b' }}"), `${name} shows a text status by its background`);
}

// --- 3. The send button stays on screen ---
ok(chatTab.split('flex-1 min-w-0 px-4 py-3 rounded-2xl bg-white border border-slate-200 text-base font-medium text-slate-800').length === 4, 'all three student composer inputs shrink and type at 16px');
ok(!chatTab.includes('flex-1 px-4 py-3 rounded-2xl bg-white border border-slate-200 text-sm font-medium text-slate-800'), 'the old composer class is gone');
ok(chatTab.includes('flex-1 min-w-0 px-4 py-3 rounded-2xl bg-white border border-slate-200 text-base font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-orange-300'), 'the active composer keeps its focus ring');
ok(chatMgr.includes('flex-1 min-w-0 resize-none px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-base font-medium text-slate-800'), 'the tutor thread textarea shrinks and types at 16px');
ok(!chatMgr.includes('flex-1 resize-none px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800'), 'the old tutor textarea class is gone');
ok(chatMgr.includes('active:scale-95 transition flex items-center gap-1.5 shrink-0'), 'the tutor Send button holds its place');

// --- 4. Older contracts still hold ---
ok(statusTab.includes('flex-1 min-w-0 h-11 rounded-full px-4 text-base font-medium outline-none shadow-lg'), 'batch252 status reply input intact');
ok(statusTab.includes('shrink-0 px-4 h-11 rounded-full font-black'), 'batch252 status reply send button intact');
ok(server.includes('are switched off.'), 'batch161 reply lock copy intact');
ok(chatTab.includes('setInterval(tick, 12000)'), 'batch254 student list poll intact');
ok(chatMgr.includes('setInterval(tick, 15000)'), 'batch254 tutor list poll intact');
ok(chatMgr.includes('  Settings2,'), 'batch254 settings icon intact');
ok(css.includes('user-select: none;') && css.includes('user-select: text;'), 'batch254 long-press CSS intact');
ok(chatTab.includes("'text-lg' : 'text-base'} font-black"), 'batch251 DM header sizing intact');

console.log(`batch256: ${passed} passed, ${failed} failed`);
if (failed) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
