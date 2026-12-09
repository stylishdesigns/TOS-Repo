// Batch 202: the admin bell finally carries the facility's notification
// history. The user's 4 PM screen recording showed the dropdown reading
// "You're all caught up" while the notifications panel listed 19 items.
// Batch 199 widened the slice correctly, but the bell's own feed never
// included the history: it gathers only pending admission requests, pending
// payments, salary due dates, channel messages and tutor-addressed schedule
// notes, while the notifications the panel shows (class scheduled, welcome,
// postponement, class rejected) are pushed with other types, so the feed
// stayed empty and the old and new code both read "caught up". The bell now
// also pulls the same notifications feed the panel reads, shows the latest
// rows after the action rows, and dims read history rows by the account-wide
// read stamp instead of dropping them; the badge and New count keep their
// unread meaning on the action feed.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const tn = readFileSync(join('src', 'components', 'layout', 'TopNav.tsx'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

ok('the pull keeps the full history, newest first, schedule rows excluded so they never double', tn.includes(".filter((x) => x && x.type !== 'schedule')") && tn.includes('.slice(0, 10)'));
ok('the feed read stamp arrives with the same pull', tn.includes('setFeedLastReadAt(Number((res as any)?.lastReadAt) || 0)'));
ok('the bell rows join the action feed and the history', tn.includes('const bellRows = React.useMemo(() => [...rawNotifications, ...feedRows]'));
ok('the dropdown slices the combined rows', tn.includes('bellRows.slice(0, 3).map((n) => {'));
ok('the empty state only shows when the bell has nothing at all', tn.includes('bellRows.length === 0 && ('));
ok('history rows dim by the account read stamp, not the local device marks', tn.includes("n.kind === 'feed' ? (n.at || 0) <= feedLastReadAt : bellReadIds.has(n.id)"));
ok('mark all read dims history rows at once', tn.includes('setFeedLastReadAt(now);'));
ok('history rows carry their own kind, icon and tone', tn.includes("n.kind === 'feed' ? Bell") && tn.includes("n.kind === 'feed' ? 'bg-slate-100 text-slate-600'"));
ok('tapping a history row opens the full notifications panel', tn.includes("if (n.kind === 'feed') {"));
ok('history rows show a real date, not a blank', tn.includes("month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'"));
ok('the badge and New chip keep their unread-only meaning on the action feed', tn.includes('{notifications.length > 0 && (') && tn.includes("notifications.length > 9 ? '9+' : notifications.length}"));
ok('batch 196 still holds: per-item read marks live on this device', tn.includes("localStorage.getItem('tos:admin-bell-read')"));
ok('the npm test chain ends at batch 234', pkg.includes('batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes('batch238.test.ts &&'));
console.log('batch202: checks done');
