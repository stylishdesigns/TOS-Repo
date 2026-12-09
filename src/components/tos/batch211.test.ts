// Batch 211: eight assessment/UI fixes across admin, tutor and student
// portals. (1) the assessment card start-time pill grows out of 8px on both
// the admin CBT manager and the tutor assessment tab; (2) the student home
// Timetable quick action becomes an assessment card that reads the same
// exam pool the assessments screen reads and routes to it; (3) assessment
// notifications always name the subject; (4) the student top bar stands
// down while an assessment is running; (5) the first review page (right
// after submit) is white, its card keeps its colour; (6) both review pages
// say "Back to assessment"; (7) the three performance period toggles go
// white; (8) the Focus Area button opens CBT practice, not the mock.
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
const ok = (label: string, cond: any) => {
  if (cond) { pass += 1; console.log(` ok ${label}`); }
  else { fail += 1; console.log(` FAIL ${label}`); }
};

const admin = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
const home = readFileSync('src/components/student-portal/tabs/HomeTab.tsx', 'utf8');
const portal = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
const wrapper = readFileSync('src/components/student-portal/tabs/ClassesTabWrapper.tsx', 'utf8');
const cbt = readFileSync('src/components/student-portal/tabs/CbtTab.tsx', 'utf8');
const period = readFileSync('src/components/student-portal/tabs/performance/PeriodControl.tsx', 'utf8');
const perf = readFileSync('src/components/student-portal/tabs/PerformanceTab.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// --- 1. start-time pill legibility (admin + tutor) ---
for (const [name, src] of [['admin', admin], ['tutor', tutor]] as const) {
  ok(`${name} card start-time pill is 11px, not 8px`,
    src.includes('text-[11px] font-black uppercase tracking-widest flex items-center gap-1.5 border-b border-l border-slate-600')
    && !src.includes('text-[8px] font-black uppercase tracking-widest flex items-center gap-1'));
  ok(`${name} start-time pill clock icon grew with it`, src.includes('Clock className="w-3.5 h-3.5 text-orange-'));
}

// --- 3. assessment notifications always carry the subject ---
for (const [name, src] of [['admin', admin], ['tutor', tutor]] as const) {
  ok(`${name} published-assessment notification names the subject first`,
    src.includes("body: `${(examData.subjects || []).length ? examData.subjects.join(', ') + ' - ' : ''}${examData.title}"));
}

// --- 2. home assessment card replaces the timetable quick action ---
ok('the home Timetable / Daily lecture halls quick action is gone',
  !home.includes('Daily lecture halls') && !home.includes('<span>Timetable</span>'));
ok('the home assessment card reads the same exam pool as the assessments screen',
  home.includes('const myExams') && home.includes("mappedFreq === 'General'")
  && home.includes("(student.subjects || []).includes(sub)"));
ok('a live assessment outranks upcoming, then the most recent finished one',
  home.includes("state: 'live' as const") && home.includes("state: 'upcoming' as const")
  && home.includes("state: 'past' as const"));
ok('the card routes to the assessments screen', home.includes("onNavigateTab('assessment')"));
ok('the home nav type accepts assessment', home.includes("'profile' | 'assessment'"));

// --- 4. top bar stands down during an assessment ---
ok('the portal holds a hideTopBar state', portal.includes('const [hideTopBar, setHideTopBar] = useState(false);'));
ok('the sticky header hides while the top bar is stood down',
  portal.includes("activeTab !== 'chat' && !hideTopBar"));
ok('the portal hands onHideTopBar to the classes wrapper', portal.split('onHideTopBar={setHideTopBar}').length >= 3);
ok('the classes wrapper forwards onHideTopBar to CbtTab',
  wrapper.includes('onHideTopBar?: (hide: boolean) => void;') && wrapper.includes('onHideTopBar={onHideTopBar}'));
ok('CbtTab raises and clears the top bar with the bottom nav',
  cbt.includes('onHideTopBar?: (hide: boolean) => void;')
  && cbt.includes('onHideTopBar?.(shouldHide);') && cbt.includes('onHideTopBar?.(false);'));

// --- 5 + 6. the first review page is white; both say Back to assessment ---
const iSub = cbt.indexOf("if (examState === 'submitted'");
const iRev = cbt.indexOf('if (isReviewMode) {');
const first = iSub > -1 && iRev > iSub ? cbt.slice(iSub, iRev) : '';
ok('the first review page background is white, not the facility colour',
  first.includes('fixed inset-0 z-50 bg-white text-slate-900 flex flex-col overflow-y-auto')
  && !first.includes('bg-[var(--brand,#0f172a)]'));
ok('the first review page card keeps its colour',
  first.includes('bg-slate-900/80 rounded-3xl'));
ok('the first review heading reads on the white background',
  first.includes('tracking-widest text-slate-900 px-1 flex items-center gap-2'));
ok('both review pages say Back to assessment', cbt.split('Back to assessment').length === 3);
ok('Back to CBT is gone', !cbt.includes('Back to CBT'));

// --- 7. the three period toggles go white ---
ok('the active period toggle is white, not branded',
  period.includes('bg-white text-[#0F172A] font-extrabold shadow-md ring-1 ring-[#E2E8F0]')
  && !period.includes('bg-[var(--brand,#0F172A)]'));

// --- 8. Focus Area opens CBT practice ---
ok('the Focus Area button routes to practice, not the mock',
  perf.includes("onNavigateTab?.('practice', subject);") && !perf.includes("onNavigateTab?.('cbt', subject);"));
ok('the portal routes the practice tab call to the practice sub-page',
  portal.includes("if (tab === 'practice') {") && portal.includes("sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', 'practice');"));

// --- chain registration ---
ok('the npm test chain ends at batch 234', pkg.includes('batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no newer batch claims the chain', !pkg.includes('batch238.test.ts &&'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
