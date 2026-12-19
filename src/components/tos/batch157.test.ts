/**
 * Batch 157: personal chat privacy, narrowed to Everyone or Nobody, for every
 * member. Students, tutors and admins each carry their own two choices on
 * their own record; the server checks the other person's choice on every
 * friend request and every one-to-one chat open. Staff members reaching a
 * student of their own facility keep the pass (admins AND tutors), so a
 * student's "Nobody" never locks out the staff responsible for them. The
 * automatic-acceptance section is retired: every request is answered by hand.
 */
import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean) {
  if (cond) pass++;
  else {
    fail++;
    console.log('FAIL: ' + name);
  }
}

const chatRoutes = readFileSync('src/server/chatRoutes.ts', 'utf8');
const chatTab = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const personalChat = readFileSync('src/components/student-portal/tabs/PersonalChat.tsx', 'utf8');
const chatManager = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// --- the settings model on the server ---
ok('the choices narrowed to two for friend requests', chatRoutes.includes("const CHAT_FRIEND_REQUEST_CHOICES = ['everyone', 'nobody'];"));
ok('the choices narrowed to two for messages', chatRoutes.includes("const CHAT_MESSAGE_CHOICES = ['everyone', 'nobody'];"));
ok('autoAccept is gone from the settings type', !chatRoutes.includes('autoAccept: string'));
ok('the defaults are Everyone for both choices', chatRoutes.includes("const CHAT_SETTINGS_DEFAULTS = { friendRequests: 'everyone', messages: 'everyone' };"));
ok('old centre/class request choices migrate to Nobody on read', chatRoutes.includes("fr === 'centre' || fr === 'class' ? 'nobody'"));
ok('old friends-only messaging choices migrate to Everyone on read', chatRoutes.includes("ms === 'friends' || ms === 'friends_class' ? 'everyone'"));
ok('settings are documented as per member, not per student', chatRoutes.includes('one doc per MEMBER in the chatSettings collection'));

// --- the server enforcement ---
ok('the open route re-checks the target choice on every chat', chatRoutes.split('chatSettingsFor(targetUid)').length >= 3);
ok('a student Nobody closes new same-centre chats too', !chatRoutes.includes(': sameCentre ? true'));
ok('the staff pass covers admins AND tutors reaching their own students', chatRoutes.includes('if (!snap.exists && !(staffRole && target.isStudent) && targetSettings.messages === \'nobody\')'));
ok('the staff pass never reaches across centres (staff stay blocked there first)', chatRoutes.includes("if (staffRole || !target.isStudent) {\n      throw httpError(403, 'Staff can only chat with people in their own facility.');"));
ok('friend requests only pass an Everyone choice', chatRoutes.includes("if (targetSettings.friendRequests === 'nobody') {\n        throw httpError(403, `${target.username} is not accepting friend requests right now.`);\n      }"));
ok('friend requests are always answered by hand now', chatRoutes.includes("status: 'pending',\n        createdAt: existing.exists") && !chatRoutes.includes("targetSettings.autoAccept === 'auto' ? 'accepted'"));
ok('the card previews the same-centre lock from the target choice', chatRoutes.includes(': sameCentre ? targetSettings.messages !== \'nobody\''));

// --- staff settings routes ---
ok('staff have their own settings read route', chatRoutes.includes("app.get('/api/staff/chat/settings'"));
ok('staff have their own settings save route', chatRoutes.includes("app.post('/api/staff/chat/settings'"));
ok('staff settings accept admins and tutors', (chatRoutes.match(/requireMembership\(caller, centreId, \['owner', 'admin', 'tutor'\]\)/g) || []).length >= 4);
ok('staff settings share the same per-person doc', (chatRoutes.match(/collection\('chatSettings'\)\.doc\(caller\.uid\)/g) || []).length >= 2);

// --- the student screen ---
ok('the student screen offers exactly two friend-request choices', !chatTab.includes("value: 'centre'") && !chatTab.includes("value: 'friends'") && !chatTab.includes("value: 'friends_class'"));
ok('the automatic-acceptance section is gone from the student screen', !chatTab.includes('When I get a friend request') && !chatTab.includes('AUTO_ACCEPT_OPTIONS'));
ok('the staff-pass hint is gone from the student settings', !chatTab.includes('Admins and tutors at your facility can always message you.'));

// --- the locked buttons in the pickers ---
ok('the directory flags members who closed their messages', chatRoutes.includes('chatNobodySet'));
ok('the directory reads settings in 10-key chunks, not one read per member', chatRoutes.includes('uids.length; i += 10'));
ok('the staff caller keeps the pass over their own students in the directory', chatRoutes.includes("!(staffCaller && x.role === 'student')"));
ok('the staff directory sends the staff-caller flag', chatRoutes.includes('{ staffCaller: true }'));
ok('the new-chat sheet shows a locked Chat button for students', personalChat.includes("s.chatLocked ? 'bg-slate-100 text-slate-400' : 'bg-orange-600 text-white'"));
ok('the new-chat sheet shows a locked Chat button for staff', personalChat.split("s.chatLocked ? 'bg-slate-100 text-slate-400' : 'bg-orange-600 text-white'").length >= 3);
ok('locked friends show a locked button too', personalChat.includes('f.chatLocked'));

// --- the staff privacy sheet ---
ok('the staff chat section has a My chat privacy entry', chatManager.includes('StaffChatPrivacySheet') && chatManager.includes('aria-label="My chat privacy"'));
// Batch 262: the privacy button's icon is now the Settings2 sliders the student
// chat uses (the ShieldCheck marker this check used is retired), and it is the
// only sliders button in the header, still outside the admin-only block.
ok('the sheet is reachable for tutors too (outside the admin-only block)', chatManager.split('<Settings2 className="w-4 h-4" />').length - 1 === 1);
ok('the staff sheet reads the staff settings route', chatManager.includes('/api/staff/chat/settings?centreId='));
ok('the staff sheet saves with its centre attached', chatManager.includes("{ method: 'POST', body: { centreId, ...values } }"));

// --- the chain ---
console.log(`batch157: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
