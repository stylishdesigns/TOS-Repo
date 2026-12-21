import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
const ok = (m: string, c: boolean) => { if (c) { pass++; } else { fail++; console.error('FAIL', m); } };

// Batch 162. The user's list: the admin portal must stay in its section on
// refresh, the access-code toggle must start off for every facility, platform
// posts say Admin instead of TOS with a bigger tile and no chip, the member
// profile sheet loses its chat button, the About sheet shows the real channel
// picture, the comment button renders with the post instead of after it,
// messaging becomes live (a one-read head check every two seconds), and the
// console gains an attach button for photos, videos and any file.

const chatTab = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const chatManager = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const tosChat = readFileSync('src/components/tos/TosChat.tsx', 'utf8');
const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');
const routes = readFileSync('src/server/chatRoutes.ts', 'utf8');
const extended = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const accessUi = readFileSync('src/components/settings/AccessCodeSettings.tsx', 'utf8');

ok('refresh restore keeps every admin section',
  ctx.includes("'subjects',") && ctx.includes("'resources',") && ctx.includes("'website',")
  && ctx.includes("'staff-pay',") && ctx.includes("'chat',") && !ctx.includes("'finance',"));

ok('access code defaults to OFF for every facility',
  extended.includes('accessCodeRequired: data.accessCodeRequired === true,')
  && extended.includes('?.accessCodeRequired === true')
  && (accessUi.split('=== true').length - 1) === 2
  && !accessUi.includes('!== false'));

ok('the platform poster is labelled Admin in the student room',
  chatTab.includes("m.username && (m.role === 'tos' ? (")
  && chatTab.includes('style={isPersonal ? undefined : { color: nameColor }}>Admin</span>'));
ok('the TOS chip no longer renders on platform posts', chatTab.includes("chip && m.role !== 'tos' && ("));
ok('admin tiles are bigger',
  chatTab.includes('w-7 h-7 rounded-full bg-slate-100')
  && chatTab.includes('text-[9px] font-black text-slate-500')
  && chatManager.includes('w-7 h-7 rounded-full bg-slate-100'));
ok('the comment button falls back to the group so it renders with the post',
  chatTab.includes("(resp?.kind || (group as any)?.kind) === 'tos_channel'")
  && chatTab.includes('resp?.commentsEnabled !== undefined'));
ok('the About sheet shows the real channel picture',
  chatTab.includes('{channelPhoto ? <img src={channelPhoto}'));
ok('a room switch remounts the room', chatTab.includes('key={activeGroupId}'));
ok('the member profile no longer offers a chat button',
  !chatTab.includes('p.canChat') && !chatTab.includes('onClick={openChat}')
  && chatTab.includes('const MemberProfileCard: React.FC<{ uid: string; onClose: () => void }>'));
ok('the room polls a one-read head check every two seconds',
  chatTab.includes('headOnly=1') && chatTab.includes('setInterval(tick, 2000)')
  && chatTab.includes('visibilitychange') && chatTab.includes('head?: string;'));

ok('ChatManager labels platform posts Admin',
  chatManager.includes("if (role === 'tutor') return 'Tutor';") && chatManager.includes("if (role === 'student') return 'Student';") && chatManager.includes("return 'Admin';")
  && chatManager.includes("m.role === 'tos' ? 'Admin' : m.username")
  && chatManager.includes("m.role !== 'tos' && ("));
ok('the centre thread polls live too',
  chatManager.includes('headOnly=1') && chatManager.includes('setInterval(tick, 2000)'));

ok('the console labels platform posts Admin',
  tosChat.includes('>Admin</span>')
  && tosChat.includes("m.role === 'tos' ? 'Admin' : (m.username || 'Member')"));
ok('the console can attach a photo, video or file',
  tosChat.includes('/api/tos/chat/upload-config') && tosChat.includes('uploadAttach')
  && tosChat.includes('attachInputRef') && tosChat.includes('title="Attach a photo, video or file"')
  && tosChat.includes('{attachProgress}%'));
ok('console posts carry the attachment fields',
  tosChat.includes('body.photoUrl = url') && tosChat.includes('body.fileUrl = url')
  && tosChat.includes('body.fileSize = attachFile.size')
  && tosChat.includes('!draft.trim() && !attachFile'));
ok('attachments render in the console timeline',
  tosChat.includes('<video src={m.fileUrl as string}')
  && tosChat.includes('alt="Attached photo"')
  && tosChat.includes("{m.fileName || 'File'}"));
ok('the console polls live as well',
  tosChat.includes('&headOnly=1') && tosChat.includes('setInterval(tick, 2000)')
  && tosChat.includes('headRef.current'));

ok('every room read answers a head check',
  (routes.match(/headOnly === '1'/g) || []).length === 3);
ok('the reads return their head so later polls can diff',
  routes.includes("head: meta.msgCount + ':' + meta.pruned,")
  && routes.includes('meta, head: meta.msgCount'));
ok('console posts are written as Admin with attachments',
  routes.includes("username: 'Admin', role: 'tos'")
  && !routes.includes("username: 'TOS', role: 'tos'")
  && routes.includes('verifyChatFileSize(url, 25)'));
ok('the console read carries attachments back',
  routes.includes("fileKind: typeof v.fileKind === 'string' ? cleanStr(v.fileKind, 20) : null"));
ok('the upload config endpoint exists',
  routes.includes("app.get('/api/tos/chat/upload-config'")
  && routes.includes("folder: 'tos/chat'"));

ok('batch 162 complete', fail === 0);

console.log('batch162: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
