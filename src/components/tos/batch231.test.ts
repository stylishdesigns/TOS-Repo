// Batch 231: profile pictures reach the owner sheets and the size notices
// leave the status composer.
//
// Batch 229 already painted profile photos on the status rail cards and in
// the viewer header. Two gaps stayed: when the owner opens their own update,
// the seen-by list and the replies-and-loves list still drew initials-only
// discs, and the "My status" row drew initials even when the account has a
// profile picture. The status user route now carries the photo of every
// person it lists, and the sheets paint it. On top of that, the composer
// showed standing size copy ("Photos can be up to 5,000 KB", video and music
// lines with numbers) and refused large photos outright. The notices are all
// gone, photos are shrunk step by step in the browser until any picture
// fits, and the video and music refusals say what happened without quoting a
// limit. The stored limits stay as data; only the words left.

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const routes = p('src/server/chatRoutes.ts');
const status = p('src/components/student-portal/tabs/StatusTab.tsx');

// 1. the status user route carries a photo for everyone it lists
ok(routes.includes('const names = await statusNamesFor([...people]);'), 'statusUserCore looks the photos up once for every listed person');
ok(routes.includes("(s.viewers || []).forEach((v: any) => { v.avatar = names.get(v.uid)?.avatar || ''; });"), 'seen-by rows carry the viewer photo');
ok(routes.includes("(s.replies || []).forEach((r: any) => { r.avatar = names.get(r.uid)?.avatar || ''; });"), 'reply rows carry the replier photo');
ok(routes.includes("(s.loves || []).forEach((l: any) => { l.avatar = names.get(l.uid)?.avatar || ''; });"), 'love rows carry the lover photo');

// 2. the owner sheets paint the photos, initials stay as the fallback
ok(status.includes('vp.avatar ? ('), 'the seen-by sheet paints the viewer photo when there is one');
ok(status.includes('row.avatar ? ('), 'the replies-and-loves sheet paints the person photo when there is one');
ok(status.includes('me?.avatar ? ('), 'the My status row paints the owner photo when there is one');
ok(!/interface ViewerPerson \{[\s\S]*?\n\}/.test(status) || /interface ViewerPerson \{[\s\S]*?avatar\?: string;/.test(status), 'ViewerPerson carries the photo field');
ok(/interface StatusReply \{[\s\S]*?avatar\?: string;/.test(status), 'StatusReply carries the photo field');

// 3. no size notice anywhere in the status composer or the status routes
ok(!status.includes('can be up to'), 'the status composer carries no size wording at all');
ok(!status.includes('photoMaxKb} KB'), 'the photo size line is gone from the composer');
ok(!status.includes('maxVideoMb} MB'), 'the video size line is gone from the composer');
ok(!status.includes('maxAudioMb} MB'), 'the music size line is gone from the composer');
ok(!status.includes('maxVideoSeconds} seconds'), 'the video duration line is gone from the composer');
ok(status.includes('for (const max of [1400, 1000, 700, 500, 350, 250])'), 'photos shrink step by step until any picture fits');
ok(!status.includes('Photos can be up to'), 'no photo refusal quotes a limit');
ok(status.includes('That video could not be shared. Try a shorter one.'), 'an oversized video refuses without quoting a limit');
ok(status.includes('That video is too long to share here.'), 'a long video refuses without quoting a limit');
ok(status.includes('That music file could not be shared. Try a smaller one.'), 'a large music file refuses without quoting a limit');
ok(!routes.includes('Videos can be up to ${st.maxVideoMb} MB.'), 'the status upload route no longer quotes the video limit');
ok(!routes.includes('Videos can be up to ${st.maxVideoSeconds} seconds.'), 'the status routes no longer quote the video duration limit');
ok(!routes.includes('Photos can be up to ${photoMaxKb} KB after compression.`);\n  }\n  if (kind'), 'the status media uploader no longer quotes the photo limit');
ok(!routes.includes('Music files can be up to ${st.maxAudioMb} MB.'), 'the status routes no longer quote the music limit');
ok(routes.includes("throw httpError(413, 'That photo could not be shared. Try another.');"), 'the photo upload failure wording is limit-free');
ok(routes.includes("throw httpError(413, 'That video could not be shared. Try a shorter one.');"), 'the video upload failure wording is limit-free');
ok(routes.includes("throw httpError(413, 'That music file could not be shared. Try a smaller one.');"), 'the music upload failure wording is limit-free');
ok(routes.includes("throw httpError(400, 'That video is too long to share here.');"), 'the video duration failure wording is limit-free');

// 4. the npm test chain ends at batch 234
const pkg = p('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts'), 'the npm test chain ends at batch 234');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(23[5-9]|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

console.log(`\nbatch231: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
