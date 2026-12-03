/**
 * Batch 106: photos are shareable everywhere with no switch, video sharing
 * takes the retired photo switch's place (off by default until a facility
 * turns it on), and the chat tabs stop overflowing phones. The automatic
 * subject groups this batch shipped were retired by batch 146: TOS now owns
 * subject channels, so those asserts check the machinery is gone.
 * are shareable everywhere with no switch, video sharing takes the retired
 * photo switch's place (off by default until a facility turns it on), and
 * the chat tabs stop overflowing phones: Personal, Groups and Channels share
 * the full width while Settings and Reports sit beside the heading as icons.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');
const server = read('src/server/chatRoutes.ts');
const types = read('src/types.ts');
const manager = read('src/components/communications/ChatManager.tsx');
const chatTab = read('src/components/student-portal/tabs/ChatTab.tsx');
const appCtx = read('src/context/AppContext.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// Defaults: subject groups on, photos unconditional, videos off.
ok('defaults: autoSubjectGroups retired (batch 146)', !/autoSubjectGroups/.test(server));
ok('defaults: videosAllowed off', /videosAllowed: false,/.test(server));
ok('defaults: no photosAllowed default left', !/^\s*photosAllowed:/.test(server));

// The one-time migration flips every facility that still stores the old
// photosAllowed field: groups on, videos off, the retired field deleted.
ok('migration watches for the old field', /'photosAllowed' in raw/.test(server));
ok('migration sets videos off and clears the old field', /videosAllowed: false, photosAllowed: FieldValue\.delete\(\)/.test(server));
ok('migration clears the field from the raw object', /delete raw\.photosAllowed;/.test(server));
ok('normalisation reads videosAllowed', /s\.videosAllowed = raw\.videosAllowed === true;/.test(server));
ok('normalisation carries the seed marker (retired by batch 146)', !/subjectGroupsSeededAt/.test(server));

// Photos: no setting gates them anywhere any more.
ok('no photo gate on posts', !/photosAllowed && typeof body\.photoUrl/.test(server));
ok('no photo gate on forwards', !/centreChat\.photosAllowed && typeof v\.photoUrl/.test(server));
ok('no photo gate on uploads', !/turned photo sharing off/.test(server));
ok('photosAllowed only survives inside the migration', (server.match(/photosAllowed/g) || []).length === 4);

// Video: the one media a facility gates.
ok('video gate on the student post', (server.match(/turned video sharing off/g) || []).length === 2);
ok('video gate checks the kind and the URL', /fileKind === 'video' \|\| VIDEO_URL_RE\.test\(fileUrl\)/.test(server));

// Responses hand the video switch to the apps.
ok('student list carries videosAllowed', /videosAllowed: centreChat\.videosAllowed,/.test(server));
ok('student room carries videosAllowed', /videosAllowed: ctx\.isTosChannel \? false : ctx\.centreChat\.videosAllowed,/.test(server));
ok('staff room carries videosAllowed', /videosAllowed: isChannel \? false : ctx\.centreChat\.videosAllowed,/.test(server));

// The per-facility auto subject groups were retired by batch 146: TOS owns
// subject channels now (one per unique subject across the exam registry).
ok('per-facility subject-group helper is gone', !/ensureSubjectGroups/.test(server));
ok('subject-group endpoint is gone', !/api\/centre\/chat\/subject-group/.test(server));
ok('bootstrap no longer seeds subject groups', !/subjectGroupsSeededAt/.test(server));
ok('TOS subject-channel helper exists', /export async function ensureSubjectChannelsForExam\(/.test(server));
ok('subject channels dedupe by name', /bySubject\.get\(name\.toUpperCase\(\)\)/.test(server));
ok('subject channels carry their exam list', /examTypes: \[examKey\]/.test(server));
ok('registry preview is a dry run', /app\.get\('\/api\/tos\/chat\/subject-channels\/preview'/.test(server));
ok('registry backfill runs behind the console', /app\.post\('\/api\/tos\/chat\/subject-channels\/backfill'/.test(server));
ok('old subject groups can be previewed', /app\.get\('\/api\/tos\/chat\/subject-groups\/preview'/.test(server));
ok('old subject groups delete behind DELETE', /confirm \|\| ''\) !== 'DELETE'/.test(server));

// Types match the server.
ok('types: videosAllowed typed', /videosAllowed: boolean;/.test(types));
ok('types: photosAllowed gone', !/photosAllowed/.test(types));
ok('types: seed marker retired', !/subjectGroupsSeededAt/.test(types));

// Admin chat screen.
ok('settings toggle is now the video one', /label="Students can share videos"/.test(manager));
ok('retired photos toggle gone', !/Students can share photos/.test(manager));
ok('no photosAllowed left in the chat screen', !/photosAllowed/.test(manager));
ok('photo option always offered', !/\{photosAllowed && \(\n\s*<button onClick=\{\(\) => fileRef/.test(manager));
ok('video option waits for the switch', /\{videosAllowed && \(\n\s*<button onClick=\{\(\) => videoRef/.test(manager));
ok('tabs carry only the three chats', !/id: 'settings' as const/.test(manager) && !/id: 'reports' as const/.test(manager));
ok('settings is an icon beside the heading', /aria-label="Settings"/.test(manager));
ok('reports is a flag icon beside it', /aria-label="Reports"/.test(manager));
ok('chat tabs stretch full width', /flex-1 justify-center px-2 py-2/.test(manager));
ok('reports badge rides the flag icon', /absolute -top-1 -right-1/.test(manager));

// Student chat screen.
ok('student overview type renamed', !/photosAllowed/.test(chatTab));
ok('student room receives the video switch', /videosAllowed=\{overview\?\.videosAllowed \?\? false\}/.test(chatTab));
ok('student video option waits for the switch', /\{videosAllowed && \(\n\s*<button onClick=\{\(\) => videoRef/.test(chatTab));

// Subject creation no longer pings the chat server for its group (batch 146).
ok('addSubject no longer pings the subject-group sync', !/subject-group/.test(appCtx));

console.log(`batch 106: ${passed} checks pass`);
