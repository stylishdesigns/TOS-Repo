// Batch 260: the message feeds now deliver the status a reply answers.
// Batch 257 taught the mirror to store the status context on the mirrored
// reply, and taught both threads to quote it, but the read endpoints that
// serve the student and tutor message feeds rebuilt each row field by field
// and dropped statusReply on the way out, so the app never received it. This
// batch passes the context through every chat messages read (student, centre
// and TOS channel) so the quote block can actually render.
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

// --- 1. Every messages read passes the status context through ---
ok(server.split('statusReply: v.statusReply && typeof v.statusReply === \'object\' ? {').length === 4, 'all three message reads carry the statusReply mapping');
ok(server.split('// Batch 260: a mirrored status reply carries the status it answers').length === 4, 'the batch 258 comment sits above each read mapping');
ok(server.includes('ownerName: cleanStr(v.statusReply.ownerName, MAX_NAME_CHARS),'), 'the read mapping carries the owner name');
ok(server.includes('text: String(v.statusReply.text ?? \'\').slice(0, 120),'), 'the read mapping re-truncates the status text');
ok(server.includes("photoUrl: typeof v.statusReply.photoUrl === 'string' ? v.statusReply.photoUrl.slice(0, 2000) : null,"), 'the read mapping carries the status photo');
ok(server.includes("videoUrl: typeof v.statusReply.videoUrl === 'string' ? v.statusReply.videoUrl.slice(0, 2000) : null,"), 'the read mapping carries the status video');

// --- 2. The batch 257 mirror and quotes still stand behind it ---
ok(server.includes('const statusReply = {') && server.includes('          { statusReply },\n        );'), 'the mirror still writes the status context');
for (const [name, src] of [['ChatTab', chatTab], ['ChatManager', chatMgr]] as const) {
  ok(src.includes("Replied to {m.statusReply.ownerName || m.statusReply.ownerUsername || 'a status'}'s status"), `${name} still quotes the status owner`);
  ok(src.includes('m.statusReply.photoUrl ? (') && src.includes('m.statusReply.videoUrl ? ('), `${name} still shows the status media`);
}

// --- 3. Neighbour contracts ---
ok(statusTab.includes('flex-1 min-w-0 h-11 rounded-full px-4 text-base font-medium outline-none shadow-lg'), 'batch252 status reply input intact');
ok(server.includes('are switched off.'), 'batch161 reply lock copy intact');
ok(chatTab.includes('setInterval(tick, 12000)') && chatMgr.includes('setInterval(tick, 15000)'), 'batch254 list polls intact');

console.log(`batch260: ${passed} passed, ${failed} failed`);
if (failed) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
