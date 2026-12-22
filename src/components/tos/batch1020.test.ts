// Batch 1020: the status cleanup sweep. Expired statuses stopped showing in
// the feed long ago, but their Cloudinary files (tos/status/) and their
// Realtime-DB records stayed parked forever and bloated the hosting account.
// The sweep rides the hourly pushSenderSweep pass: a status whose expiresAt
// passed more than two hours ago has its media destroyed on Cloudinary first
// (image API for photos, video API for video and the retired music files),
// and only a node whose files are all gone leaves the tree, so a failed
// destroy is retried the next hour instead of orphaning the file. No
// Firestore reads at all; the pass is capped at 200 nodes so a backlog over
// an old estate cannot stall the hour, and the rest waits for the next pass.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

const sw = read('src/server/statusCleanup.ts');

ok(sw.includes('export async function runStatusCleanupSweep'), 'the sweep is exported');
ok(sw.includes('STATUS_CLEANUP_GRACE_MS = 2 * 60 * 60 * 1000'), 'the grace window is two hours');
ok(sw.includes('STATUS_CLEANUP_CAP = 200'), 'the pass is capped at 200 nodes');

// the env guard stands before any tree walk, so a pass without credentials
// removes nothing
const guardIdx = sw.indexOf("'cloudinary credentials missing'");
const walkIdx = sw.indexOf("for (const centreId of Object.keys(centres))");
ok(guardIdx >= 0 && walkIdx > guardIdx, 'the credentials guard sits before the tree walk');

// expiry filter keeps live statuses and the grace window untouched
ok(sw.includes('if (!expiresAt || expiresAt > cutoff) continue;'), 'only past-grace expiries are touched');

// destroy before remove: every destroy call sits before the node's remove
const firstDestroy = sw.indexOf('destroyStatusAsset(cloud, apiKey, apiSecret, m.id, m.type)');
const removeIdx = sw.indexOf(".remove();");
ok(firstDestroy >= 0 && removeIdx > firstDestroy, 'files are destroyed before the record leaves the tree');
ok(sw.includes('if (!allGone) continue;'), 'a failed destroy keeps the node for the next pass');
ok(sw.includes("data?.result === 'ok' || data?.result === 'not found'"), "destroy counts 'ok' and 'not found' as gone");

// the two Cloudinary endpoints: photos ride image, video and music ride video
ok(sw.includes("fetch(`https://api.cloudinary.com/v1_1/${cloud}/${resourceType}/destroy`"), 'the destroy call targets the resource-type endpoint');

// public_id derivation: the version folder and the extension both come off
const derive = sw.slice(sw.indexOf('export function cloudinaryPublicIdFromUrl'), sw.indexOf('export async function runStatusCleanupSweep'));
ok(derive.includes('/(?:image|video)\\/upload\\/(?:v\\d+\\/)?'), 'the version folder is optional in the match');
ok(derive.includes("id.slice(0, dot)"), 'the file extension is stripped');
ok(derive.includes('decodeURIComponent'), 'the path is decoded');
ok(sw.includes("adminRtdb.ref('chat/status').get()"), 'the sweep reads the status tree once per pass');
ok(sw.includes('chat/status/${centreId}/${uid}/${statusId}') || sw.includes('`chat/status/${centreId}/${uid}/${statusId}`'), 'the node removed is the one just cleaned');

// the hourly sweep carries it
const fx = read('functions/src/index.ts');
ok(fx.includes("await import('../../src/server/statusCleanup')"), 'pushSenderSweep imports the cleanup');
ok(fx.includes('const statuses = await runStatusCleanupSweep();'), 'the cleanup rides the hourly pass');
ok(fx.includes("'[status-cleanup]', JSON.stringify(statuses)"), 'the pass logs its outcome');

console.log(`batch1020: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
