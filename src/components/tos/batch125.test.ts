/**
 * Batch 125 checks: the academic-details editor leads with the exam
 * programmes and every ticked programme carries its own subject dropdown
 * (subjects + checkmarking together, registered summary below); the practice
 * session gets Previous at the left edge, Next at the right edge, a floating
 * answered/unanswered question dropdown between them, a back button, no
 * bottom nav and no Practice | Analytics toggle while it runs, and a
 * submit-anytime button that saves the session to Analytics.
 * Run: npx tsx src/components/tos/batch125.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

// --- Academic details: programmes first, dropdowns under each tick ---
const moreTab = read('../student-portal/tabs/MoreTab.tsx');
ok(moreTab.includes('Tick each programme you sit, then pick its subjects right under it.'), 'programmes card asks for picks right under each tick');
ok(moreTab.indexOf('Tick each programme you sit, then pick its subjects right under it.') < moreTab.indexOf('>Registered Subjects<'), 'programmes card renders above the registered summary card');
ok(moreTab.includes("setAcadOpenProgramme((open) => (open === keyName ? '' : keyName))"), 'each programme has its own subject dropdown');
ok(moreTab.includes('onClick={() => toggleAcadSubject(p.name, sub, cap)}'), 'dropdown rows wire the capped toggle');
ok(moreTab.includes("pick.subjects.join(', ')"), 'the dropdown button shows the picked subjects');
ok(moreTab.includes('${pick ? pick.subjects.length : 0} / ${cap} selected'), 'the dropdown shows the live count against the cap');
ok(moreTab.includes("setAcadOpenProgramme(''); toggleAcadProgramme(p.name)"), 'unticking a programme closes its dropdown');
ok(!moreTab.includes('onClick={() => toggleAcadSubject(pk.programmeName, sub, cap)}'), 'the registered summary card is read-only, no chip toggles');
ok(!moreTab.includes('Tick each programme you sit, then pick its subjects on the Registered Subjects card above.'), 'the old pick-on-the-card-above flow is gone');
ok(moreTab.includes('Each ticked programme above carries its own subject picks under it.'), 'the registered card explains the new layout');
ok(moreTab.includes("const [acadOpenProgramme, setAcadOpenProgramme] = useState<string>('');"), 'the open-dropdown state exists');
ok(moreTab.includes('No subjects listed for this programme yet.'), 'a programme with no subjects says so instead of a dead dropdown');

// --- Practice: previous / next / floating dropdown / back / submit ---
const sp = read('../student-portal/tabs/StudentPractice.tsx');
ok(sp.includes('<ChevronLeft className="w-4 h-4" /> Previous'), 'Previous sits at the left edge');
ok(sp.includes("{isLast ? 'Finish' : 'Next'} <ChevronRight className=\"w-4 h-4\" />"), 'Next sits at the right edge');
ok(sp.includes('Q {qIndex + 1} of {session.length}'), 'the middle button shows the current question');
ok(sp.includes("' · not answered'"), 'the dropdown marks unanswered questions');
ok(sp.includes("setPicked(null); setQJump(false); setQIndex(i);"), 'the dropdown jumps between questions');
ok(sp.includes('aria-label="Back to practice home"'), 'the session has a back button');
ok(sp.includes('Submit practice?'), 'submit-early asks before finishing');
ok(sp.includes("clearResume(); sendSessionSummary(); setScreen('done');"), 'submit saves the session to Analytics like a normal finish');
ok(sp.includes("'tos:defer-pwa-reload', '1'"), 'the PWA reload holds while the session runs');
ok(sp.includes("sessionActiveRef.current?.(true)"), 'the session tells the wrapper it is live');
ok(!sp.includes('Question strip (Test mode)'), 'the old endMode strip is replaced by the dropdown');

// --- Wrapper: the toggle stands down during a session, nav hides ---
const wrap = read('../student-portal/tabs/CbtTabWrapper.tsx');
ok(wrap.includes('const [practiceSessionActive, setPracticeSessionActive] = useState(false);'), 'the wrapper tracks a live session');
ok(wrap.includes('{!practiceSessionActive ? ('), 'the Practice | Analytics toggle is hidden while a session runs');
ok(wrap.includes('onSessionActiveChange={setPracticeSessionActive}'), 'the wrapper hears the session state');
ok(wrap.includes("sessionStorage.setItem('tos:defer-pwa-reload', hide ? '1' : '0'); } catch {}\n              onHideBottomNav?.(hide);"), 'the wrapper passes the nav-hide with the PWA hold');

console.log(`batch125: ${passed} checks passed`);
