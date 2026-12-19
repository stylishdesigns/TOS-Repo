// Batch 161: the privacy choices say only Everybody or Nobody (no tutorial
// words), a chat that already exists always opens no matter the owner's
// choice, the pickers stop locking people the caller already chats with,
// and a member who locked messaging to Nobody closes replies on their
// statuses too while loves stay open. Staff keep their pass.
import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fail++; console.error('FAIL', m); } };

const routes = readFileSync('src/server/chatRoutes.ts', 'utf8');
const mgr = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const status = readFileSync('src/components/student-portal/tabs/StatusTab.tsx', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')).scripts.test as string;

// 1. Labels: Everybody and Nobody only, nothing tutorial-specific.
ok(mgr.includes("{ value: 'everyone', label: 'Everybody' },") || mgr.includes("{ value: 'everyone', label: 'Everybody' }"), 'the everyone choice is labelled Everybody');
ok(!mgr.includes("Everyone on Tutorial OS"), 'no tutorial wording in the choice labels');
ok(mgr.split("label: 'Everybody'").length >= 3, 'both choice lists use Everybody');
ok(mgr.includes('while it says Everybody.'), 'the staff-pass hint names the Everybody choice');
ok(!mgr.includes('while it says Everyone.'), 'the old Everyone hint is gone');

// 2. Existing chats always open under Nobody; new chats stay locked.
ok(routes.includes("if (!snap.exists && !(staffRole && target.isStudent) && targetSettings.messages === 'nobody') {"),
  'the messaging lock only fires when no chat exists yet');
ok(routes.includes('A conversation that already exists always opens'), 'the rule is written down where it lives');
ok(routes.includes('is not opening new chats right now.'), 'the lock copy is unchanged for new chats');

// 3. The pickers never lock someone the caller already chats with.
ok(routes.includes('const chatPartners = new Set<string>();'), 'the caller\'s existing chat partners are collected');
ok(routes.includes("cleanStr(v?.kind, 12) !== 'personal'"), 'only personal chats count as existing conversations');
ok(routes.includes('nobodySet.has(x.uid) && !chatPartners.has(x.uid) && !(staffCaller && x.role'),
  'an existing chat partner is never locked');

// 4. Status replies: the owner\'s Nobody locks replies, loves stay open,
// staff keep their pass, the platform feed is never locked.
ok(routes.includes("if (centreId !== TOS_STATUS_CENTRE) {\n    const ownerSettings = await chatSettingsFor(ownerUid);\n    if (ownerSettings.messages === 'nobody') {"),
  'status replies check the owner\'s messaging choice');
ok(routes.includes('const staffPass = !!owner && owner.isStudent && cleanStr(identity.role, 20) !== \'student\';'),
  'staff keep their pass on status replies');
ok(routes.includes("Replies to ${owner.username}'s statuses are switched off."), 'the reply-lock copy names the owner');
const loveCore = routes.split('async function statusLoveCore').length;
ok(loveCore === 2, 'loves keep their own core, untouched by the reply lock');
ok(routes.split("chatSettingsFor(ownerUid)").length >= 2, 'both reply and read paths read the owner choice');

// 5. The viewer learns about the lock from the payload.
ok(status.includes('repliesLocked'), 'the viewer knows about the reply lock');
ok(!status.includes('Replies are switched off on this status') && status.includes('<div className="flex flex-col items-center gap-2">{loveButton}</div>'), 'the locked reply box is the love button alone, no caption (batch 278)');
ok(status.includes('repliesLocked ? ('), 'the reply input only renders when replies are open');
ok(status.includes("setRepliesLocked(!mine && !!d.repliesLocked)"), 'the owner\'s own viewer is never locked');
ok(status.includes('onClick={toggleLove}'), 'the love button stays right beside the lock');
ok(routes.includes('repliesLocked,'), 'the payload carries the flag');
ok(routes.includes('{ callerIsStaff: true }'), 'staff status reads pass the caller role');

// 6. The test chain runs this batch.
console.log(`batch 161: ${pass} checks, ${fail} failed`);
process.exit(fail ? 1 : 0);
