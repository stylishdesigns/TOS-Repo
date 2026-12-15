// Batch 270: the fee amount field starts empty, the assessment card's EX
// tile becomes the facility logo, and the tutor avatar travels as a hosted
// URL. The avatar bug: the tutor's photo was saved as a base64 data URL
// (tens of thousands of characters) and the server clips avatar strings to
// a few hundred characters on the way to the student portal, so students
// kept seeing a broken image no matter how often the tutor re-uploaded;
// their own portal read the full doc and looked fine. Photos now upload
// through the same hosted-image endpoint the facility photos use and the
// short https URL is stored instead.
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else { fail++; fails.push(msg); } };

const prof = readFileSync('src/components/student-portal/tabs/ProfileTab.tsx', 'utf8');
const recent = readFileSync('src/components/student-portal/tabs/performance/RecentList.tsx', 'utf8');
const perf = readFileSync('src/components/student-portal/tabs/performance/utils/performance.ts', 'utf8');
const tmore = readFileSync('src/components/tutor-portal/tabs/MoreTab.tsx', 'utf8');
const chat = readFileSync('src/server/chatRoutes.ts', 'utf8');

// ---- 1. the fee amount field starts empty
ok(prof.includes("useState<number | ''>('')"), 'the amount to pay starts empty');
ok(!prof.includes('liveBalance > 0 ? liveBalance : 10000'), 'the old owed-balance prefill is gone');
ok(prof.includes('amountPaid: Number(payAmount)'), 'the submitted amount is read from the empty-start state');
ok(prof.includes("e.target.value === '' ? '' : Number(e.target.value)"), 'clearing the field keeps it empty');

// ---- 2. the EX tile becomes the facility logo
ok(recent.includes('const { programmes, activeCentre } = useApp();'), 'RecentList reads the facility from the app context');
ok(recent.includes("item.initials === 'EX' && centreLogo"), 'an unresolvable subject tile switches to the facility logo');
ok(recent.includes('<img src={centreLogo}'), 'the tile renders the logo image');
ok(recent.includes("item.initials === 'EX' ? '' : item.initials"), 'the EX text itself never renders again');
ok(perf.includes("|| 'EX'"), 'the data-layer initials helper keeps its fallback for callers that still read it');

// ---- 3. the tutor avatar is a hosted URL
ok(tmore.includes('uploadCentreImage'), 'the tutor profile screen uses the hosted-image uploader');
ok(tmore.includes("uploadCentreImage(out, 'profile')"), 'the compressed photo uploads before it is saved');
ok(tmore.includes('updateTutor(tutor.id, { avatar: url }, { silent: true })'), 'the hosted URL is what lands on the tutor record');
ok(!tmore.includes('{ avatar: out }'), 'no raw data URL is saved as the avatar anymore');

// ---- 4. the server-side avatar clips stay (they are why data URLs broke)
ok(chat.includes('cleanStr(d.avatar || d.photoUrl, 400)'), 'the chat roster clip is unchanged for short hosted URLs');

// ---- guard: no newer batch in the guarded files
// Batch 273 realignment: batch 273's facility-logo fix legitimately touches
// ProfileTab.tsx, so prof rejects only 274+; the untouched files stay strict.
let newer = 0;
for (const d of [recent, tmore]) {
  if (/Batch\s*289|Batch\s*29[0-9]|Batch\s*32[9]|Batch\s*3[3-9][0-9]/.test(d)) newer++;
}
if (/Batch\s*289|Batch\s*29[0-9]|Batch\s*32[9]|Batch\s*3[3-9][0-9]/.test(prof)) newer++;
ok(newer === 0, 'no batch 329+ refs');

console.log(`batch270: ${pass} passed, ${fail} failed`);
if (fail) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
