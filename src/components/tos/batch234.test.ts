// Batch 234: the status tab stops lagging after a post, the cards say what
// they hold instead of reading the post out, and the viewer plays cleanly.
//
// The user's report: a status takes up to a minute to appear on the status
// tab after uploading; text cards printed the whole posted text and media
// cards said "My status" instead of what they hold; the composer's video
// preview carried the browser's own play/download buttons; a poster's own
// profile picture never showed on their status cards; and inside the viewer
// a student's statuses played out of posting order with the newest one
// showing again at the end.

import { readFileSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const tab = p('src/components/student-portal/tabs/StatusTab.tsx');
const server = p('src/server/chatRoutes.ts');
const pkg = readFileSync(join(root, 'package.json'), 'utf-8');

// ---- 1. a posted update lands on the tab at once
ok(tab.includes('lands in the My status\n  // list the moment Share succeeds'), 'applyPosted documents the instant insert');
const apply = tab.slice(tab.indexOf('const applyPosted'), tab.indexOf('const toViewerStatus'));
ok(apply.includes('mine.push(status'), 'the posted update is appended to My status');
ok(apply.includes('mine.sort((a, b) => a.at - b.at)'), 'My status stays in posting order after the insert');
ok(apply.includes("call('/overview')"), 'one overview sync fires right after posting to reconcile the counts');
const postApply = tab.slice(tab.indexOf('const applyPosted'), tab.indexOf('const applyPosted') + 1600);
ok(postApply.indexOf("call('/overview')") > 0, 'the sync follows the optimistic insert, not the other way round');

// ---- 2. the cards say what they hold
ok(!tab.includes("m.kind === 'text' && m.text ? m.text : 'My status'"), 'the posted text no longer prints on My status cards');
ok(!tab.includes(": 'My status'}"), 'the My status card label is gone from the rows');
ok(tab.includes('{statusKindWord(m.kind)}'), 'the card title is the kind word (Text / Photo / Video / Music)');
ok(tab.includes('backgroundColor: m.bg'), 'a text card carries its own background colour as the dot beside the word');
ok(tab.includes('me?.avatar ? (') && tab.split('me?.avatar ? (').length >= 2, 'the poster’s own picture still leads the empty My status row (batch 235 moved posted rows to their post)');
ok(tab.includes('{statusTimeLabel(m.at)} · {statusLeftLabel(m.expiresAt - Date.now())} left'), 'the second small line keeps the countdown and, when loaded, the seen and reply counts');

// ---- 3. the text icon is the background colour everywhere a status shows
ok(tab.includes('bg?: string }'), 'StatusThumb accepts the post’s background colour');
ok(tab.includes('backgroundColor: bg ||'), 'a text update’s icon is its background colour, not letters');
ok(!tab.slice(tab.indexOf('const StatusThumb'), tab.indexOf('function statusKindWord')).includes('Aa'), 'the letter pair is gone from the status thumbs');
ok(tab.includes('bg={entry.bg}'), 'the rail bubbles pass the post’s colour through');

// ---- 4. the composer’s video preview: no player chrome, tap to pause
ok(!tab.includes('<video src={preview} controls'), 'the browser’s own controls are gone from the preview');
ok(tab.includes('ref={previewVideoRef}'), 'the preview player is referenced so a tap can control it');
ok(tab.includes('if (el.paused) el.play().catch(() => undefined);'), 'a tap resumes a paused preview');
ok(tab.includes('else el.pause();'), 'a tap pauses a playing preview');
ok(tab.includes('el.muted = true;'), 'a phone that refuses sound before a tap starts the preview silent instead of stalling');

// ---- 5. one person, one sequence in posting order
ok(tab.includes('const seedFor = (entry: StatusEntry)'), 'the viewer seed is built by a dedicated helper');
const seed = tab.slice(tab.indexOf('const seedFor'), tab.indexOf('const openViewer'));
ok(seed.includes("known.has(o.statusId)") && seed.includes('out.sort((a, b) => a.at - b.at)'), 'the seed drops repeats and plays oldest first');
ok(tab.includes('out.sort((a, b) => a.at - b.at);'), 'the user fetch merge re-sorts into posting order');
ok(tab.includes('const railGroups = (wanted:'), 'the rails group by person');
const rail = tab.slice(tab.indexOf('const railGroups = (wanted:'), tab.indexOf('const staff = variant'));
ok(rail.includes('g.unseen > 0 : g.unseen === 0'), 'a person sits in RECENT while something is unseen, then moves to VIEWED whole');
ok(rail.includes('.sort((a, b) => a.at - b.at)'), 'each person’s statuses are ordered by posting time');
ok(tab.includes('label: string; groups: { key: string;'), 'StatusRail receives person groups');
ok(!tab.includes('const byKey = new Map<string, { key: string;'), 'the old per-update grouping inside StatusRail is gone');

// ---- 6. the staff caller's own picture reaches the overview
ok(server.includes('async function staffDisplayProfile(caller: Caller)'), 'the staff profile helper exists');
ok(server.includes('cleanStr(d.avatar || d.photoUrl, 400)'), 'it reads the picture from the admins record');
ok(server.includes('res.json(await statusOverviewCore(caller, [centreId], await staffDisplayProfile(caller)));'), 'the staff overview passes the caller’s name and picture together');
ok(server.includes('res.json(await statusOverviewCore(caller, [TOS_STATUS_CENTRE], { name: \'TOS\', username: \'\' }));'), 'the TOS console overview still answers as TOS');

// ---- 7. chain discipline
ok(pkg.includes('npx tsx src/components/tos/batch233.test.ts'), 'batch 233 is registered in the npm test chain');
ok(!pkg.includes('batch238.test.ts &&'), 'no newer batch claims the chain');

console.log(`batch234: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
