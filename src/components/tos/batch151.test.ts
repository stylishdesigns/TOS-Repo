/**
 * Batch 151: channels open posting with a server-enforced pull-off.
 * A TOS channel can let its members post into the stream (Telegram-style:
 * posts stay posts, comments live under each post behind the Comment
 * button). TOS sets per channel: let members post, and the pull-off gap
 * a member must leave between their own posts. Every rule is judged on
 * the server: the posting route re-checks the switch, and the pull-off
 * clock reads the channel's own message store, so no screen can dodge it.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');
const server = read('src/server/chatRoutes.ts');
const tosChat = read('src/components/tos/TosChat.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// The channel record carries the two new settings, parsed on load.
ok('GroupDoc carries allowStudentPosts and pullOffMinutes', /allowStudentPosts\?: boolean;/.test(server) && /pullOffMinutes\?: number;/.test(server));
ok('loadGroup parses both settings', /allowStudentPosts: d\.allowStudentPosts === true,/.test(server) && /pullOffMinutes: channelPullOff\(d\.pullOffMinutes\),/.test(server) && /return n === -1 \? -1 : Math\.max\(0, Math\.min\(1440, n\)\);/.test(server));

// The student posting route: the blanket channel block is gone, replaced
// by the switch, and the pull-off clock is read server-side.
const postRoute = server.slice(server.indexOf("app.post('/api/student/chat/groups/:id/messages'"), server.indexOf("app.post('/api/student/chat/groups/:id/read'"));
ok('posting route guards the channel on the switch', /kind === 'tos_channel' && ctx\.group\.allowStudentPosts !== true/.test(postRoute));
ok('no unconditional channel block remains in the posting route', !postRoute.includes("if (ctx.group.kind === 'tos_channel') throw httpError(403, 'Only TOS can post in this channel.')"));
ok('pull-off reads the channel message store by author', /orderByChild\('uid'\)\.equalTo\(caller\.uid\)\.limitToLast\(1\)/.test(postRoute));
ok('pull-off rejects with a 429 naming the wait', /httpError\(429, `Pull-off is on in this channel: wait/.test(postRoute));
ok('pull-off falls back to the TOS-wide setting and honours the -1 exemption', postRoute.indexOf('const effectivePull') !== -1 && postRoute.includes('rawPull === -1 ? 0') && postRoute.includes('tosChat.globalPullOffMinutes') && /const waitMs = effectivePull \* 60000/.test(postRoute));

// The messages read: the composer's fate is the server's call, so the
// student screen shows a composer exactly when the channel allows it.
ok('canPost honours the switch for channels', /canPost: ctx\.group\.kind !== 'announcements' && \(ctx\.group\.kind !== 'tos_channel' \|\| ctx\.group\.allowStudentPosts === true\)/.test(server));

// Create, update and list all carry the settings, with the clamp.
ok('create accepts both settings', /const allowStudentPosts = req\.body\?\.allowStudentPosts === true;/.test(server) && /const pullOffMinutes = channelPullOff\(req\.body\?\.pullOffMinutes\);/.test(server));
ok('create stores both on the channel', /commentsEnabled,\n        allowStudentPosts,\n        pullOffMinutes,/.test(server));
ok('update applies each field only when sent', /if \(req\.body\?\.allowStudentPosts !== undefined\) patch\.allowStudentPosts = req\.body\.allowStudentPosts === true;/.test(server) && /if \(req\.body\?\.pullOffMinutes !== undefined\) patch\.pullOffMinutes = channelPullOff\(req\.body\.pullOffMinutes\);/.test(server));
ok('list returns both settings', /allowStudentPosts: v\?\.allowStudentPosts === true, pullOffMinutes: channelPullOff\(v\?\.pullOffMinutes\)/.test(server));

// The console: the slide-in carries the switch and a dropdown (fixed
// options, never free text) for the pull-off, and both ride the payloads.
ok('panel has the let-members-post switch', /Let members post here/.test(tosChat));
ok('pull-off is a dropdown of fixed options', /Pull-off before a member posts again<\/Label>/.test(tosChat) && /<option value="0">Follow the TOS-wide setting<\/option>/.test(tosChat) && /<option value="-1">No pull-off in this channel<\/option>/.test(tosChat) && /<option value="1440">1 day<\/option>/.test(tosChat));
ok('create payload carries both', /allowStudentPosts: sideAllowPosts, pullOffMinutes: Math\.round\(Number\(sidePullOff\) \|\| 0\)/.test(tosChat));
ok('update payload carries both', /channelId: sideId, name, commentsEnabled: sideComments, allowStudentPosts: sideAllowPosts, pullOffMinutes/.test(tosChat));
ok('openEdit restores both settings', /setSideAllowPosts\(c\.allowStudentPosts === true\);/.test(tosChat) && /setSidePullOff\(String\(Math\.round\(Number\(c\.pullOffMinutes\) \|\| 0\)\)\);/.test(tosChat));
ok('create resets both settings', /setSideComments\(false\);\n    setSideAllowPosts\(false\);\n    setSidePullOff\('0'\);/.test(tosChat));
ok('list chip names a posting-open channel', /' \u00b7 posting open'/.test(tosChat));
ok('stale only-TOS-posts copy is gone', !/Only TOS posts; the audience reads\./.test(tosChat));

console.log(`batch 151: ${passed} checks pass`);
