/**
 * Batch 149: the TOS console channels screen is redesigned: an exam dropdown
 * with one combined JAMB/WAEC/NECO option (other exams separate), General and
 * Subjects toggles under it, and the channel list. Creating and editing a
 * channel, its profile picture and its exam list move into a right slide-in
 * panel; the old inline create/edit area is gone. Subject channels get their
 * icon automatically (inline SVG tile); custom channels upload a picture in
 * the panel; students see the pictures too.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');
const server = read('src/server/chatRoutes.ts');
const chatTab = read('src/components/student-portal/tabs/ChatTab.tsx');
const tosChat = read('src/components/tos/TosChat.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// Subject channels get their icon automatically, server-side.
ok('subjectPhotoFor helper exists', /export function subjectPhotoFor\(/.test(server));
ok('subject icons are inline SVG data URIs', /data:image\/svg\+xml/.test(server));
ok('subject icon map covers maths', /math\|further\|additional/.test(server));
ok('created subject channels carry their icon', /subject: name,\n        photoUrl: subjectPhotoFor\(name\),/.test(server));
ok('subject channels already on file pick their icon up on the next registry touch', /if \(!hit\.hasPhoto\) patch\.photoUrl = subjectPhotoFor\(name\);/.test(server));
ok('GroupDoc carries the channel picture', /photoUrl\?: string \| null;/.test(server));
ok('loadGroupFromDoc carries the picture', /photoUrl: typeof d\.photoUrl === 'string' && d\.photoUrl \? d\.photoUrl\.slice\(0, 2000\) : null,/.test(server));

// Custom channel pictures upload through the app, then only a hosted URL is stored.
ok('channel-photo upload route exists', /app\.post\('\/api\/tos\/chat\/channel-photo'/.test(server));
ok('channel-photo reuses the chat photo cap', /uploadChatPhoto\(String\(req\.body\?\.dataUrl \|\| ''\), \(await getTosChat\(\)\)\.photoMaxKb\)/.test(server));
ok('channel create stores an uploaded https picture', /photoUrl: photoUrl \|\| null,/.test(server));
ok('channel create accepts exam programmes', /const examTypes = Array\.isArray\(req\.body\?\.examTypes\)/.test(server));
ok('channel update stores the picture and clears it with an empty string', /if \(typeof req\.body\?\.photoUrl === 'string'\) patch\.photoUrl = req\.body\.photoUrl\.startsWith\('https:\/\/'\) \? req\.body\.photoUrl\.trim\(\)\.slice\(0, 2000\) : null;/.test(server));
ok('a subject channel keeps its registry-owned exam list on edit', /\(doc\.data\(\) as Record<string, unknown>\)\?\.subject == null/.test(server));
ok('channel list carries the picture', /photoUrl: typeof v\?\.photoUrl === 'string' && v\.photoUrl \? v\.photoUrl\.slice\(0, 2000\) : null/.test(server));
ok('student overview carries the channel picture', /photoUrl: group\.photoUrl \|\| null,/.test(server));
ok('staff bootstrap carries the channel picture', /photoUrl: g\.photoUrl \|\| null,/.test(server));

// The redesigned console screen.
ok('exam dropdown keeps its label', /aria-label="Exam programme"/.test(tosChat));
ok('the combined trio option exists', /JAMB · WAEC · NECO \(/.test(tosChat));
ok('an All exams option exists', /<option value="all">All exams \(/.test(tosChat));
ok('other exams get their own option', /exams\.filter\(\(e\) => !TRIO_EXAMS\.includes\(examKeyOfId\(e\.id\)\)\)/.test(tosChat));
ok('General and Subjects toggles with counts', /General \(\{generalList\.length\}\)/.test(tosChat) && /Subjects \(\{subjectList\.length\}\)/.test(tosChat));
ok('untagged channels show under every exam', /if \(tags\.length === 0\) return true;/.test(tosChat));
ok('the inline create row is gone', !/Add channel/.test(tosChat));
ok('the inline edit card is gone', !/Edit this channel/.test(tosChat));
ok('creation moved to a New channel button', /New channel<\/button>/.test(tosChat));
ok('the settings panel slides from the right', /role="dialog" aria-label="Channel settings"/.test(tosChat));
ok('the panel has a profile picture spot', /Add profile picture/.test(tosChat));
ok('pictures shrink in the browser before upload', /createImageBitmap/.test(tosChat));
ok('pictures upload through the app first', /api\('\/api\/tos\/chat\/channel-photo'/.test(tosChat));
ok('custom channels pick their exams in the panel', /Exam programmes<\/Label>/.test(tosChat));
ok('subject channels keep the registry backfill', /Create from the registry/.test(tosChat) && /subject-channels\/backfill/.test(tosChat));
ok('old-group cleanup keeps its dry run and typed confirm', /subject-groups\/preview/.test(tosChat) && /confirm: 'DELETE'/.test(tosChat));
ok('rows carry the picture or fall back to the icon', /c\.photoUrl \? <img src=\{c\.photoUrl\}/.test(tosChat));
ok('each row opens its settings', /aria-label=\{`Settings for \$\{c\.name\}`\}/.test(tosChat));
ok('no console auto-refresh timer', !/setInterval\(load, 15000\)/.test(tosChat));

// Students see the channel pictures.
ok('student summary type carries the picture', /photoUrl\?: string \| null;/.test(chatTab));
ok('student channel rows show the picture', /g\.photoUrl \? <img src=\{g\.photoUrl\}/.test(chatTab));

console.log(`batch149: ${passed} checks pass`);
