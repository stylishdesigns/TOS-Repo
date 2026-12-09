/**
 * Batch 156: the friend system. A tapped name in a channel or group opens a
 * profile card with the person's chat name, facility, best mock percentage
 * and the right action buttons (friend request, chat), the friend-request
 * inbox rides the Chats header with a badge, and the new-chat sheet lists
 * friends at other facilities. The server already held the friend-request
 * routes; the card and inbox read them, and every rule stays enforced
 * server-side.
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
const pkg = readFileSync('package.json', 'utf8');

// --- the profile card on the server ---
ok('the member-profile route is registered', chatRoutes.includes("app.get('/api/student/chat/member-profile'"));
ok('memberProfileFor exists', chatRoutes.includes('async function memberProfileFor(caller: Caller'));
ok('the card reports the role (tutors detected, not only students)', chatRoutes.includes("collection('tutors').where('uid', '==', id)"));
ok('the card reports the facility name', chatRoutes.includes('const centreName = (await centreNamesFor'));
ok('the card shows the best mock percentage from submitted attempts', chatRoutes.includes(".where('uid', '==', id).where('status', '==', 'submitted')") && chatRoutes.includes('scoreScaled'));
ok('a facility with no mocks shows no percentage (null, never zero)', chatRoutes.includes('let bestMockPercent: number | null = null'));
ok('the student photo comes from their students record', chatRoutes.includes("collection('students').doc(id)"));
ok('friendship is settled from the pair document, never a scan', chatRoutes.includes("collection('chatFriendRequests').doc(pairId('fr', caller.uid, id))"));
ok('the card distinguishes request sent from request received', chatRoutes.includes("'request_sent'") && chatRoutes.includes("'request_received'"));
ok('the pending card carries the request id so the answer buttons work', chatRoutes.includes('requestId = fr.exists ? fr.id : null'));
ok('requests only run across centres', chatRoutes.includes("!sameCentre && targetSettings.friendRequests === 'everyone'"));
ok('chat across centres needs friendship first', chatRoutes.includes("relation === 'friends' && target.isStudent && targetSettings.messages !== 'nobody'"));
ok('same-facility chats follow the target\u2019s messaging choice (batch 157)', chatRoutes.includes(": sameCentre ? targetSettings.messages !== 'nobody'"));
ok('the card is info only and previews the rules', chatRoutes.includes('this card only previews them'));

// --- the requests inbox ---
ok('the Chats header has a friend-requests icon', chatTab.includes('aria-label="Friend requests"'));
ok('the badge shows the pending count', chatTab.includes('{pendingCount > 0 && ('));
ok('the badge count comes from the friends list', chatTab.includes("/api/student/chat/friends'"));
ok('FriendRequestsScreen exists', chatTab.includes('const FriendRequestsScreen: React.FC'));
ok('the inbox shows incoming with Accept and Reject', chatTab.includes("respond(it, 'accept')") && chatTab.includes("respond(it, 'decline')"));
ok('the inbox lists requests the student sent', chatTab.includes('Requests you sent'));
ok('the inbox has an empty state', chatTab.includes('No friend requests yet.'));
ok('the inbox badge refreshes after accepting', chatTab.includes('onCount(rest.length)'));

// --- the profile card in the room ---
ok('MemberProfileCard exists', chatTab.includes('const MemberProfileCard: React.FC'));
ok('bubbles open the card from the sender name', chatTab.includes('setProfileCardUid(m.uid)'));
ok('comment names open the card too', chatTab.includes('setProfileCardUid(c.uid)'));
ok('TOS staff messages keep a plain name (no card)', chatTab.includes("m.role === 'tos' ? ("));
ok('the card fetches the member-profile route', chatTab.includes('/api/student/chat/member-profile?uid='));
ok('the card offers the friend-request button', chatTab.includes('Send friend request'));
ok('the card explains a locked request', chatTab.includes('not accepting friend requests'));
ok('the card offers Accept/Reject on a received request', chatTab.includes("respond('accept'") && chatTab.includes("respond('decline'"));
ok('the member card no longer opens a chat', !chatTab.includes('p.canChat') && chatTab.includes('const MemberProfileCard: React.FC<{ uid: string; onClose: () => void }>'));
ok('the card shows the best mock score row', chatTab.includes('Best mock score'));

// --- the new-chat sheet lists friends ---
ok('the new-chat sheet fetches friends', personalChat.includes('/api/student/chat/friends'));
ok('the sheet has a friends-at-other-facilities section', personalChat.includes('Friends at other facilities'));
ok('a friend row opens their chat directly', personalChat.includes('onOpenChat(f.chatId, f.username)'));

// --- the test chain keeps growing ---
ok('the npm test chain runs batch 156 through 225', pkg.includes('batch165.test.ts && npx tsx src/components/tos/batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts && npx tsx src/components/tos/batch169.test.ts && npx tsx src/components/tos/batch170.test.ts && npx tsx src/components/tos/batch172.test.ts && npx tsx src/components/tos/batch173.test.ts && npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
console.log(`batch156: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
