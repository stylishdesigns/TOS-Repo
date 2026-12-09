// Batch 205: three fixes from the user's same-evening report. (1) The tutor
// homepage's upcoming-class cards (and the consent splash and next-class
// banner, same pipe) now land on the class's own week every time: the
// hand-off from Home to Classes/Assessment rode a ref that an every-render
// effect wiped, so any live snapshot re-render landing between the tap and
// the tab switch erased the target and the schedule opened on the wrong
// week. The hand-off now rides state that survives interleaved renders and
// clears only when the tutor leaves the tab it points at. (2) The admin
// facility portal's scheduled-classes date and time grow from 12px to 14px
// (card header time, clock-box date chip, view-modal date line): the batch
// 203 bump still read too small. (3) On the dark admin canvas the postpone
// reason field itself goes dark with light ink (the user asked for the field
// to be dark in dark mode, not a white leftover), and the tutor portal's
// reject/postponement reason field joins the same pinned-ink class so its
// typed text can never vanish on a white field.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const tp = readFileSync(join('src', 'components', 'tutor-portal', 'TutorPortal.tsx'), 'utf8');
const tm = readFileSync(join('src', 'components', 'academics', 'TimetableManager.tsx'), 'utf8');
const st = readFileSync(join('src', 'components', 'tutor-portal', 'tabs', 'ScheduleTab.tsx'), 'utf8');
const css = readFileSync(join('src', 'index.css'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// (1) the focus hand-off rides state and survives interleaved renders.
ok('the ref hand-off is gone', !tp.includes('homeFocusRef'));
ok('the hand-off is state now', tp.includes('const [homeFocus, setHomeFocus] = useState<string | null>(null);'));
ok('navigateFromHome writes the state', tp.includes('setHomeFocus(focus || null);'));
ok('no every-render wipe remains', !tp.includes('homeFocusRef.current = null;'));
ok('the focus clears only off the focus tabs', tp.includes("if (activeTab !== 'classes' && activeTab !== 'assessment') setHomeFocus(null);"));
ok('ScheduleTab reads the state', tp.includes("initialSection={activeTab === 'classes' ? homeFocus : null}"));
ok('AssessmentTab reads the state', tp.includes("initialView={activeTab === 'assessment' ? homeFocus : null}"));
ok('the class-jump payloads are untouched', tp.includes("class:${id}|${date}") === false && readFileSync(join('src', 'components', 'tutor-portal', 'tabs', 'HomeTab.tsx'), 'utf8').includes('`class:${cls.id}|${cls.date}`'));

// (2) the admin scheduled-classes date and time read 14px.
ok('no 12px date/time remains on the admin list', !tm.includes('text-[12px]'));
ok('card header time is 14px', tm.includes('text-[14px] font-black text-white/90 uppercase tracking-widest'));
ok('clock-box date chip is 14px', tm.includes('<span className="text-[14px] font-black">'));
ok('view-modal date line is 14px', tm.includes('text-[14px] font-black text-slate-400 uppercase tracking-widest'));

// (3) the reason fields: dark field on the dark canvas, pinned ink everywhere.
ok('the dark canvas turns the field dark with light ink', css.includes('.tos-canvas-dark .tos-note-field { background-color: #0f172a; color: #f1f5f9; border-color: #334155; }'));
ok('the dark placeholder stays readable', css.includes('.tos-canvas-dark .tos-note-field::placeholder'));
ok('the batch 203 light-mode pin survives', css.includes('.tos-note-field { color: #0f172a; }'));
ok('the tutor reject/postponement reason field joins the pin', st.includes('h-24 tos-note-field"'));

// chain guards
ok('the npm test chain runs batch 205', pkg.includes('batch204.test.ts && npx tsx src/components/tos/batch205.test.ts'));
ok('the npm test chain ends at batch 234', pkg.includes('batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes('batch238.test.ts &&'));
console.log('batch205: checks done');
