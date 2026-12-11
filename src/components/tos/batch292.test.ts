// Batch 292: the portal picker sheets (rides on the parallel session's batch 291; and the Worth-another-look actions, from
// the owner's Friday list. The CBT sheet loses both chips (Self-Paced on the
// practice row, Timed Exam on the mock row) and the mock subtitle loses "under
// real conditions"; the Classes sheet loses the Tests & Scores chip, its
// subtitle becomes "Test and performance" and the timetable row reads
// "Classes, videos and materials". The sheet rows no longer ellipsize: title
// and subtitle render in full. In practice analytics the Worth-another-look
// action buttons stop wearing the facility brand: both the always-visible
// Practise this pill and the dropdown Review button go white with the slate
// border the sibling buttons already use (the Retry button and the week bar
// graph keep the brand; they are not in this section).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const pass: string[] = [];
const fails: string[] = [];
function ok(label: string, cond: boolean): void {
  (cond ? pass : fails).push(label);
}

const portal = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
const sheet = readFileSync('src/components/student-portal/tabs/ActionSheetModal.tsx', 'utf8');
const analytics = readFileSync('src/components/student-portal/tabs/PracticeAnalytics.tsx', 'utf8');

// The badges are gone from both sheets.
ok('the Self-Paced chip is gone from CBT Practice', !portal.includes("badge: 'Self-Paced'"));
ok('the Timed Exam chip is gone from CBT Mock', !portal.includes("badge: 'Timed Exam'"));
ok('the Tests & Scores chip is gone from Assessment', !portal.includes("badge: 'Tests & Scores'"));
ok('no sheet item carries a badge any more', !portal.includes("badge: '"));

// Subtitles: exact wording, old strings gone.
ok('the timetable row reads Classes, videos and materials', portal.includes("subtitle: 'Classes, videos and materials',"));
ok('the old timetable subtitle is gone', !portal.includes('Your classes, videos and study materials'));
ok('the assessment row reads Test and performance', portal.includes("subtitle: 'Test and performance',"));
ok('the old assessment subtitle is gone', !portal.includes('Tests set by your tutors & performance'));
ok('the mock row reads Timed mock exams', portal.includes("subtitle: 'Timed mock exams',"));
ok('the old mock subtitle is gone', !portal.includes('Timed mock exams under real conditions'));
ok('the practice row keeps its subtitle', portal.includes("subtitle: 'Untimed practice, no pressure',"));
ok('both sheet item arrays still exist', portal.includes('classesSheetItems') && portal.includes('cbtSheetItems'));

// No ellipsis on the sheet rows: title and subtitle render in full.
ok('the sheet row title no longer truncates', sheet.includes('text-sm font-black text-[#0F172A] tracking-tight group-hover:text-orange-700 transition-colors"'));
ok('the sheet row title truncate class is gone', !sheet.includes('group-hover:text-orange-700 transition-colors truncate'));
ok('the sheet row subtitle no longer truncates', sheet.includes('text-xs text-slate-500 font-semibold mt-0.5"'));
ok('the sheet row subtitle truncate class is gone', !sheet.includes('font-semibold truncate mt-0.5"'));
ok('the sheet header keeps its own truncation', sheet.includes('font-semibold truncate mt-0.5 pl-4'));
ok('the badge slot survives in the component', sheet.includes('item.badge &&'));

// Worth-another-look actions go white, brand stays only where it belongs.
ok('the always-visible Practise this pill is white', analytics.includes('shrink-0 h-11 px-3.5 rounded-full bg-white border border-[#E2E8F0] text-[#0F172A] text-xs font-extrabold active:scale-[0.98]'));
ok('the branded Practise this pill is gone', !analytics.includes('bg-orange-600 text-white text-xs font-extrabold shadow-sm'));
ok('the dropdown Review button is white', analytics.includes('flex-1 h-10 rounded-full bg-white border border-[#E2E8F0] text-[#0F172A] text-xs font-extrabold active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-40'));
ok('the dropdown Review button no longer wears the brand', !analytics.includes('bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] text-xs font-extrabold shadow-sm active:scale-[0.98]'));
ok('the dropdown Practise this stays as it was', analytics.includes('flex-1 h-10 rounded-full bg-white border border-[#E2E8F0] text-[#0F172A] text-xs font-extrabold cursor-pointer hover:border-[#CBD5E1]'));
const brandUses = analytics.split('bg-[var(--brand,#0F172A)]').length - 1;
ok('brand colour remains only on the Retry button and the week bar graph (2 uses)', brandUses === 2);
ok('the Worth another look heading is untouched', analytics.includes('Worth another look'));
ok('the Doing well rows keep their check icons', analytics.includes('Doing well'));

// Chain placement: batch 292 is the newest test in the chain.
const GUARDS = ['batch276', 'batch277', 'batch281', 'batch282', 'batch283', 'batch284', 'batch285', 'batch288', 'batch289', 'batch290', 'batch291'];
for (const g of GUARDS) {
  const f = `src/components/tos/${g}.test.ts`;
  const src = readFileSync(f, 'utf8');
  const gn = g.replace('batch', '');
  // Batch 293 rides on top, so the guard-alignment checks follow the horizon.
ok(`batch${gn} guard moved to 302`, src.includes('beyond 302 exists yet') && src.includes('303 + i'));
}
ok('no batch number beyond 302 exists yet', !Array.from({ length: 24 }, (_, i) => 303 + i).some((n) => {
  const f = join('src/components/tos', `batch${n}.test.ts`);
  return existsSync(f) && readFileSync(f, 'utf8').includes(`batch${n}`);
}));
// Batch 293 rides on top, so the chain-end marker moves with it.
ok('batch302 is the newest chain file', existsSync('src/components/tos/batch302.test.ts') && !existsSync('src/components/tos/batch303.test.ts'));

if (fails.length) { console.error(`batch292: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch292: ${pass} passed`);
