// Batch 198: the add/edit video form's save button accepts TikTok links.
// Batch 192 taught the form to read TikTok links (full links and share
// short links) and preview them, but the save button still gated on
// parseYoutubeId(form.link) through parsedLink. That value is null for
// every TikTok link, so the button stayed disabled exactly when the form
// was doing its new job, while a YouTube link enabled it. The gate now
// checks the link kind instead: anything the form can save (YouTube,
// full TikTok, TikTok share link) enables the button, and the
// YouTube-only parsedLink keeps its only real job, the YouTube preview.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const admin = readFileSync(join('src', 'components', 'tos', 'TosVideos.tsx'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

ok('the video save button gates on the link kind, not a YouTube-only parse', admin.includes('disabled={busy || !linkKind || !form.examTypes.length || !form.topic.trim()}') && !admin.includes('disabled={busy || !parsedLink || !form.examTypes.length || !form.topic.trim()}'));
ok('parsedLink stays the YouTube preview value, never the gate', admin.includes('const parsedLink = parseYoutubeId(form.link);') && admin.includes("linkKind === 'youtube' && parsedLink"));
ok('the TikTok preview and the share-link note stay in place', admin.includes("linkKind === 'tiktok' &&") && admin.includes("linkKind === 'tiktok-short' &&"));
ok('batch 195 still holds: both form preview iframes stay view-only', (admin.match(/className="w-full h-full pointer-events-none"/g) || []).length === 2);
ok('batch 197 still holds: both pop-up overlays scroll and keep their scroll inside', admin.split('fixed inset-0 z-[70] flex justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto overscroll-contain').length - 1 === 2);
ok('the npm test chain ends at batch 199', pkg.includes('npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch198.test.ts && npx tsx src/components/tos/batch199.test.ts"'));
ok('no test extends beyond batch 199', !pkg.includes('batch199.test.ts &&'));
console.log('batch198: checks done');
