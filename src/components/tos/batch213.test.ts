// Batch 213: assessment timing, branded insight header, white Next Up chip,
// full subject names, admin live performance, the performance-leak fix, and
// uppercase subjects. Seven asks, one batch.
import { readFileSync } from 'fs';
const pkg = readFileSync('package.json', 'utf8');
import { normalizeExamSubjects } from '../../lib/examSubjects';

let pass = 0, fail = 0;
const ok = (label: string, cond: any) => {
  if (cond) { pass += 1; console.log(` ok ${label}`); }
  else { fail += 1; console.log(` FAIL ${label}`); }
};

const tut = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
const adm = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
const pm = readFileSync('src/components/academics/PerformanceManager.tsx', 'utf8');
const home = readFileSync('src/components/student-portal/tabs/HomeTab.tsx', 'utf8');
const reg = readFileSync('src/components/tos/TosExamRegistry.tsx', 'utf8');
const routes = readFileSync('src/server/tosRoutes2.ts', 'utf8');

// 1. start AND end always show on the assessment card, live included
ok('the tutor pill shows the live window start to end', tut.includes('if (isLiveNow) return <span>Live: <span className="text-orange-300">{fmtTime(examStart)}</span>{endPart}</span>;'));
ok('the tutor pill always names the end time', tut.includes('Ends {fmtTime(realEnd)}'));
ok('the old Live Since label is gone', !tut.includes('Live Since'));
ok('the tutor pill falls back to start plus duration', tut.includes('examStart.getTime() + (exam.durationMinutes || 0) * 60000'));
ok('the admin pill shows the live window start to end', adm.includes('if (isLive) return <span>Live: <span className="text-orange-300">{fmtTime(examStart)}</span>{endPart}</span>;'));
ok('the admin pill always names the end time', adm.includes('Ends {fmtTime(realEnd)}'));
ok('the old admin Live Since label is gone', !adm.includes('Live Since'));

// 2. the assessment insights header is branded, not blue
ok('the insights modal header is the brand colour', tut.includes('<div className="bg-[var(--brand,#0f172a)] p-6 text-white relative">'));
ok('no blue insights header remains', !tut.includes('bg-blue-600 p-6'));

// 3. the Next Up chip is white with a clock icon, like the class-details popup
ok('the Next Up chip is white with a border', home.includes('bg-white text-slate-700 border border-slate-300 shadow-sm'));
ok('the Next Up chip carries the clock icon', home.includes('<Clock className="w-3 h-3 text-slate-500" />'));
ok('the Next Up chip is no longer blue', !home.includes('bg-blue-600 text-white border-2 border-blue-500'));

// 4. long subject names show in full on the performance card
ok('the performance card subject no longer truncates', tut.includes('text-[10px] text-slate-400 font-bold uppercase tracking-tight break-words'));
ok('the old subject truncate is gone', !tut.includes('text-[10px] text-slate-400 font-bold uppercase tracking-tight truncate'));

// 5. live results show in the admin performance tab
ok('the admin performance tab admits exams with attempts', pm.includes('const hasAttempts = (exam.attemptsCount || 0) > 0;'));
ok('the admin performance tab no longer blocks unfinished exams outright', pm.includes('if (!isFinished && !hasAttempts) return false;'));

// 6. performance details never leak into the assessment card
ok('the leaderboard renders only under the Performance toggle', tut.includes("{activeTab === 'Performance' && expandedExamId === exam.id && ("));
ok('switching tabs collapses any expanded leaderboard', tut.includes('setExpandedExamId(null);'));

// 7. subjects store uppercase everywhere
const norm = normalizeExamSubjects([{ name: 'Use of English', department: 'General' }, { name: 'biology', department: 'Science' }, { name: 'BIOLOGY', department: 'Science' }]);
ok('normalizeExamSubjects uppercases names', norm[0].name === 'USE OF ENGLISH' && norm[1].name === 'BIOLOGY' && norm.length === 2);
ok('the migration route is registered', routes.includes("app.post('/api/tos/subjects/normalize-casing'"));
ok('the migration scans before it writes', routes.includes("'dry_run'") && routes.includes("'execute'"));
ok('the migration covers registered and programme-picked subjects', routes.includes('data.subjects') && routes.includes('data.programmes'));
ok('the console button drives the migration', reg.includes('/api/tos/subjects/normalize-casing') && reg.includes("runCasing('dry_run')") && reg.includes("runCasing('execute')"));

// chain guard
ok('the npm test chain ends at batch 234', pkg.includes('batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));

console.log(` batch213: ${pass} passed, ${fail} failed`);
if (fail > 0) throw new Error(`FAIL: batch213 has ${fail} failing checks`);
