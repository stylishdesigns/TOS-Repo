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

ok('the dropdown lists the last three of ALL notifications, not the unread pool only', tn.includes('rawNotifications.slice(0, 3).map((n) => {') && !tn.includes('notifications.slice(0, 3)'));
ok('the empty state keys on the raw pool, so all-read no longer reads as an empty inbox', tn.includes('rawNotifications.length === 0 && ('));
ok('read rows are detected per item', tn.includes('const isRead = bellReadIds.has(n.id);'));
ok('read rows dim instead of disappearing', tn.includes("isRead ? 'font-medium text-slate-500' : 'font-semibold text-slate-900'") && tn.includes("isRead ? 'text-slate-400' : 'text-slate-500'"));
ok('the New chip and the bell badge keep their unread-only meaning', tn.includes('{notifications.length > 0 && (') && tn.includes("notifications.length > 9 ? '9+' : notifications.length}"));
ok('the favicon href is remembered and re-asserted', tn.includes('appliedIconHref') && tn.includes('reassertIcon') && tn.includes('applyFacilityIcon'));
ok('the tab defends itself on focus, visibility and head changes', tn.includes("window.addEventListener('focus', reassertIcon)") && tn.includes("document.addEventListener('visibilitychange', reassertIcon)") && tn.includes('new MutationObserver(reassertIcon)'));
ok('a centre without a logo never resets the tab to TOS orange', tn.includes('if (!href) return;') && tn.includes('if (!raw) return;'));
ok('batch 196 still holds: the admin tab icon follows the facility logo', tn.includes("link[rel=\"icon\"]"));
ok('the landing favicon write only happens with a real URL', land.includes("if (typeof data.appIcon === 'string' && data.appIcon) {"));
ok('index.html ships the 192px icon exactly once', (idx.match(/href="\/pwa-192x192\.png"/g) || []).length === 1);
ok('batch 198 still holds: the video save button gates on the link kind', readFileSync(join('src', 'components', 'tos', 'TosVideos.tsx'), 'utf8').includes('disabled={busy || !linkKind || !form.examTypes.length || !form.topic.trim()}'));
ok('the npm test chain ends at batch 199', pkg.includes('npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch198.test.ts && npx tsx src/components/tos/batch199.test.ts"'));
ok('no test extends beyond batch 199', !pkg.includes('batch199.test.ts &&'));
console.log('batch199: checks done');
