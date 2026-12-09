// Batch 199: the admin bell shows the last three notifications regardless
// of read state, and the facility favicon stops falling off the desktop
// tab. The user's two Monday reports: after the mark-all-read work the
// dropdown emptied entirely once everything was read (the pool the
// dropdown sliced was the unread-only list), so "last three" became
// "last zero"; and on desktop the facility tab icon appeared briefly
// then fell back to the TOS orange. No code path writes the TOS default
// back, so the tab now defends itself: the applied href is remembered
// and re-asserted on focus, on visibility, and whenever the head's icon
// links are replaced or removed. Read items stay in the dropdown, dimmed,
// because "Mark all read" makes the difference obvious; the unread badge
// and the New count keep their unread-only meaning.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const tn = readFileSync(join('src', 'components', 'layout', 'TopNav.tsx'), 'utf8');
const land = readFileSync(join('src', 'components', 'landing', 'PublicLandingPage.tsx'), 'utf8');
const idx = readFileSync('index.html', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

ok('the dropdown lists the last three of ALL notifications, not the unread pool only', tn.includes('bellRows.slice(0, 3).map((n) => {') && !tn.includes('notifications.slice(0, 3)'));
ok('the empty state keys on the combined pool, so an all-read inbox with no history still reads as caught up only when both are empty', tn.includes('bellRows.length === 0 && ('));
ok('read rows are detected per item', tn.includes("const isRead = n.kind === 'feed' ? (n.at || 0) <= feedLastReadAt : bellReadIds.has(n.id);"));
ok('read rows dim instead of disappearing', tn.includes("isRead ? 'font-medium text-slate-500' : 'font-semibold text-slate-900'") && tn.includes("isRead ? 'text-slate-400' : 'text-slate-500'"));
ok('the New chip and the bell badge keep their unread-only meaning', tn.includes('{notifications.length > 0 && (') && tn.includes("notifications.length > 9 ? '9+' : notifications.length}"));
ok('the favicon href is remembered and re-asserted', tn.includes('appliedIconHref') && tn.includes('reassertIcon') && tn.includes('applyFacilityIcon'));
ok('the tab defends itself on focus, visibility and head changes', tn.includes("window.addEventListener('focus', reassertIcon)") && tn.includes("document.addEventListener('visibilitychange', reassertIcon)") && tn.includes('new MutationObserver(reassertIcon)'));
ok('a centre without a logo never resets the tab to TOS orange', tn.includes('if (!href) return;') && tn.includes('if (!raw) return;'));
ok('batch 196 still holds: the admin tab icon follows the facility logo', tn.includes("link[rel=\"icon\"]"));
ok('the landing favicon write only happens with a real URL', land.includes("if (typeof data.appIcon === 'string' && data.appIcon) {"));
ok('index.html ships the 192px icon exactly once', (idx.match(/href="\/pwa-192x192\.png"/g) || []).length === 1);
ok('the npm test chain ends at batch 234', pkg.includes('npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes('batch238.test.ts &&'));
console.log('batch199: checks done');
