// Batch 317: the release message must state the programme's real rule.
// An unfixed programme releases each result the moment the student submits
// (Batch 405/912), so no drop time is shown anywhere and no "hidden" wording
// is used. A fixed programme states its own results time (settings say 6 am,
// students hear 6 am - never a hardcoded line, never the window's end). The
// submit button and its confirm wear the app's brand colour, not green.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
let failed = 0;
const ok = (c: boolean, msg: string) => { if (!c) { failed += 1; console.log(`FAIL: ${msg}`); } };

const routes = read('src/server/studentMockRoutes.ts');
const tab = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const admin = read('src/components/academics/AdminCbtMockTab.tsx');

// Server: every student and facility surface carries the mode, and unfixed
// programmes answer with no drop time at all.
ok(routes.includes("const resultsMode = sched?.resultsMode === 'unfixed' ? 'unfixed' : 'fixed';"), 'status route states the release mode');
ok(routes.includes('// Batch 317: unfixed programmes release on submit, so no drop time.'), 'day route gates its drop time');
ok((routes.match(/resultsMode,/g) || []).length >= 4, 'status, day, board and section all carry the mode');
ok(routes.includes("resultsMode: sched.resultsMode === 'unfixed' ? 'unfixed' : 'fixed',"), 'section rows carry the mode');
ok(routes.includes('release: {'), 'the start response carries the release rule');
ok(routes.includes("mode: sched.resultsMode === 'unfixed' ? 'unfixed' : 'fixed',"), 'the start release names the mode');
ok(routes.includes("at: sched.resultsMode === 'unfixed'"), 'the start release gates its time');

// Student screens: truth, no hidden wording, no hardcoded times.
ok(tab.includes('Your result appears as soon as you submit.'), 'the confirm tells the truth for unfixed');
ok(tab.includes('Results are released at ${fmtClock(release.at)}.'), 'the confirm states the fixed time');
ok(tab.includes('Results are released at the time your facility set.'), 'the confirm falls back safely');
ok(!tab.includes('stays hidden until results are released'), 'the hidden wording is gone from the confirm');
ok(!tab.includes('6:00 am tomorrow'), 'the hardcoded morning is gone');
ok(!tab.includes('6:00 am the next morning'), 'the hardcoded rules line is gone');
ok(tab.includes('releaseRule,'), 'the rules sheet reads the programme rule');
ok(tab.includes('Your result appears as soon as you submit: scores, answers and the leaderboard show then too.'), 'the rules sheet tells the truth for unfixed');
ok(tab.includes('Your result appears the moment your paper is marked'), 'the submitted screen tells the truth for unfixed');
ok(tab.includes('Results are released at {fmtClock(String(status.releaseAt))}'), 'the submitted screen states the fixed time');
ok(tab.includes('Results appear as soon as each student submits.'), 'the day strip tells the truth for unfixed');
ok(tab.includes("release={status ? { mode: String(status.resultsMode || 'fixed'), at: status.releaseAt || null } : undefined}"), 'the exam screen receives the release rule');

// Brand colour: the submit controls are not green anymore.
ok((tab.match(/bg-emerald-600/g) || []).length === 2, 'only the marking and unseen tiles keep green');
ok((tab.match(/bg-orange-600 text-white font-black text-sm/g) || []).length >= 2, 'submit and its confirm wear the brand colour');

// Facility side mirrors the truth.
ok(admin.includes('resultsMode: string;'), 'the facility day type carries the mode');
ok(admin.includes('releaseAt: string | null;'), 'the facility day type allows no drop time');
ok(admin.includes('Results appear as soon as students submit'), 'the facility day card tells the truth');
ok(admin.includes('They appear as soon as students submit.'), 'the facility board tells the truth');

// Chain: this file is the newest.
ok(existsSync('src/components/tos/batch316.test.ts'), 'batch316 stays on the chain');
ok(existsSync('src/components/tos/batch317.test.ts'), 'batch317 is on the chain');
ok(!existsSync('src/components/tos/batch318.test.ts'), 'no batch number beyond 317 exists');

console.log(failed === 0 ? 'batch317: all checks passed' : `batch317: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
