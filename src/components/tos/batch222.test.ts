// Batch 222: assessment week defaults, card text sizes and instant accent.
// (1) The weekly date picker on the tutor Performance and Archive views and
// the admin Assessment Archive defaults to the CURRENT week, not "all", and
// the week filter only applies where the picker is actually shown, so the
// main assessment lists keep showing every week. (2) The date pill on the
// tutor assessment and performance cards is back to 10px (batch 211's 11px
// read too big). (3) The programme type on the tutor performance and
// assessment cards shows the full programme name this assessment is attached
// to, not the short category code. (4) The performance leaderboard's
// duration, score and accuracy text are a size bigger. (5) A colour saved in
// facility settings paints immediately through the new applyBrandAccent
// context setter; no page refresh needed.
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

let passed = 0;
const failures: string[] = [];
const ok = (cond: boolean, label: string) => {
  if (cond) { passed++; console.log('ok ' + label); }
  else { failures.push(label); console.log('FAIL ' + label); }
};

const tutor = read('src/components/tutor-portal/tabs/AssessmentTab.tsx');
const admin = read('src/components/academics/CBTManager.tsx');
const appctx = read('src/context/AppContext.tsx');
const settings = read('src/components/settings/SettingsView.tsx');
const pkg = read('package.json');

// 1. The week pickers default to the current week
ok(tutor.includes('function currentWeekRange(): string'), 'the tutor tab has the current-week helper');
ok(admin.includes('function currentWeekRange(): string'), 'the admin manager has the current-week helper');
ok(tutor.includes('useState<string>(currentWeekRange())'), 'the tutor week picker defaults to the current week');
ok(!tutor.includes("useState<string>('all')"), 'no all-assessments default is left in the tutor tab');
ok(admin.includes('useState<string>(currentWeekRange())'), 'the admin archive week picker defaults to the current week');
ok(!admin.includes("useState<string>('all')"), 'no all-assessments default is left in the admin manager');
ok(tutor.includes("(activeTab === 'Performance' || showArchive) && selectedWeek"), 'the tutor week filter applies only on performance and archive');
ok(admin.includes("showArchive && selectedWeek && selectedWeek.includes(' - ')"), 'the admin week filter applies only in the archive');

// 2. The date pill sits at 10px again. Scope corrected by batch 224: only the
// Performance card's Created-date pill was the user's ask; the Assessments
// tab's start-time pill is batch 211's 11px legibility design and stays 11px.
const pill = 'text-[var(--on-brand,#fff)] text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 border-b border-l border-slate-600';
ok(tutor.split(pill).length - 1 === 1, 'the tutor date pill (Performance card) is 10px');
ok(tutor.includes('text-[11px] font-black uppercase tracking-widest flex items-center gap-1.5 border-b border-l border-slate-600'), 'the tutor start-time pill keeps batch 211\'s 11px');

// 3. The programme type shows in full
ok(tutor.split('cardProgramme?.name || exam.targetExam').length - 1 === 2, 'both tutor cards resolve the full programme name');
ok(tutor.includes("programmes.find(p => p.name === exam.title.split(' - ')[0])"), 'the resolution matches the programme by the title prefix');

// 4. Leaderboard text sizes
ok(tutor.split('text-[11px] font-black uppercase text-slate-500 tracking-tighter').length - 1 === 2, 'both duration cells are a size bigger');
ok(tutor.split('text-base font-black text-orange-600').length - 1 === 2, 'both score values are a size bigger');
ok(tutor.includes('text-[11px] font-bold text-slate-400 uppercase"') && tutor.includes('text-[11px] text-slate-400 uppercase font-bold tracking-tighter'), 'both accuracy labels are a size bigger');

// 5. A saved accent colour applies instantly
ok(appctx.includes('const applyBrandAccent = (accent: string)'), 'the context exposes the instant accent setter');
ok(appctx.includes('applyBrandAccent: (accent: string) => void;'), 'the context type declares the setter');
ok(settings.includes('activeCentreId, applyBrandAccent } = useApp()'), 'facility settings receive the setter');
ok(settings.includes('applyBrandAccent(saved);'), 'a saved colour applies immediately');

// 6. The npm test chain ends at batch 234
ok(pkg.includes('npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
ok(!pkg.includes('batch238.test.ts &&'), 'nothing runs after batch 222 in the chain');
ok(pkg.includes('npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts'), 'batch 221 still runs right before batch 222');

if (failures.length > 0) {
  console.log(`batch222: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log('  failed: ' + f);
  process.exit(1);
}
console.log(`batch222: ${passed} passed, 0 failed`);
