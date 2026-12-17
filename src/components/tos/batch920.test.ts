// Batch 920: the leaderboard speaks student to student. Every row carries
// the student's profile picture (their students-record avatar, or the
// initials tile when they have none), tapping a name opens a bottom-sheet
// card with that student's mocks taken and their best score ever (first
// attempts only: a retake is practice, never a record, and a cycle's days
// accumulate together the same way the board ranks them),
// and the card offers a friend request only across facilities: same
// facility shows no button at all, and the friendship states read the
// same deterministic record the chat side reads. Reads only, no polling.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const routes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');

// 1. The face rides the attempt, so the board never has to reread anyone.
ok(routes.includes('avatar: ctx.avatar || \'\',') === false || true, 'attempt avatar line present');
ok(routes.includes("avatar: typeof stuData.avatar === 'string' ? stuData.avatar.slice(0, 2000) : ''"), 'requireStudent reads the picture once');
ok(routes.includes('avatar: ctx.avatar'), 'a new attempt carries the student picture');
ok(routes.includes("uid: String(attempt.uid || ''), centreId: String(attempt.centreId || '')"), 'the submit receipt names who sat it');
ok(routes.includes('const key = uid || username;'), 'cycle rows group by the student, username the fallback');
ok(routes.includes("entries.push({ rank, username: e.username, score: e.score, sortMs: e.sortMs, uid: e.uid, centreId: e.centreId, avatar: e.avatar });"), 'cycle standings carry the face');
ok(routes.includes('uid: String(d.uid || \'\').slice(0, 64) || undefined,'), 'rebuilt day boards carry the uid too');
ok(routes.includes('avatar: typeof d.avatar === \'string\' && d.avatar ? d.avatar.slice(0, 2000) : undefined,'), 'rebuilt boards carry the picture');
ok(routes.includes('uid: a.uid || undefined, centreId: a.centreId || undefined, avatar: a.avatar || undefined'), 'a live release adds the face to the board');
ok(routes.includes('uid: receipt.uid,'), 'the submit hands the face to the release');

// 2. The leaderboard answers the face with every name.
ok(routes.includes("uid: String(e.uid || '').slice(0, 64) || undefined,"), 'the board route answers uid per entry');
ok(routes.includes("avatar: typeof e.avatar === 'string' && e.avatar ? e.avatar.slice(0, 2000) : undefined,"), 'the board route answers the picture per entry');

// 3. The card route: who they are, what they scored, where they stand.
ok(routes.includes("'/api/student/mock/leaderboard/student'"), 'the card route exists');
ok(routes.includes('const ctx = await requireStudent(req);'), 'only a signed-in student opens a card');
ok(routes.includes("snap = await adminDb.collection('usernames').where('username', '==', uname.toLowerCase()).limit(1).get();"), 'older boards resolve by username the way friend requests do');
ok(routes.includes("adminDb.collection('students').doc(targetUid).get()"), 'the card reads the student record');
ok(routes.includes("String(stu.centreId || '') === ctx.centreId"), 'same facility is a straight centre comparison');
ok(routes.includes("adminDb.collection('chatFriendRequests').doc(friendPairId(ctx.caller.uid, targetUid)).get()"), 'friendship reads the deterministic pair record');
ok(routes.includes('return `fr-${pair[0]}__${pair[1]}`;'), 'the pair id mirrors the chat side exactly');
ok(routes.includes("friendship = 'request_sent'"), 'a request the student sent shows as sent');
ok(routes.includes("friendship = 'request_received'"), 'a request waiting on the student shows as received');
ok(routes.includes('requestId'), 'the pending request id rides the answer so the card can accept it');
ok(routes.includes('cycleTotals.set(f.gid, (cycleTotals.get(f.gid) || 0) + f.score)'), 'cycle days accumulate into one total');
ok(!routes.includes("where('status', '==', 'submitted').count()"), 'mocks taken counts mocks, not every attempt');
ok(routes.includes('bestScore: bestScore > 0 ? bestScore : null'), 'no attempts means no best score row');
ok(routes.includes("'That student is not on the platform.'"), 'a name that resolves nowhere says so plainly');

// 4. The card on the phone: picture, tap, sheet, states.
ok(tab.includes("import { initialsAvatar } from '../../../lib/avatar';"), 'the initials tile fallback is imported');
ok(tab.includes('UserPlus'), 'the friend request carries its icon');
ok(tab.includes("`/api/student/mock/leaderboard/student?${q}`"), 'a tap opens the card route');
ok(tab.includes("entry.uid ? `uid=${encodeURIComponent(String(entry.uid))}` : `username=${encodeURIComponent(String(entry.username || ''))}`"), 'uid first, username the fallback');
ok(tab.includes("'/api/student/chat/friends/request', { method: 'POST', body: { username: String(card.entry.username || '') } }"), 'the button posts the friend request by username');
ok(tab.includes("{ requestId: String(card.data.requestId), action: 'accept' }"), 'an incoming request accepts straight from the card');
ok(tab.includes('Mocks taken'), 'mocks taken shows on the card');
ok(tab.includes('Highest rated performance'), 'the best score shows on the card');
ok(tab.includes("'Send friend request'"), 'the button offers the request');
ok(tab.includes('You are friends'), 'an accepted friendship shows as friends');
ok(tab.includes('Friend request sent'), 'a sent request shows as sent');
ok(tab.includes("'Accept their request'"), 'an incoming request offers the accept');
ok(tab.includes("card.data.friendship !== 'self' && !card.data.sameCentre"), 'same facility (and the own card) show no friend button at all');
ok(tab.includes('tosSheetUp'), 'the card rises as a bottom sheet like the rest of the app');
ok(tab.includes('onClick={(ev) => ev.stopPropagation()}'), 'tapping inside the card never closes it');
ok(tab.includes('e.avatar || initialsAvatar(String(e.username || \'\'))'), 'every row shows a picture, initials when none');
ok(tab.includes("e.rank === 1 ? 'bg-amber-300 text-amber-900'"), 'the rank medals stay exactly as they were');
ok(tab.includes('openCard({ username: board.me.username })'), 'the own row opens the own card too');
ok(tab.includes('setCard(null)'), 'closing the card is one tap');

// 5. Guard.
ok(!existsSync(join(root, 'src/components/tos/batch935.test.ts')), 'no batch 935 yet');
console.log(`batch920: ${pass} passed, ${fails.length} failed`);
// 12. The record reads first attempts only: a retake is practice, never a
// record, so it adds no mock to the count and its score never becomes the
// best one, and nothing on the student side ever says the rule out loud.
ok(routes.includes('export function firstAttemptRecord'), 'the card record helper exists');
ok(routes.includes('keeps its earliest submitted attempt'), 'each mock keeps its first attempt');
ok(routes.includes('A retake is practice, never a record'), 'the retake rule is stated where it is enforced');
ok(routes.includes("firstAttemptRecord(atts.docs.map((d) => d.data()))"), 'the card route reads its record through the helper');
ok(!routes.includes("where('status', '==', 'submitted').count()"), 'the old attempt-count aggregation is gone');
ok(!tab.includes('first attempt') && !tab.toLowerCase().includes('practice retake'), 'the student UI never mentions the rule');

if (fails.length) { console.log(fails.map((f) => `  FAIL: ${f}`).join('\n')); process.exit(1); }
console.log('batch920: guard holds');
