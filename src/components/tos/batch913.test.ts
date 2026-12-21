// Batch 913: the facility admin's read-only window on the TOS mock, and the
// strip of every mock creation surface from the facility portals. The locked
// design: TOS sets the practice CBT AND the mock CBT; facilities cannot
// create or set mocks, so (1) the admin assessment composer loses its
// General/Mock toggle, (2) the admin performance view loses its mock toggle,
// (3) mock exams drop out of the facility lists and their archive, and
// (4) a new read-only "CBT mock" section sits below Tutors Assessment with
// two toggles - CBT mock (day strip + the frozen paper, narrowed to the
// subjects the facility runs) and Leaderboard (only the facility's own
// students, ranked on the full board). Admins can see questions and
// questions-per-subject but can never attempt, start, submit or edit. Every
// gate is server-side: admins record + active owner/admin membership in the
// requested centre, the centre not suspended, and the centre's exam-
// programme gate on every mock served. Leaderboard filters arrive later.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const smr = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/academics/AdminCbtMockTab.tsx'), 'utf8');
const cbtm = readFileSync(join(root, 'src/components/academics/CBTManager.tsx'), 'utf8');
const perf = readFileSync(join(root, 'src/components/academics/PerformanceManager.tsx'), 'utf8');
const side = readFileSync(join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
const ctx = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
const roles = readFileSync(join(root, 'src/lib/roleAccess.ts'), 'utf8');
const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');

const adminStart = smr.indexOf('Batch 913: the facility admin');
const adminEnd = smr.indexOf("app.post('/api/student/mock/start'");
const adminBlock = smr.slice(adminStart, adminEnd);
const paperBlock = smr.slice(smr.indexOf("app.get('/api/admin/mock/paper'"), smr.indexOf("app.get('/api/admin/mock/leaderboard'"));
const boardBlock = smr.slice(smr.indexOf("app.get('/api/admin/mock/leaderboard'"), adminEnd);

// 1. the three read-only routes exist, GET only
ok(smr.includes("app.get('/api/admin/mock/section'"), 'the section route exists');
ok(smr.includes("app.get('/api/admin/mock/paper'"), 'the paper route exists');
ok(smr.includes("app.get('/api/admin/mock/leaderboard'"), 'the leaderboard route exists');
ok(!smr.includes("app.post('/api/admin/mock"), 'no admin mock route writes anything (read-only)');

// 2. the admin gate is server-side and complete
ok(smr.includes('async function requireMockAdmin('), 'requireMockAdmin helper exists');
ok(smr.includes("httpError(403, 'You are not an admin of this deployment.')"), 'the caller must resolve to an admins record');
ok(smr.includes("await requireMembership(caller, cid, ['owner', 'admin']);"), 'the caller needs an active owner/admin membership in the centre');
ok(smr.includes("if (effStatus === 'suspended') throw httpError(403, 'Your facility is not available.');"), 'a suspended facility stays closed');
ok(smr.includes("if (!cid) throw httpError(400, 'centreId is required.');"), 'centreId is required, never guessed');

// 3. the centre's exam-programme gate rides every mock served
ok(adminBlock.includes('!ctx.mockGate || ctx.mockGate(String(m.examType || \'\'))'), 'the section filters mocks by the centre\u0027s exam programmes');
ok(adminBlock.includes("ctx.mockGate!(String(m.examType || ''))"), 'the paper and leaderboard gate the mock by the centre\u0027s exam programmes');

// 4. section: window, filtering, cycle badge, paper availability
ok(adminBlock.includes('dateAddDays(today, -62)'), 'the section covers the past 62 days like the student strip');
ok(adminBlock.includes('dateAddDays(today, 62)'), 'the section covers the next 62 days');
ok(adminBlock.includes("['cancelled', 'void', 'draft', 'archived'].includes(String(m.status))"), 'cancelled, void, draft and archived mocks never show');
ok(adminBlock.includes('ds.length > 1 ? { dayIndex: ds.indexOf(String(m.date)) + 1, dayCount: ds.length } : null'), 'a multi-day mock shows its Day X of Y badge');
ok(adminBlock.includes('paperAvailable: String(m.date) <= today'), 'the paper only opens for today and past days');
ok(adminBlock.includes('mockReleaseDueMs(String(m.date), sched)'), 'the section carries each day\u0027s release time');
ok(adminBlock.includes('(Array.isArray(m.subjects) ? m.subjects : []).map((s: any) => String(s?.subject || \'\'))'), 'the section carries the mock\u0027s subjects');

// 5. paper: today and past only, frozen paper required, centre subjects decide
ok(paperBlock.includes("if (date > today) throw httpError(403, 'That day has not come yet.');"), 'a future day refuses its paper');
ok(paperBlock.includes("throw httpError(404, 'The paper for that day is not available yet.')"), 'a day without a frozen paper says so');
ok(paperBlock.includes("adminDb.collection('subjects').where('centreId', '==', ctx.centreId)"), 'the paper is narrowed to the subjects the facility runs');
ok(paperBlock.includes('const questions = centreSubjects.size') && paperBlock.includes('? allQuestions.filter'), 'a centre with no subject tags sees the whole paper');
ok(paperBlock.includes('id: q.id, subject: q.subject, topic: q.topic, year: q.year ?? null,'), 'the paper serves the same shape the student paper route does');
ok(!/answerIndex|correctAnswer|answerOptions/.test(paperBlock), 'answers never leave the keys (read-only means view-only)');
ok(paperBlock.includes("mocksForDate(date)"), 'a cancelled or draft mock refuses its paper');

// 6. leaderboard: centre-scoped, full-board ranks, cycle-accumulated
ok(boardBlock.includes("String(r.centreId || '') === ctx.centreId"), 'only the facility\u0027s own attempts are read, decided server-side');
ok(boardBlock.includes("String(r.status || '') === 'submitted'"), 'only submitted attempts count');
ok(boardBlock.includes("adminDb.collection(MOCK_ATTEMPTS).where('groupId', '==', groupId)"), 'a multi-day cycle reads every sibling day\u0027s attempts');
ok(boardBlock.includes('accumulateStudentAttempts(list).correct'), 'cycle scores accumulate day by day, exactly what students see');
ok(boardBlock.includes('rankFromCounts(counts, score)'), 'ranks come from the full histogram, so a centre sees real positions');
ok(boardBlock.includes('released: false,'), 'an unreleased day reports released: false');
ok(boardBlock.includes('totalAttempts: Number(board.totalAttempts || 0)'), 'the board\u0027s full participant count is context for the facility');

// 7. the client section exists and asks nothing of the student flow
ok(existsSync(join(root, 'src/components/academics/AdminCbtMockTab.tsx')), 'AdminCbtMockTab exists');
ok(tab.includes('api(`/api/admin/mock/section?${q.toString()}`)'), 'the tab loads the section');
ok(tab.includes('api(`/api/admin/mock/paper?${'), 'the tab loads the paper');
ok(tab.includes("new URLSearchParams({ centreId: activeCentreId, date })"), 'the paper fetch still carries the centre and the day');
ok(tab.includes('api(`/api/admin/mock/leaderboard?${q.toString()}`)'), 'the tab loads the leaderboard (batch 922 builds it from the window pick)');
ok(!tab.includes("/api/student/mock"), 'the tab never touches the student attempt flow');
ok(tab.includes('CBT mock') && tab.includes('Leaderboard') && tab.includes("setMode('leaderboard')"), 'the two toggles read CBT mock and Leaderboard');
ok(tab.includes('const PaperView') && !tab.includes('Read-only'), 'the paper view carries no read-only copy (batch 322)');
ok(tab.includes("off === 0 ? 'Today' : off > 0 ? 'Coming up' : 'Past'"), 'the day strip marks today');
ok(tab.includes('No results on this board yet'), 'an empty board says so plainly');
ok(!tab.includes('only your students'), 'the board copy stays neutral (batch 322)');

// 8. the strip: facility screens hold no mock creation surface
ok(!cbtm.includes("(['General', 'Mock'] as const)"), 'the admin composer\u0027s General/Mock toggle is gone');
ok(cbtm.includes("const activeFrequency = 'General' as const;"), 'the composer only ever saves assessments');
ok(cbtm.includes("if (mappedFreq === 'Mock') return false;"), 'mock exams never show in the facility list or archive');
ok(cbtm.includes('Archive View: Past Tutors Assessments'), 'the archive banner speaks of assessments only');
ok(!perf.includes("(['General', 'Mock'] as const)"), 'the performance view\u0027s General/Mock toggle is gone');
ok(perf.includes("const activeToggle = 'General' as const;"), 'performance shows assessment results only');
ok(!perf.includes("'CBT Mock Performance'"), 'the mock performance label is gone from the facility view');

// 9. wiring: the section hangs below Tutors Assessment for admins
ok(side.includes("{ id: 'cbt-mock', label: 'CBT mock', icon: Award },"), 'the sidebar carries the CBT mock item');
ok(side.indexOf("{ id: 'cbt'") < side.indexOf("{ id: 'cbt-mock'"), 'the section sits below Tutors Assessment in the sidebar');
ok(ctx.includes("  | 'cbt-mock'"), 'AdminSection accepts cbt-mock');
ok(ctx.includes("  | 'cbt-mock'") && ctx.split("'cbt-mock',").length - 1 === 2, 'the union and both valid-section arrays know cbt-mock');
ok(roles.includes("'cbt', 'cbt-mock', 'resources',"), 'Super Admin and Facility Admin may open the section');
ok(app.includes("import('./components/academics/AdminCbtMockTab')"), 'App lazy-loads the section');
ok(app.includes("adminSection === 'cbt-mock' && <AdminCbtMockTab />"), 'App renders the section');

// guard: nothing beyond this batch exists yet

const total = passed + failures.length;
console.log(`batch913: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('FAILED:');
  failures.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
}
if (total === 0) { console.log('batch913: no checks ran'); process.exit(1); }
