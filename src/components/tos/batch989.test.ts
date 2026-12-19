// BATCH 989: the facility group audience picker and the staff privacy trim.
// (1) The optional Subject field on facility chat groups is gone. Creating or
// editing a group asks exactly one thing instead: who the group belongs to —
// students, tutors, or the whole facility (all). Students never see the
// tutors-only groups, tutors never see the students-only ones, and admins
// and the owner see every group whatever the audience. Groups created before
// the picker read as all. (2) The staff chat privacy sheet loses the
// friend-request choice: staff only ever meet people from their own
// facility, where no friend request is ever needed. Students keep theirs,
// because the leaderboard is the one place they meet students from other
// facilities.

import { readFileSync } from 'fs';

const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) fails.push(msg); };

const chatRoutes = readFileSync('src/server/chatRoutes.ts', 'utf8');
const chatManager = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');
const batch309 = readFileSync('src/components/tos/batch309.test.ts', 'utf8');

// --- 1. the audience picker replaces the subject tag (server) ---
ok(chatRoutes.includes("const FACILITY_AUDIENCES = ['students', 'tutors', 'all'] as const;"), 'the facility audiences are students, tutors and all');
ok(/function groupAudienceOf\(raw: unknown\): FacilityAudience \{/.test(chatRoutes), 'groupAudienceOf normalizes the audience');
ok(chatRoutes.includes("(v as FacilityAudience) : 'all'"), 'an unknown or missing audience reads as all, so older groups stay visible');
ok(chatRoutes.includes('const audience = groupAudienceOf(body.audience);'), 'the create route takes the audience from the request');
ok(chatRoutes.includes('audience,\n        access,'), 'the created group doc carries its audience');
ok(chatRoutes.includes('update.audience = groupAudienceOf(body.audience);'), 'the edit route can change the audience');
ok(chatRoutes.includes("return groupAudienceOf(group.audience) !== 'tutors';"), 'students never see the tutors-only groups');
const sigBlock = chatRoutes.slice(chatRoutes.indexOf('function studentInGroup'), chatRoutes.indexOf('function studentInGroup') + 2400);
ok(!/return true;\n\}/.test(sigBlock), 'the always-show rule is gone from studentInGroup');
ok(chatRoutes.includes("(membership.role !== 'tutor' || groupAudienceOf(g.audience) !== 'students')"), 'tutors see the tutor and everyone groups; admins see everything');
ok(chatRoutes.includes('audience: groupAudienceOf(g.audience) } as any)'), 'the staff bootstrap carries each group audience');

// --- 2. the audience picker (client) ---
ok(!chatManager.includes('Subject (optional)'), 'the optional subject input is gone from the create form');
ok(!chatManager.includes('subject.trim()'), 'the create payload no longer sends a subject');
ok((chatManager.match(/<option value="all">For everyone<\/option>/g) || []).length === 2, 'both the create and the edit forms ask who the group is for');
ok(chatManager.includes('aria-label="Who the group is for"'), 'the audience picker is labelled');
ok(chatManager.includes('function audienceLabel'), 'the audience chip has a label helper');
ok(chatManager.includes("{group.kind !== 'tos_channel' ? ` · ${audienceLabel(group.audience)}` : ''}"), 'group rows show the audience instead of the subject');
ok(chatManager.includes('audience: editAudience,'), 'saving an edit sends the audience');
ok(chatManager.includes("'centre_admins' | 'all';"), 'the client group type knows the all audience');

// --- 3. the staff privacy trim ---
ok(!chatManager.includes('STAFF_FRIEND_REQUEST_OPTIONS'), 'the staff friend-request options are gone');
ok(!chatManager.includes('Who can send me a friend request'), 'the staff friend-request row is gone');
ok(chatManager.includes("group('Who can message me'"), 'the staff sheet keeps the messages choice');
ok(chatManager.includes('Students at your facility can always reach you while it says Everybody.'), 'the staff messages hint keeps its wording');

// --- 4. the chain horizon ---
ok(chainState.includes('const NEWEST = 990;'), 'the horizon stands at 990');
ok(batch309.includes('beyond 990'), 'the chain guard rides the new horizon');
ok(batch309.includes("existsSync('src/components/tos/batch990.test.ts')"), 'the guard pins batch 990 as the newest chain file');

if (fails.length) { console.error(`batch989: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log('batch989: 21 checks passed');
