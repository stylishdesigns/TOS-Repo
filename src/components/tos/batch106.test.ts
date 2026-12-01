/**
 * Batch 106: every subject gets its own chat group automatically (the switch
 * is on for every facility and creating a subject creates its group), photos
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
ok('defaults: autoSubjectGroups on', /autoSubjectGroups: true,/.test(server));
ok('defaults: videosAllowed off', /videosAllowed: false,/.test(server));
ok('defaults: no photosAllowed default left', !/^\s*photosAllowed:/.test(server));

// The one-time migration flips every facility that still stores the old
// photosAllowed field: groups on, videos off, the retired field deleted.
ok('migration watches for the old field', /'photosAllowed' in raw/.test(server));
ok('migration sets groups on and videos off', /autoSubjectGroups: true, videosAllowed: false, photosAllowed: FieldValue\.delete\(\)/.test(server));
ok('migration clears the field from the raw object', /delete raw\.photosAllowed;/.test(server));
ok('normalisation reads videosAllowed', /s\.videosAllowed = raw\.videosAllowed === true;/.test(server));
ok('normalisation carries the seed marker', /raw\.subjectGroupsSeededAt/.test(server));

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

// Subject groups: creation hook plus the once-per-facility backlog seed.
ok('ensureSubjectGroups helper exists', /async function ensureSubjectGroups\(/.test(server));
ok('helper matches by name before creating', /existing\.has\(name\.toUpperCase\(\)\)/.test(server));
ok('helper creates subject-kind groups', /kind: 'subject',/.test(server));
ok('subject-group endpoint exists', /app\.post\('\/api\/centre\/chat\/subject-group'/.test(server));
ok('endpoint is admin only', /await requireMembership\(caller, centreId, \['owner', 'admin'\]\);\s*\n\s*const centreChat = await getCentreChat\(centreId\);\s*\n\s*if \(!centreChat\.autoSubjectGroups\)/.test(server));
ok('endpoint skips when the switch is off', /if \(!centreChat\.autoSubjectGroups\) \{ res\.json\(\{ ok: true, created: 0, off: true \}\); return; \}/.test(server));
ok('bootstrap seeds the backlog once', /if \(centreChat\.autoSubjectGroups && !centreChat\.subjectGroupsSeededAt\)/.test(server));
ok('bootstrap marks the seed done', /subjectGroupsSeededAt: new Date\(\)\.toISOString\(\)/.test(server));

// Types match the server.
ok('types: videosAllowed typed', /videosAllowed: boolean;/.test(types));
ok('types: photosAllowed gone', !/photosAllowed/.test(types));
ok('types: seed marker typed', /subjectGroupsSeededAt\?: string \| null;/.test(types));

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

// Subject creation pings the chat server for its group.
ok('addSubject calls the sync endpoint', /\/api\/centre\/chat\/subject-group/.test(appCtx));
ok('sync carries the centre and the subject', /body: \{ centreId, subject: subjectData\.name \}/.test(appCtx));
ok('sync is best effort', /best effort: the chat bootstrap seeds anything missed/.test(appCtx));

console.log(`batch 106: ${passed} checks pass`);
