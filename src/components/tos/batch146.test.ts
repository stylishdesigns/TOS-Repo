/**
 * Batch 146: TOS-owned subject channels. The per-facility auto subject
 * groups are retired; TOS creates ONE channel per unique subject name
 * across the exam registry (the channel carries its exam list), students
 * meet only the subjects they are enrolled in behind a Subjects/General
 * toggle on the Channels screen, and the TOS console gets the registry
 * backfill and the old-group cleanup, both behind dry runs.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');
const server = read('src/server/chatRoutes.ts');
const ext = read('src/server/extendedRoutes.ts');
const types = read('src/types.ts');
const chatTab = read('src/components/student-portal/tabs/ChatTab.tsx');
const tosChat = read('src/components/tos/TosChat.tsx');
const manager = read('src/components/communications/ChatManager.tsx');
const appCtx = read('src/context/AppContext.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// The old per-facility machinery is fully retired.
ok('no autoSubjectGroups left on the server', !/autoSubjectGroups/.test(server));
ok('no subjectGroupsSeededAt left on the server', !/subjectGroupsSeededAt/.test(server));
ok('facility subject-group endpoint gone', !/api\/centre\/chat\/subject-group/.test(server));
ok('ensureSubjectGroups helper gone', !/ensureSubjectGroups/.test(server));
ok('the facility settings toggle is gone', !/Create a group for each subject automatically/.test(manager));
ok('the facility settings type has no switch left', !/autoSubjectGroups/.test(manager));
ok('addSubject no longer pings the sync', !/subject-group/.test(appCtx));
ok('types carry no retired switch', !/autoSubjectGroups/.test(types) && !/subjectGroupsSeededAt/.test(types));

// One channel per unique subject, exam list on the channel.
ok('TOS subject-channel helper exported', /export async function ensureSubjectChannelsForExam\(/.test(server));
ok('names match case-insensitively', /bySubject\.get\(name\.toUpperCase\(\)\)/.test(server));
ok('an existing channel gains the exam', /patch\.examTypes = \[\.\.\.hit\.examTypes, examKey\];/.test(server));
ok('a new channel carries its exam', /examTypes: \[examKey\]/.test(server));
ok('subject channels are student-audience TOS channels', /audience: 'students' as ChannelAudience,/.test(server));
ok('registry saves create their channels (register exam)', /ensureSubjectChannelsForExam\(id, subjects\)/.test(ext));
ok('registry saves create their channels (patch exam)', /ensureSubjectChannelsForExam\(id, update\.subjects\)/.test(ext));

// Students: enrolled-subject visibility.
ok('subject channels gate on the student subjects', /const wanted = group\.subject\.trim\(\)\.toUpperCase\(\);/.test(server));
ok('plain TOS channels stay visible to everyone', /if \(group\.kind === 'tos_channel'\) \{\n    \/\/ Batch 146/.test(server));
ok('student channel fetch covers the full channel set', /where\('kind', '==', 'tos_channel'\)\.limit\(300\)/.test(server));

// Student screen: two toggles.
ok('Subjects toggle exists', />\s*Subjects\s*<\/button>/.test(chatTab));
ok('General toggle exists', />\s*General\s*<\/button>/.test(chatTab));
ok('the lists split on the channel subject', /splitLists\.channels\.filter\(\(g\) => Boolean\(g\.subject\)\)/.test(chatTab));
// Batch 152: the Subject/Channel tag is gone from the channel list.
ok('subject rows carry no Subject tag', !/g\.subject \? 'Subject' : 'Channel'/.test(chatTab));
ok('empty states speak per filter', /No subject channels yet/.test(chatTab));

// TOS console: dry-run tools.
ok('console exam dropdown browses subject channels', /aria-label="Exam programme"/.test(tosChat));
ok('registry backfill button exists', /Create from the registry/.test(tosChat));
ok('cleanup button exists', /Remove old facility subject groups/.test(tosChat));
ok('cleanup runs behind a typed confirm', /confirm: 'DELETE'/.test(tosChat));
ok('the preview runs before the create', /subject-channels\/preview/.test(tosChat) && /subject-channels\/backfill/.test(tosChat));
ok('channel list now carries subject and exams', /subject: v\?\.subject \? cleanStr\(v\.subject, 60\) : null/.test(server));

console.log(`batch 146: ${passed} checks pass`);
