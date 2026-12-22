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

// --- Academic details: programmes first, subjects LISTED OUT under each
//     tick (batch 175 realignment: the dropdown became an always-visible
//     list of chips) ---
const moreTab = read('../student-portal/tabs/MoreTab.tsx');
ok(moreTab.includes('Tick each programme you sit, then tap its subjects: tap once to pick, tap again to remove.'), 'programmes card asks for tap-to-toggle picks under each tick');
ok(moreTab.indexOf('Tick each programme you sit, then tap its subjects: tap once to pick, tap again to remove.') < moreTab.indexOf('>Registered Subjects<'), 'programmes card renders above the registered summary card');
ok(moreTab.includes('Pick your subjects'), 'each ticked programme lists its subjects out beneath it');
ok(!moreTab.includes('acadOpenProgramme'), 'the dropdown state is gone, subjects are listed out');
ok(moreTab.includes('onClick={() => { if (!isComp) toggleAcadSubject(p.name, sub, cap); }}'), 'the listed chips wire the capped toggle');
ok(moreTab.includes('${pick ? keptAcadSubjects(p.name, pick.subjects).length : 0} / ${cap} selected'), 'the list shows the live count against the cap');
ok(moreTab.includes("onChange={() => { toggleAcadProgramme(p.name); }}"), 'unticking a programme removes its subject list');
ok(!moreTab.includes('onClick={() => toggleAcadSubject(pk.programmeName, sub, cap)}'), 'the registered summary card is read-only, no chip toggles');
ok(!moreTab.includes('Tick each programme you sit, then pick its subjects on the Registered Subjects card above.'), 'the old pick-on-the-card-above flow is gone');
ok(!moreTab.includes('Each ticked programme above lists its subjects out; tap the ones you sit.'), 'the registered summary card is gone from the exam-programmes flow');
ok(moreTab.includes('bg-orange-600 border-orange-600 text-white'), 'picked subjects show the app check chip');
ok(moreTab.includes('No subjects listed for this programme yet.'), 'a programme with no subjects says so instead of a dead list');

// --- Practice: previous / next / floating dropdown / back / submit ---
const sp = read('../student-portal/tabs/StudentPractice.tsx');
ok(sp.includes('<ChevronLeft className="w-4 h-4" /> Previous'), 'Previous sits at the left edge');
ok(sp.includes("{isLast ? 'Finish' : 'Next'} <ChevronRight className=\"w-4 h-4\" />"), 'Next sits at the right edge');
ok(sp.includes('Q {qIndex + 1} of {session.length}'), 'the middle button shows the current question');
ok(sp.includes("' · not answered'"), 'the dropdown marks unanswered questions');
ok(sp.includes("setPicked(null); setQJump(false); setQIndex(i);"), 'the dropdown jumps between questions');
ok(sp.includes('aria-label="Back to practice home"'), 'the session has a back button');
ok(sp.includes('Submit practice?'), 'submit-early asks before finishing');
ok(sp.includes('clearResume();') && sp.includes("setScreen('done');") && sp.includes('sendSessionSummary(essayResult);'), 'submit saves the session to Analytics like a normal finish');
ok(sp.includes("'tos:defer-pwa-reload', '1'"), 'the PWA reload holds while the session runs');
ok(sp.includes("sessionActiveRef.current?.(true)"), 'the session tells the wrapper it is live');
ok(!sp.includes('Question strip (Test mode)'), 'the old endMode strip is replaced by the dropdown');

// --- Wrapper: the toggle stands down during a session, nav hides ---
const wrap = read('../student-portal/tabs/CbtTabWrapper.tsx');
ok(wrap.includes('const [practiceSessionActive, setPracticeSessionActive] = useState(false);'), 'the wrapper tracks a live session');
ok(wrap.includes('{!practiceSessionActive && !practiceReviewOpen ? ('), 'the Practice | Analytics toggle is hidden while a session or the review runs');
ok(wrap.includes('onSessionActiveChange={setPracticeSessionActive}'), 'the wrapper hears the session state');
ok(wrap.includes("sessionStorage.setItem('tos:defer-pwa-reload', hide ? '1' : '0'); } catch {}\n              onHideBottomNav?.(hide);"), 'the wrapper passes the nav-hide with the PWA hold');

console.log(`batch125: ${passed} checks passed`);
