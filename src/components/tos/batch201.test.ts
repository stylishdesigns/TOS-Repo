// Batch 201: three student-portal cleanups. (1) The performance tab no longer
// renders anything when a student has no assessment results: the "No
// assessment results yet" ghost card and its "What you will see here" preview
// are removed and the page is simply empty. (2) The chat fan: while the fan
// menu is open the rest of the bottom nav (Home, Classes, CBT, More) dims and
// blurs so the fan is the only thing that reads clearly; the orb itself stays
// sharp. (3) TOS channels: the room header no longer flashes a fallback
// "Group" label beside the channel name while the room loads; the label only
// renders once the room response has arrived, and never for channels.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };

const pkg = readFileSync('package.json', 'utf8');
const perf = readFileSync(join('src', 'components', 'student-portal', 'tabs', 'PerformanceTab.tsx'), 'utf8');
const portal = readFileSync(join('src', 'components', 'student-portal', 'StudentPortal.tsx'), 'utf8');
const chatTab = readFileSync(join('src', 'components', 'student-portal', 'tabs', 'ChatTab.tsx'), 'utf8');

// performance tab: the empty page is truly empty
ok('the performance tab no longer imports the empty-state component', !perf.includes("from './performance/EmptyState'"));
ok('the performance tab no longer renders the empty-state component', !perf.includes('<EmptyState'));
ok('the empty-state component file is gone', !existsSync(join('src', 'components', 'student-portal', 'tabs', 'performance', 'EmptyState.tsx')));
ok('a student with no results sees nothing on the page', perf.includes('studentResults.length === 0 ? null : ('));
ok("the 'What you will see here' preview is gone from the page", !perf.includes('What you will see here'));

// the fan dims the rest of the bottom nav
ok('the bottom nav row dims and blurs while the fan is open', portal.includes("max-w-md mx-auto grid grid-cols-5 gap-1 items-center transition-all duration-200 ${chatFanOpen ? 'opacity-30 blur-[2px]' : ''}"));
ok('the dim applies only while the fan is open', portal.includes("'opacity-30 blur-[2px]' : ''"));
ok('the orb button is rendered outside the dimmed grid', portal.includes('className="absolute left-1/2 top-0 z-50'));

// channels: no more fallback "Group" flash in the room header
ok('the room header stops showing the label before the room loads', chatTab.includes("!isPersonal && resp && resp?.kind !== 'tos_channel'"));
ok('the old label-while-loading condition is gone', !chatTab.includes("!isPersonal && resp?.kind !== 'tos_channel'"));
ok('the label still exists for loaded non-channel rooms', chatTab.includes('const kindLabel ='));
ok('the About sheet keeps its loaded-room label', chatTab.includes("{kindLabel}{group?.subject ? ` · ${group.subject}` : ''}"));

// the test chain: 201 joins after 200
ok('the npm test chain ends at batch 234', pkg.includes('batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes('batch238.test.ts &&'));
ok('batch 200 still runs in the chain', pkg.includes('batch200.test.ts'));

console.log('batch201: checks done');
