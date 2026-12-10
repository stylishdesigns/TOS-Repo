// Batch 254: five fixes from the user's status-and-chat feedback.
// (1) A reply sent through a status lands in the recipient's personal chat
//     at once, students included, and chat lists refresh fast while the tab
//     is visible so nothing waits minutes to be seen.
// (2) Automated messages the facility admin sends (recorded payments,
//     reminders) carry the role 'staff', so the recipient's chat box must
//     label them Admin, never Student.
// (3) The tutor thread header carries the peer's picture and name centred,
//     matching the student portal's header.
// (4) The tutor settings icon is the same Settings2 sliders the student
//     chat uses.
// (5) Long-pressing text no longer opens the browser's copy / select-all /
//     search sheet; typing fields keep their selection.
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
const css = readFileSync('src/index.css', 'utf8');

// --- 1. Every status reply reaches the owner's DM ---
ok(server.includes("// Batch 254: every facility member's status reply reaches their DM,"), 'mirror comment names batch 254');
ok(server.includes('if (ownerRole) {'), 'mirror now runs for every facility member owner');
ok(!server.includes("['owner', 'admin', 'tutor'].includes(ownerRole)"), 'the staff-only mirror gate is gone');
ok(server.includes('so a status reply reads like a DM the\n  // moment it is sent'), 'mirror comment explains the DM behaviour');
// batch209 contract: the automated payment DM still writes the staff role.
ok(server.includes("role: 'staff',"), "postStaffPaymentDM still writes role 'staff'");

// --- 2. Chat lists refresh fast while visible ---
ok(chatTab.includes('setInterval(tick, 12000)'), 'student chat list polls every 12s while visible');
ok(chatTab.includes("if (document.visibilityState === 'visible') load();"), 'the poll only runs on a visible tab');
ok(chatTab.includes("window.addEventListener('focus', onVisible)"), 'returning to the app refreshes the list at once');
ok(!chatTab.includes('setInterval(load, 45000)'), 'the old 45s list poll is gone');
ok(chatMgr.includes('setInterval(tick, 15000)'), 'tutor chat list polls every 15s while visible');
ok(chatMgr.includes("window.addEventListener('focus', onVisible)"), 'the tutor list also refreshes on focus');
ok(chatMgr.includes('so the list refreshes every 15 seconds while the'), 'the list-poll comment explains itself');

// --- 3. Automated staff messages read as Admin, never Student ---
ok(chatMgr.includes("if (role === 'tutor') return 'Tutor';\n  if (role === 'student') return 'Student';\n  return 'Admin';"), 'roleChip maps every non-tutor non-student role to Admin');
ok(chatMgr.includes("if (role === 'student') return 'bg-slate-100 text-slate-500';"), 'roleChipClass keeps Student on its own colour');
ok(chatMgr.includes("if (role === 'tutor') return 'bg-amber-100 text-amber-700';"), 'roleChipClass keeps Tutor amber');
ok(chatTab.includes("m.role === 'centre_admin' ? 'Admin' : m.role === 'staff' ? 'Admin'"), 'the student portal also labels staff messages Admin');
ok(chatTab.includes("m.role === 'centre_admin' || m.role === 'staff'"), 'the student portal gives staff messages the admin chip colour');

// --- 4. Tutor thread header centred like the student's ---
ok(chatMgr.includes('flex-1 min-w-0 flex items-center justify-center gap-2.5'), 'the thread header centres its name block');
ok(chatMgr.includes('w-12 h-12 rounded-full bg-white/20 text-white flex items-center justify-center text-sm font-black'), 'the personal avatar matches the student header size');
ok(chatMgr.includes("${group.kind === 'personal' ? 'text-lg' : 'text-base'} font-black text-white truncate"), 'personal names carry the student header size');

// --- 5. Settings icon matches the student's sliders ---
ok(chatMgr.includes('  Settings2,'), 'ChatManager imports Settings2');
ok(chatMgr.includes("/* Batch 262: the tutor's chat settings icon is the same\n                  Settings2 sliders the student chat uses") && chatMgr.includes('<Settings className="w-4 h-4" />'), 'the privacy button keeps the Settings2 sliders while the admin settings button keeps the gear (batch 262 ruling)');
ok(chatMgr.includes('<Settings2 className="w-4 h-4" />'), 'the settings button renders the sliders icon');

// --- 6. No browser copy sheet on long-press ---
ok(css.includes('-webkit-touch-callout: none;'), 'long-press callouts are off');
ok(css.includes('user-select: none;'), 'text selection is off app-wide');
ok(/input, textarea, select, \[contenteditable\], \[contenteditable\] \* \{[\s\S]*?user-select: text;/.test(css), 'typing fields keep their selection');

// --- 7. Older contracts still hold ---
ok(server.includes('are switched off.'), 'batch161 reply lock copy intact');
ok(chatTab.includes("'text-lg' : 'text-base'} font-black"), 'batch251 DM header sizing intact');
ok(chatTab.includes('w-12 h-12 rounded-full bg-white/20'), 'batch251 DM avatar size intact');

console.log(`batch254: ${passed} passed, ${failed} failed`);
if (failed) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
