// Batch 1081: automated chat sends stop counting on the admin's own badge.
// The fee-reminder flow and the staff-pay-reminder flow post straight into
// RTDB without writeMessage, and neither marked the admin as read after its
// own send, so every reminder stacked +1 unread on the admin's Chat tab even
// though the admin's automated voice wrote the words. Both flows now move
// the sender's marker exactly the way the writeMessage path has done since
// batch 998; the receiver's unread badge comes from the preSeedUnread seed
// and is untouched. chatAutoPosts posts as TOS into the TOS channel, which
// is not a personal chat, so it never touched a badge and stays unchanged.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const fee = readFileSync(join(root, 'src/server/feeReminders.ts'), 'utf-8');
const staff = readFileSync(join(root, 'src/server/staffPayReminders.ts'), 'utf-8');
const auto = readFileSync(join(root, 'src/server/chatAutoPosts.ts'), 'utf-8');
const routes = readFileSync(join(root, 'src/server/chatRoutes.ts'), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

function fnBody(src: string, sig: string): string {
  const i = src.indexOf(sig);
  return i < 0 ? '' : src.slice(i, i + 1500);
}

// The fee-reminder poster marks the admin read after its own bump.
const feePost = fnBody(fee, 'async function postChatMessage');
ok(feePost.length > 0, 'the fee-reminder poster is found');
ok(feePost.includes('await preSeedUnread(chatId, [studentUid]);'), 'the student is still seeded before the send');
ok(feePost.includes('const bumped = await metaRef.transaction'), 'the meta bump is captured');
ok(feePost.includes('BATCH 1081'), 'the admin-read move carries its batch note');
ok(feePost.includes('typeof bumped.snapshot.val'), 'the bump result is guarded the way writeMessage guards it');
ok(feePost.includes('readable = Math.max(0, (Number(after.msgCount) || 0) - (Number(after.pruned) || 0))'), 'the readable count uses the batch 998 formula');
ok(feePost.includes('counters/${adminUid}/lastReadCount`).set(readable);'), 'the admin, not the student, is marked read');
ok(feePost.includes('set(readable)'), 'the marker moves to the post-send readable count');

// The staff-pay-reminder poster marks the owner read after its own bump.
const staffPost = fnBody(staff, 'async function postChatMessage');
ok(staffPost.length > 0, 'the pay-reminder poster is found');
ok(staffPost.includes('await preSeedUnread(chatId, [staffUid]);'), 'the staff member is still seeded before the send');
ok(staffPost.includes('const bumped = await metaRef.transaction'), 'the pay-reminder bump is captured');
ok(staffPost.includes('BATCH 1081'), 'the pay-reminder admin-read move carries its batch note');
ok(staffPost.includes('counters/${ownerUid}/lastReadCount`).set(readable);'), 'the owner, not the staff member, is marked read');
ok(staffPost.includes('set(readable)'), 'the pay-reminder marker moves to the post-send readable count');

// The staff-facing writeMessage path keeps its own batch 998 behaviour.
ok(routes.includes('Batch 998: the sender has read their own message by definition'), 'writeMessage keeps its batch 998 sender-read move');
ok(routes.includes('counters/${sender.uid}/lastReadCount`).set(readable);'), 'writeMessage still marks the sender read');

// chatAutoPosts is untouched: the TOS channel is not a personal chat.
ok(!auto.includes('lastReadCount'), 'the TOS channel poster sets no read counters');
ok(auto.includes("uid: 'tos-auto'"), 'the TOS channel poster still posts as TOS');
ok(auto.includes("kind', '==', 'tos_channel'"), 'the TOS channel poster still targets the TOS channel');

if (failed) { console.log(`batch1081 FAIL: ${failed} of ${passed + failed}`); process.exit(1); }
console.log(`batch1081 ok: ${passed} checks`);
