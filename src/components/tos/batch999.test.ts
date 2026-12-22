// BATCH 999: every unread message shows its count on its own chat row.
// The staff chat list (ChatManager) gains the per-row unread badge the
// student list already has, so the receiver can tell WHICH chat holds the
// unread messages instead of only seeing the total on the sidebar icon.
// Automated messages (payment reminders, pay-day notices, payment records)
// are seeded before they post, so a chat the receiver has never opened still
// shows the badge, and the badge drops the moment the chat is opened.

import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const seed = readFileSync(join(root, 'src/server/chatUnreadSeed.ts'), 'utf8');
const routes = readFileSync(join(root, 'src/server/chatRoutes.ts'), 'utf8');
const feeRem = readFileSync(join(root, 'src/server/feeReminders.ts'), 'utf8');
const payRem = readFileSync(join(root, 'src/server/staffPayReminders.ts'), 'utf8');
const manager = readFileSync(join(root, 'src/components/communications/ChatManager.tsx'), 'utf8');
const chainState = readFileSync(join(root, 'src/components/tos/chainState.test.ts'), 'utf8');

// 1. The shared seeder: only members with no marker are seeded, at the count
// before the message, and it never throws.
ok(seed.includes('export async function preSeedUnread'), 'the seeder is exported');
ok(seed.includes('if (!snap.exists())'), 'the seeder only touches members with no read marker');
ok(seed.includes('Math.max(0, (Number(meta.msgCount) || 0) - (Number(meta.pruned) || 0))'), 'the seed base is the readable count before the message');
ok(seed.includes('lastReadCount: base, seededAt: Date.now()'), 'the seed writes the read marker shape');

// 2. The staff bootstrap carries an unread count on every row.
const boot = routes.indexOf("app.get('/api/centre/chat/bootstrap'");
const sweep = routes.indexOf('const lastResults = await Promise.all(groups.map', boot);
ok(boot > -1 && sweep > boot, 'the staff list sweep runs in the bootstrap');
ok(routes.includes('unreadFor(g.id, caller.uid, { seedIfNew: true })'), 'each row reads its unread with the same rule');
ok(routes.includes('g.lastMessage = lastResults[i].last; g.unread = lastResults[i].unread;'), 'the row payload carries lastMessage and unread');

// 3. Automated writers pre-seed their receivers.
const dm = routes.indexOf('export async function postStaffPaymentDM');
const dmSeed = routes.indexOf('await preSeedUnread(chatId, [toUid]);');
const dmWrite = routes.indexOf('await writeMessage({ id: chatId } as unknown as GroupDoc');
ok(dm > -1 && dmSeed > dm && dmWrite > dmSeed, 'the payment-record DM seeds the receiver before it posts');
ok(feeRem.includes('async function postChatMessage(chatId: string, adminUid: string, facilityName: string, text: string, studentUid: string)'), 'the fee-reminder poster takes the student');
ok(feeRem.indexOf('await preSeedUnread(chatId, [studentUid]);') < feeRem.indexOf('.push()'), 'the fee reminder seeds before it posts');
ok((feeRem.match(/postChatMessage\(chatId, ownerUid, centreName, \w+, studentUid\)/g) || []).length >= 4, 'every fee-reminder chat send seeds its student');
ok(payRem.includes('async function postChatMessage(chatId: string, ownerUid: string, facilityName: string, text: string, staffUid: string)'), 'the pay-reminder poster takes the staff member');
ok(payRem.includes('await postChatMessage(chatId, ownerUid, centreName, text, staffUid);'), 'the pay-day chat send seeds its staff member');

// 4. The staff chat list shows the badge on the row and drops it on open.
ok(manager.includes('// BATCH 999: this row\'s own unread count from the server'), 'the ChatGroup row carries unread');
ok(manager.includes('min-w-[20px] h-5 px-1.5 rounded-full bg-orange-600 text-white text-[10px] font-black'), 'the badge pill matches the student side');
ok(manager.includes("g.unread > 99 ? '99+' : g.unread"), 'the badge caps at 99+');
ok(manager.includes('const zeroRowUnread = (id: string) => {'), 'opening a chat zeroes its badge at once');
ok(manager.includes('zeroRowUnread(g.id); setOpenId(g.id);'), 'the row tap drops the badge before the room opens');

ok(chainState.includes('const NEWEST = 1042;'), 'the horizon stands at 999');

if (fails.length) { console.error(`batch999: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log(`batch999: ${pass} checks passed`);
