// Batch 1021: the tutor notification feed goes strict and the admin bell
// badge counts the feed. Tutors hear only what is addressed to them (schedule
// notes, their welcome note) and the assessments they are tagged to; facility
// broadcasts - class and material items, announcements, leaderboard news -
// never reach the tutor feed, so an untagged class or assessment is not even
// visible to them. The tutor bell swaps the student's Materials and Mocks
// chips for one Assessment chip (assessment notes are mock-type), and its
// Classes chip covers the schedule-type notes the assigned tutor receives.
// Re-tagging an assessment on edit now wakes the tutor it newly belongs to.
// The admin bell's badge joins its action items with the unread rows of the
// notification feed, and opening the bell stamps the feed read on the
// account.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

// --- 1. the server gate ---
const routes = read('src/server/notificationRoutes.ts');

const mockIdx = routes.indexOf("cleanStr(v.type, 20) === 'mock'");
const gateIdx = routes.indexOf("resolved.role === 'tutor' && !v.audienceUid");
ok(mockIdx >= 0 && gateIdx > mockIdx, 'the strict gate sits after the assessment gate');
ok(routes.includes("if (cleanStr(v.type, 20) === 'payment' && resolved.role === 'tutor') continue;"), 'payment still stays out of the tutor feed');
ok(routes.includes("if (v.audienceUid && v.audienceUid !== caller.uid) continue;"), 'addressed items still reach only their recipient');
ok(!/resolved\.role === 'tutor' && !v\.audienceUid.*\n.*audienceUid ===/.test(routes), 'the gate skips only unaddressed items');

// --- 2. the tutor bell chips ---
const bell = read('src/components/student-portal/NotificationsBell.tsx');
ok(bell.includes('const TUTOR_FILTERS: { key: string; label: string }[]'), 'the tutor chip set exists');
ok(bell.includes("{ key: 'material', label: 'Materials' },\n  { key: 'mock', label: 'Mocks' },"), 'student chips keep Materials and Mocks');
const tutorBlock = bell.slice(bell.indexOf('const TUTOR_FILTERS'), bell.indexOf('const FILTER_TYPES'));
ok(tutorBlock.includes("{ key: 'assessment', label: 'Assessment' }"), 'the Assessment chip replaces Materials for tutors');
ok(!tutorBlock.includes("'material'") && !tutorBlock.includes("{ key: 'mock'"), 'tutor chips carry no Materials or Mocks');
ok(bell.includes("const filters = feed === 'tutor' ? TUTOR_FILTERS : FILTERS;"), 'the chips follow the feed');
ok(bell.includes('{filters.map((f) => ('), 'the chip row renders the feed set');
ok(bell.includes('assessment: [\'mock\']'), 'the Assessment chip matches mock-type notes');
ok(bell.includes("class: ['class', 'schedule']"), 'the Classes chip covers the tutor schedule notes');
ok(bell.includes("schedule: { icon: <CalendarDays"), 'schedule notes get their own icon');

// --- 3. reminders stay on the tutor feed ---
ok(bell.includes("if (filter === 'all' || filter === 'reminder') return rows;"), 'the Reminders chip still shows planner rows');
ok(bell.includes('plannerReminders'), 'the bell still reads the planner reminders');

// --- 4. re-tagging an assessment notifies the tutor ---
const cbt = read('src/components/academics/CBTManager.tsx');
ok(cbt.includes("title: 'Assessment tagged to you'"), 'the re-tag note exists');
ok(cbt.indexOf("title: 'Assessment tagged to you'") > cbt.indexOf('if (!editingExamId)'), 'the re-tag note rides the edit branch');
ok(cbt.includes('tutorUid: tagged.uid || tagged.id'), 'the re-tag note carries the tutor uid');
ok(cbt.includes('newTutorId !== prevTutorId'), 'an unchanged or removed tag stays silent');

// --- 5. the admin bell badge counts the feed ---
const nav = read('src/components/layout/TopNav.tsx');
ok(nav.includes('const bellCount = notifications.length + feedUnread;'), 'the badge joins action items with the feed');
ok(nav.includes('feedItems.filter((f) => Number(f.at || 0) > feedLastReadAt).length'), 'only unread feed rows count');
ok(nav.includes('{bellCount > 9 ? \'9+\' : bellCount}'), 'the badge renders the joined count');
ok(nav.includes('{bellCount} New'), 'the dropdown New chip reads the joined count');
const openIdx = nav.indexOf('id="notifications-bell-btn"');
ok(openIdx >= 0 && nav.slice(openIdx, openIdx + 900).includes("api('/api/tutor/notifications/read'"), 'opening the bell stamps the feed read');
ok(nav.slice(openIdx, openIdx + 900).includes('setFeedLastReadAt'), 'the local read stamp moves on open too');

// --- 6. the class gate the strictness relies on stays intact ---
ok(routes.includes("const TUTOR_DIRECTED = ['assigned', 'updated'"), 'tutor-directed schedule kinds unchanged');
ok(routes.includes("await pushNotification({ centreId, type: 'schedule', title, body, audienceUid: uid });"), 'class notes stay addressed to the assigned tutor alone');

console.log(`batch1021: ${pass} checks passed${fails.length ? `, ${fails.length} FAILED:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
