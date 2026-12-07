// Batch 196: the admin notification page scrolls to the top again (the list
// was pinned at the bottom because its flex child could not shrink), the
// secondary text under each notification title is gone, the app switches its
// base font from Plus Jakarta Sans to Poppins (landing pages keep PJS), and
// the "Next Up" badge in the timetable detail popups (admin, tutor, student)
// drops its blue background for a quiet neutral chip with a clock icon.
import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (name: string, cond: boolean) => (cond ? passed : failed).push(name);
const pkg = readFileSync('package.json', 'utf8');

// Font
const css = readFileSync('src/index.css', 'utf8');
ok('body font is Poppins', css.includes("font-family: 'Poppins', system-ui"));
ok('Plus Jakarta Sans no longer the body font', !css.includes("font-family: 'Plus Jakarta Sans'"));
ok('base font size untouched', css.includes('font-size: 16.5px'));
const html = readFileSync('index.html', 'utf8');
ok('index.html loads Poppins 400-900', html.includes('Poppins:wght@400;500;600;700;800;900'));
ok('PJS stays loaded for the landing pages', html.includes('Plus+Jakarta+Sans:wght@400;500;600;700;800'));

// NotificationsCenter
const nc = readFileSync('src/components/layout/NotificationsCenter.tsx', 'utf8');
ok('notification list can shrink (min-h-0)', nc.includes('flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100'));
ok('desktop modal capped at the viewport', nc.includes('sm:max-h-[calc(100vh-4rem)]'));
ok('title detail text stays on every row', nc.includes('{n.detail}'));
ok('header subtitle line is gone', !nc.includes('Everything the bell has seen'));
ok('title text stays', nc.includes('{n.title}'));
ok('mark-all-read still wired', nc.includes("scope: 'all'"));

// Batch 196 revisions: bell shows the last three, read items clear, and the
// facility favicon reaches the desktop tab.
const tn = readFileSync('src/components/layout/TopNav.tsx', 'utf8');
ok('bell dropdown shows the last three of all notifications', tn.includes('rawNotifications.slice(0, 3).map'));
ok('bell still offers View all notifications', tn.includes('notifications-view-all-btn'));
ok('per-item read marks live on this device', tn.includes("localStorage.getItem('tos:admin-bell-read')"));
ok('tapping a notification marks it read', tn.includes('markBellItemRead(n.id)'));
ok('mark-all-read empties the whole badge', tn.includes('bellListRef.current.forEach'));
ok('landing swaps the desktop tab icon too', readFileSync('src/components/landing/PublicLandingPage.tsx', 'utf8').includes("querySelectorAll<HTMLLinkElement>('link[rel=\"icon\"]')"));
ok('admin tab icon follows the facility logo', tn.includes('link[rel="icon"]'));

// Batch 196 revisions: admin and tutor study materials adopt the student design.
const sms = readFileSync('src/components/student-portal/tabs/classes/StudyMaterialsSection.tsx', 'utf8');
const tms = readFileSync('src/components/tutor-portal/tabs/TutorMaterialsSection.tsx', 'utf8');
ok('student design is exported for reuse', sms.includes('export const SUBJECT_COLORS') && sms.includes('export const materialTypes'));
ok('tutor view uses the shared subject dropdown', tms.includes('SubjectDropdown'));
ok('tutor cards use the student card shape', tms.includes('rounded-[20px] p-4.5') && tms.includes('materialTypes(m)'));
ok('tutor search matches the student search', tms.includes('Search by topic, keyword, or tutor name...'));
ok('student empty state carried over', !tms.includes('bg-slate-50 rounded-3xl') && tms.includes('bg-orange-50 border border-orange-100 text-orange-600'));
ok('tutor keeps manage actions on the cards', tms.includes('openDetails(m)') && tms.includes('Material details'));

// Next Up badges: no blue, quiet neutral chip with a clock icon
const admin = readFileSync('src/components/academics/TimetableManager.tsx', 'utf8');
ok('admin badge has no blue Next Up', !admin.includes("isNextUp(viewingSession.time, viewingSession.date) ? 'bg-blue-600"));
ok('admin badge is neutral', admin.includes("isNextUp(viewingSession.time, viewingSession.date) ? 'bg-slate-50 border-slate-200 text-slate-700'"));
ok('admin badge shows a clock icon', admin.includes('<Clock className="w-4 h-4 text-slate-500 shrink-0" />'));

const tutor = readFileSync('src/components/tutor-portal/tabs/ScheduleTab.tsx', 'utf8');
ok('tutor badge has no blue Next Up', !tutor.includes("isNextUp(viewingSession.time, viewingSession.date) ? 'bg-blue-600"));
ok('tutor badge is neutral', tutor.includes("isNextUp(viewingSession.time, viewingSession.date) ? 'bg-slate-50 border-slate-200 text-slate-700'"));
ok('tutor badge shows a clock icon', tutor.includes('<Clock className="w-4 h-4 text-slate-500 shrink-0" />'));

const student = readFileSync('src/components/student-portal/tabs/TimetableTab.tsx', 'utf8');
ok('student badge has no blue Next Up', !student.includes("'bg-blue-600 border-blue-500 text-white'"));
ok('student badge is neutral', student.includes("'bg-slate-50 border-slate-200 text-slate-700'"));
ok('student badge shows a clock icon', student.includes('<Clock className="w-4 h-4 text-slate-500 shrink-0" />'));
ok('student imports the clock icon', student.includes('  Clock,\n'));

// Chain
ok('the chain runs batch 196 after 195 and before 197', pkg.includes('batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx'));
ok('nothing in the chain extends beyond batch 200', pkg.includes('batch199.test.ts && npx tsx src/components/tos/batch200.test.ts') && !pkg.includes('batch200.test.ts &&'));


console.log(`batch196: ${passed.length} passed, ${failed.length} failed`);
if (failed.length) { console.log('FAILED:\n' + failed.join('\n')); process.exit(1); }
