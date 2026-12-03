/**
 * Batch 152: student-side channel polish and the practice gate on comments.
 * Subject channels show their subject tile everywhere on the student side
 * (list rows and the room header) even when the channel doc has no stored
 * photo yet, the Subject/Channel tag is gone from the list, the room header
 * centres the channel name with its picture beside it and carries no TOS
 * wording, a read-only channel shows the same composer blocked with no
 * caption, the About sheet says "About this channel" with no TOS wording,
 * and the practice gate decides who may comment as well as who may post.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0;
let fail = 0;
const ok = (label: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log('FAIL: ' + label); } };

const chatTab = readFileSync(join(here, '../student-portal/tabs/ChatTab.tsx'), 'utf8');
const server = readFileSync(join(here, '../../server/chatRoutes.ts'), 'utf8');
const tosChat = readFileSync(join(here, 'TosChat.tsx'), 'utf8');
const tile = readFileSync(join(here, '../../lib/subjectTile.ts'), 'utf8');
const pkg = readFileSync(join(here, '../../../package.json'), 'utf8');

// The tile helper exists and mirrors the server's scheme.
ok('subjectTileFor exists and encodes an svg data url', /export function subjectTileFor\(name: string\): string/.test(tile) && /encodeURIComponent/.test(tile));
ok('tile falls back to the graduation cap', /'\? '\\ud83c\\udf93'/.test(tile) || /graduation/.test(tile) || tile.includes('\\ud83c\\udf93'));
ok('tile carries the subject emoji map', /islamic\|irs\\b\|arabic/.test(tile) && /agric\|plant\|crop/.test(tile));

// ChatTab: icons show, tag gone, header rebuilt, composer blocked with no text.
ok('ChatTab imports the tile helper', /import \{ channelPhotoOrTile \} from '\.\.\/\.\.\/\.\.\/lib\/subjectTile';/.test(chatTab));
ok('subject rows draw the tile-first helper', /channelPhotoOrTile\(g\.subject, g\.photoUrl\)/.test(chatTab));
ok('the room header uses the tile too', /channelPhoto \? <img src=\{channelPhoto\}/.test(chatTab));
ok('the Subject/Channel tag is gone', !chatTab.includes("{g.subject ? 'Subject' : 'Channel'}"));
ok('no readOnlyBanner remains', !chatTab.includes('readOnlyBanner'));
ok('no Only-TOS composer copy remains', !chatTab.includes('Only TOS can post here'));
ok('the blocked composer keeps the field for locked students', /value="" disabled placeholder="Type a message"/.test(chatTab));
// Batch 155: a channel whose switch keeps posting off shows no composer at all.
ok('a channel with posting off renders no composer', chatTab.includes(') : !canPost ? null : ('));
ok('the blocked composer has no caption', !/bg-amber-50 border border-amber-100 rounded-2xl p-3 text-center/.test(chatTab));
ok('the header centres the name', /items-center justify-center gap-2\.5/.test(chatTab));
ok('the TOS channel label is gone from the header', /resp\?\.kind !== 'tos_channel' && <p className="text-\[10px\] font-bold uppercase tracking-wider text-orange-100">\{kindLabel\}/.test(chatTab));
ok('kindLabel no longer says TOS channel', !chatTab.includes("? 'TOS channel' :"));
ok('the About sheet says About this channel', chatTab.includes("'About this channel'") && !chatTab.includes("'About this group'"));
// Batch 153 removed the admin-directed copy; the sheet now speaks to the student.
ok('the About sheet carries no admin-directed copy (batch 153)', !chatTab.includes('Only channel admins can post here') && chatTab.includes('Posting is closed in this channel. Everyone can read.'));
ok('the empty state drops the Tutorial OS mention', !chatTab.includes('Channels run by Tutorial OS'));

// Server: the practice gate now covers comments; student-facing copy drops TOS.
const gateAt = server.indexOf('Comments are turned off in this channel.');
const gateBlock = server.indexOf('the practice gate decides who may comment too');
ok('the comment route carries the practice gate', gateAt > -1 && gateBlock > gateAt && gateBlock - gateAt < 400 && /if \(ctx\.lock\.locked\) \{\n        throw httpError\(403, JSON\.stringify\(\{ locked: true/.test(server.slice(gateBlock, gateBlock + 400)));
ok('no Only-TOS 403 copy remains on the server', !server.includes('Only TOS can post in this channel.'));
ok('the neutral post guard reads You cannot post in this channel', (server.match(/'You cannot post in this channel\.'/g) || []).length === 4);
ok('the manage guard is neutral too', server.includes("'You cannot manage this channel.'"));

// TOS settings: the threshold is a fixed-option dropdown.
ok('the threshold is a ModernSelect now', /<ModernSelect\s*\n\s*value=\{s\.mockPracticeThresholdPercent\}/.test(tosChat));
ok('the old threshold number input is gone', !tosChat.includes('type="number" min={0} max={100} value={s.mockPracticeThresholdPercent}'));
ok('the threshold label names posting and commenting', tosChat.includes('Practice average to post or comment (%)'));
ok('the threshold helper explains the gate', tosChat.includes('Students below this rolling 7-day practice average cannot post or comment in channels'));

ok('the npm test chain runs batch 152 and ends with batch 155', pkg.includes('batch152.test.ts && npx tsx src/components/tos/batch154.test.ts && npx tsx src/components/tos/batch155.test.ts"'));

console.log(`batch152: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
