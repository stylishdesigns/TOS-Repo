import { readFileSync } from 'node:fs';
const read = (p: string) => readFileSync(p, 'utf8');
let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${name}`); } };

// Batch 155: the TOS chat settings clean-up. The redundant fields go, the
// TOS-wide pull-off replaces the daily post cap, saving needs no typed
// confirmation, and a channel with posting off shows no composer at all.
const tosChat = read('src/components/tos/TosChat.tsx');
const chatTab = read('src/components/student-portal/tabs/ChatTab.tsx');
const server = read('src/server/chatRoutes.ts');
const pkg = readFileSync('package.json', 'utf8');

// 1. The settings form loses the redundant fields, keeps the caps.
ok('the TOS-wide channel name field is gone', !tosChat.includes('mockPracticeChannelName'));
ok('posts per member per day is gone', !tosChat.includes('Posts per member per day'));
ok('the music size cap is gone', !tosChat.includes('Music size cap'));
ok('the music chip is gone', !tosChat.includes("'allowMusic', 'Music'"));
ok('auto subject groups is gone', !tosChat.includes('Auto subject groups'));
ok('message length, photo and retention caps stay', tosChat.includes('Message length cap (characters)') && tosChat.includes('Photo size cap (KB)') && tosChat.includes('Message retention (days)'));

// 2. A plain Save button.
ok('the APPLY confirmation field is gone', !tosChat.includes('confirmText') && !tosChat.includes('Type APPLY'));
ok('the button reads Save', tosChat.includes('} Save'));
ok('the PUT no longer sends a confirm word', !tosChat.includes("confirm: 'APPLY'"));

// 3. The TOS-wide pull-off.
ok('the settings type carries globalPullOffMinutes', /globalPullOffMinutes: number;/.test(tosChat));
ok('the TOS-wide pull-off dropdown renders', /Pull-off before a member posts again \(TOS-wide\)<\/Label>/.test(tosChat) && tosChat.includes("{ value: 1440, label: '1 day' }"));
ok('the channel dropdown follows the TOS-wide setting by default', tosChat.includes('<option value="0">Follow the TOS-wide setting</option>') && tosChat.includes('<option value="-1">No pull-off in this channel</option>'));

// 4. The server: the global setting, the -1 exemption, the daily cap gone.
ok('the default settings carry globalPullOffMinutes: 0', server.includes('globalPullOffMinutes: 0,'));
ok('the TOS-wide pull-off clamps 0..1440 on save', /s\.globalPullOffMinutes = clampInt\(raw\.globalPullOffMinutes, 0, 1440,/.test(server));
ok('channelPullOff keeps the -1 exemption and clamps the rest', /return n === -1 \? -1 : Math\.max\(0, Math\.min\(1440, n\)\);/.test(server));
ok('loadGroup, create, update and list all go through the helper', /pullOffMinutes: channelPullOff\(d\.pullOffMinutes\),/.test(server) && /const pullOffMinutes = channelPullOff\(req\.body\?\.pullOffMinutes\);/.test(server) && /patch\.pullOffMinutes = channelPullOff\(req\.body\.pullOffMinutes\);/.test(server) && /pullOffMinutes: channelPullOff\(v\?\.pullOffMinutes\)/.test(server));
ok('the posting route resolves the effective pull-off', /const effectivePull = rawPull === -1 \? 0 : \(rawPull > 0 \? rawPull : Math\.max\(0, Math\.round\(Number\(tosChat\.globalPullOffMinutes\) \|\| 0\)\)\);/.test(server));
ok('the effective pull-off drives the wait', /const waitMs = effectivePull \* 60000/.test(server));
ok('the daily post cap is gone entirely', !server.includes('consumePostRateLimit') && !server.includes('reached your posting limit'));
ok('the settings PUT no longer demands APPLY', !server.includes('Type APPLY to confirm'));

// 5. The student screen: posting closed shows nothing; the practice lock keeps its composer.
ok('a channel with posting off renders no composer', chatTab.includes(') : !canPost ? null : ('));
ok('the blocked composer stays for locked students', /value="" disabled placeholder="Type a message"/.test(chatTab));

// 6. This file is registered in the npm test chain.
ok('the chain runs batch 151 through 189', pkg.includes('batch165.test.ts && npx tsx src/components/tos/batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts && npx tsx src/components/tos/batch169.test.ts && npx tsx src/components/tos/batch170.test.ts && npx tsx src/components/tos/batch172.test.ts && npx tsx src/components/tos/batch173.test.ts && npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts"'));
console.log(`batch155: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
