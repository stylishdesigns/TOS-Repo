// Batch 1056: the mock's word reads the calendar, and a released result
// gets a life of its own. The user's three corrections:
//   1. A mock whose day has passed reads "Past X mock" (e.g. Past JAMB
//      mock); only the day it runs reads "Live"; a day still to come reads
//      "Upcoming X mock". No more "Live" on every page.
//   2. On the calendar's programme rows, a past mock whose result is
//      released carries an animated pill: a breathing emerald glow and a
//      sweeping light, so "result is out" reads at a glance, not as a test.
//   3. On the mock result page the facility name in the portal header
//      steps aside; the retry button and the bell stay.
import { strict as assert } from 'assert';
import { mockTitleOnDay, cleanMockTitle, isAutomatedMockDoc } from '../../lib/mockTitles';
import * as fs from 'fs';

let n = 0;
const ok = (c: boolean, msg?: string) => { n += 1; assert.ok(c, msg); };
const src = (p: string) => fs.readFileSync(p, 'utf8');

// --- 1. The date-aware title ---
const auto = { automated: true, title: 'Automated JAMB mock' };
ok(mockTitleOnDay(auto, '2026-12-20', '2026-12-24') === 'Past JAMB mock');
ok(mockTitleOnDay(auto, '2026-12-24', '2026-12-24') === 'Live JAMB mock');
ok(mockTitleOnDay(auto, '2026-12-26', '2026-12-24') === 'Upcoming JAMB mock');
// Legacy stored wordings still clean right before the prefix lands.
ok(cleanMockTitle('Automated JAMB mock') === 'JAMB mock');
ok(cleanMockTitle('Live JAMB mock') === 'JAMB mock');
// A manual mock keeps its own title exactly as stored.
const manual = { title: 'JAMB Mock Week 3' };
ok(!isAutomatedMockDoc(manual as any));
ok(mockTitleOnDay(manual as any, '2026-12-20', '2026-12-24') === 'JAMB Mock Week 3');
// Missing day context stays on the safe old reading.
ok(mockTitleOnDay(auto) === 'Live JAMB mock');
ok(mockTitleOnDay(null) === '');

// --- 2. The server titles the calendar, not the clock ---
const routes = src('src/server/studentMockRoutes.ts');
ok(routes.includes("mockTitleOnDay(m, date, today)"), 'day card');
ok(routes.includes("mockTitleOnDay(md, date, today)"), 'past rows');
ok(routes.includes("mockTitleOnDay(m, m.date, today)"), 'week strip');
ok(routes.includes("mockTitleOnDay(todayMock, today, today)"), 'today card');
ok(routes.includes("import { liveMockTitle, mockTitleOnDay }"), 'both imported');
ok(routes.includes("mockTitle: liveMockTitle(mock) || 'Mock'"), 'live board keeps Live');

// --- 3. The animated released pill ---
const tab = src('src/components/student-portal/tabs/StudentMockTab.tsx');
ok(tab.includes('const ReleasedPill = ({ mine, dark }'));
ok(tab.includes("animation: 'resGlow 1.9s ease-in-out infinite'"));
ok(tab.includes("animation: 'resShimmer 1.7s ease-in-out infinite'"));
ok(tab.includes('<ReleasedPill mine={r.mine} dark={dark} />'));
ok((tab.match(/<ReleasedPill mine=\{r\.mine\} dark=\{dark\} \/>/g) || []).length === 2, 'both rows');
ok(tab.includes('BadgeCheck,'));
const css = src('src/index.css');
ok(css.includes('@keyframes resShimmer'));
ok(css.includes('@keyframes resGlow'));

// --- 4. The header steps aside on the result page ---
ok(tab.includes('reviewActiveRef.current?.(Boolean(reviewId))'));
ok(tab.includes('onReviewActiveChange?: (active: boolean) => void;'));
const wrap = src('src/components/student-portal/tabs/CbtTabWrapper.tsx');
ok(wrap.includes('onMockReviewActive?: (active: boolean) => void;'));
ok(wrap.includes('onReviewActiveChange={onMockReviewActive}'));
const portal = src('src/components/student-portal/StudentPortal.tsx');
ok(portal.includes('const [mockReviewActive, setMockReviewActive] = useState(false);'));
ok(portal.includes('{!mockReviewActive && ('));
ok(portal.includes('onMockReviewActive={setMockReviewActive}'));

console.log(`batch1056: ${n} passed, 0 failed`);
