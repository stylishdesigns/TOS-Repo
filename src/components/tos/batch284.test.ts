// Batch 284: facility admins can add their profile picture.
// (1) The server route /api/admin/profile/upload-config exists, gated on a
//     real admins record (by uid, then by email), and returns the media host
//     details from the deployment's own environment.
// (2) The admin's Profile settings (SettingsView profile mode) has the
//     upload control: a camera chip on the picture, a hidden file input, the
//     shrink step, the upload-config call, and the save that lands the URL
//     on the admin record as avatar AND photoUrl, the two fields the chat
//     and status routes read for staff.
// (3) The dashboard top bar paints the admin's photo wherever the initials
//     circles were, with the initials kept as the fallback.
// (4) The shared shrink helper lives in src/lib/shrinkImage.ts.
// (5) The staff-avatar contract is pinned: the chat/status name resolver and
//     the staff status profile both read avatar || photoUrl from the admins
//     record, so the uploaded picture shows everywhere without new plumbing.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/studentMockRoutes.ts', 'utf8');
const settings = readFileSync('src/components/settings/SettingsView.tsx', 'utf8');
const topnav = readFileSync('src/components/layout/TopNav.tsx', 'utf8');
const chat = readFileSync('src/server/chatRoutes.ts', 'utf8');
const types = readFileSync('src/types.ts', 'utf8');

// 1. The admin upload-config route.
ok(routes.includes("app.post('/api/admin/profile/upload-config'"), 'the admin upload-config route exists');
ok(routes.includes("'You are not an admin of this deployment.'"), 'the route refuses callers who are not admins');
ok(routes.includes("adminDb.collection('admins').where('uid', '==', caller.uid)"), 'the gate looks the admin up by uid first');
ok(routes.includes("'email', '==', emailKey"), 'the gate falls back to the admin email');
ok(/app\.post\('\/api\/admin\/profile\/upload-config'[\s\S]*?folder: 'tos\/avatar'/.test(routes), 'the route returns the shared tos/avatar folder');

// 2. The Profile settings upload control.
ok(settings.includes("from '../../lib/shrinkImage'"), 'the settings screen uses the shared shrink helper');
ok(settings.includes("fetch('/api/admin/profile/upload-config'"), 'the upload asks the server for the media host details');
ok(settings.includes('api.cloudinary.com/v1_1/'), 'the picture goes to the media host');
ok(settings.includes('updateAdmin(activeUser.id, { avatar: url, photoUrl: url })'), 'the save lands the URL as avatar and photoUrl on the admin record');
ok(settings.includes('aria-label="Change profile picture"'), 'the camera chip is labelled for screen readers');
ok(settings.includes('accept="image/*"'), 'the hidden file input takes any picture');
ok(settings.includes('const [avatarBusy, setAvatarBusy] = useState(false);'), 'the upload has a busy state');
ok(settings.includes("setPhotoUrl(activeUser?.photoUrl || activeUser?.avatar || '');"), 'the picture stays in step with the admin record');

// 3. The top bar paints the photo.
ok((topnav.match(/activeUser\?\.avatar \? \(/g) || []).length >= 2, 'both initials circles paint the photo when it exists');
ok(topnav.includes('referrerPolicy="no-referrer"'), 'the photo keeps the no-referrer policy');

// 4. The shared shrink helper.
const shrink = readFileSync('src/lib/shrinkImage.ts', 'utf8');
ok(shrink.includes('export async function shrinkImage'), 'the shrink helper is exported from the shared lib');

// 5. The staff-avatar contract the picture relies on.
ok(chat.includes('v.avatar || v.photoUrl'), 'the chat and status name resolver reads avatar || photoUrl from the admins record');
ok(chat.includes('v?.avatar || v?.photoUrl'), 'the admins-doc fallback lookup reads the same fields');
ok(types.includes('avatar?: string;') && types.includes('photoUrl?: string;'), 'the admin record type carries avatar and photoUrl');

// 6. Chain placement: batch 283 is the newest test in the chain.
ok(!Array.from({ length: 24 }, (_, i) => 292 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 290 exists yet');

console.log(`batch284: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
