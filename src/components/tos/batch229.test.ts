// Batch 229: status profile pictures everywhere, big visible Love and
// Comment buttons in the status viewer, and the Next Pay card text pinned
// white.
//
// (1) Every status shows its poster's profile picture: the overview now
//     returns the avatar for every row, the rail cards paint the photo with
//     an initials fallback, and the viewer receives the photo too.
// (2) The status viewer's two actions (Love and Comment) are big white
//     circles with real shadows so they read clearly over any background;
//     the reply box opens through the Comment button.
// (3) The tutor home Next Pay card pins white on its own text and icons so
//     no global sweep can darken them.

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const srv = p('src/server/chatRoutes.ts');
const status = p('src/components/student-portal/tabs/StatusTab.tsx');
const tutorHome = p('src/components/tutor-portal/tabs/HomeTab.tsx');

// 1a. the server ships the poster's avatar on every row
ok(srv.includes("avatar: o.centreId === TOS_STATUS_CENTRE ? '' : (names.get(o.uid)?.avatar || '')"), 'recent/viewed rows carry the poster avatar');
ok(srv.includes("avatar: me.avatar || ''"), 'my status rows carry my avatar');

// 1b. the client carries and paints the avatar
ok(status.includes('avatar?: string;\n  // How many live updates this person has up in the feed'), 'StatusEntry carries avatar');
ok(status.includes('centreId?: string;\n  avatar?: string;\n  views?: number;'), 'MineEntry carries avatar');
ok(status.includes('avatar: e.avatar, centreId: e.centreId'), 'rail groups collect the poster avatar');
ok(status.includes('{g.avatar ? ('), 'the rail paints the poster photo when there is one');
ok(status.includes('w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200'), 'the rail photo is a clean round crop');
ok(status.includes('{initials(g.name)}'), 'the rail keeps the initials disc as fallback');
ok(status.includes('username: entry.username, avatar: entry.avatar, centreId: entry.centreId'), 'openViewer passes the poster photo to the viewer');
ok(status.includes('const [avatarBroken, setAvatarBroken] = useState(false);'), 'the viewer tracks a failed photo load');
ok(status.includes('person.avatar && !avatarBroken ?'), 'the viewer header falls back when the photo fails');
ok(status.includes('onError={() => setAvatarBroken(true)}'), 'a broken photo flips to the initials disc');
ok(status.includes('React.useEffect(() => { setAvatarBroken(false); }, [person.uid, person.avatar]);'), 'the failed-photo flag resets per person');

// 2. the viewer actions are big white circles
ok(status.includes('const [replyOpen, setReplyOpen] = useState(false);'), 'the reply box opens through the Comment button');
ok(status.includes('const loveButton = ('), 'the love action is one shared big button');
ok(status.includes('relative w-14 h-14 rounded-full bg-white shadow-xl flex items-center justify-center active:scale-95 transition shrink-0 disabled:opacity-50'), 'the love button is a big white circle with a shadow');
ok(status.includes('<Heart className={`w-6 h-6 ${current?.lovedByMe ? \'text-red-500 fill-red-500\' : \'text-[#0F172A]\'}`} />'), 'the heart stays readable on white');
ok(status.includes('relative w-14 h-14 rounded-full bg-white shadow-xl flex items-center justify-center active:scale-95 transition shrink-0"\n              >\n                <MessageCircle className="w-6 h-6 text-[#0F172A]" />'), 'the comment button is a big white circle with a shadow');
ok(status.includes("onClick={() => { setReplyOpen(true); window.setTimeout(() => replyInputRef.current?.focus(), 60); }}"), 'Comment opens and focuses the reply box');
ok(status.includes('style={{ color: \'#0F172A\', backgroundColor: \'#FFFFFF\' }}'), 'the reply box and Send are solid white');
ok(status.includes('onClick={() => { replyInputRef.current?.blur(); pausedRef.current = false; setReplyOpen(false); }}'), 'closing the reply box unpauses the status clock');
ok(!status.includes("backgroundColor: current.lovedByMe ? '#FEE2E2' : (dark ? 'rgba(255,255,255,0.15)' : 'rgba(15,23,42,0.06)')"), 'the washed-out translucent love button is gone');
ok(status.includes('{loveButton}\n              <button'), 'love and comment sit side by side, centred');
ok(status.includes('/* Replies are off on this update: the love button stands alone,') && status.includes('Replies are switched off on this status'), 'locked replies still show the love button alone, with the why line');

// 3. Next Pay card text pinned white
ok(tutorHome.includes("<p style={{ color: '#FFFFFF' }} className=\"text-[10px] font-black uppercase tracking-widest opacity-90\">Next Pay</p>"), 'the Next Pay label is pinned white');
ok(tutorHome.includes("<p style={{ color: '#FFFFFF' }} className=\"text-xs font-bold truncate\">\n                {formatDateLong(nextPay)}"), 'the Next Pay value line is pinned white');
ok(tutorHome.includes("<Wallet style={{ color: '#FFFFFF' }} className=\"w-4 h-4 shrink-0\" />"), 'the wallet icon is pinned white');
ok(tutorHome.includes("<ChevronRight style={{ color: '#FFFFFF' }} className=\"w-4 h-4 shrink-0 opacity-90\" />"), 'the chevron is pinned white');

// 4. the npm test chain ends at batch 234
const pkg = p('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(239|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

console.log(`\nbatch229: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
