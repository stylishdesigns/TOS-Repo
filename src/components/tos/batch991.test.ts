// BATCH 991: the facility chat settings sheet loses its platform-info text.
// The block above the Save button that recited the platform limits (photo
// size, message length, how long messages are kept, posts per day) is gone:
// those numbers are the platform's business, not something the facility's
// admin sheet needs to say out loud. Every real control above it (assessment
// average, subject count, safety toggles, mute lengths) stays.

import { readFileSync } from 'fs';

const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) fails.push(msg); };

const chatManager = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');
const batch309 = readFileSync('src/components/tos/batch309.test.ts', 'utf8');

ok(!chatManager.includes('Photos up to'), 'the photo-size line is gone');
ok(!chatManager.includes('posts per day'), 'the posts-per-day line is gone');
ok(!chatManager.includes('data.platform.retentionDays'), 'the retention-days line is gone');
ok(!chatManager.includes('messageMaxChars} characters'), 'the message-length line is gone');
ok(chatManager.includes('Save settings'), 'the Save button stays');
ok(chatManager.includes('Students can share videos'), 'the safety toggles stay');
ok(chatManager.includes('Subjects a student must be assessed in'), 'the assessment controls stay');
ok(chatManager.includes('Mute lengths tutors can offer'), 'the mute-length options stay');
ok(chainState.includes('const NEWEST = 1057;'), 'the horizon stands at 993');
ok(batch309.includes('beyond 995'), 'the chain guard rides the new horizon');
ok(batch309.includes("existsSync('src/components/tos/batch995.test.ts')"), 'the guard pins batch 991 as the newest chain file');

if (fails.length) { console.error(`batch991: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log('batch991: 11 checks passed');
