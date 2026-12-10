/**
 * Batch 104: the app header (facility name, retry button, notification bell)
 * steps aside across the whole chat area — the chats/channels/status screens,
 * every open conversation and the Tutor AI screen — in both the student and
 * the tutor portal, and returns everywhere else. The bottom nav stays.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

const studentPortal = read('src/components/student-portal/StudentPortal.tsx');
const tutorPortal = read('src/components/tutor-portal/TutorPortal.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// Student portal: the header renders only when the AI screen is closed AND the
// active tab is not the chat area.
ok('student header steps aside for the whole chat tab and the AI screen',
  studentPortal.includes("{(!titoOpen && !statusScreenOpen && activeTab !== 'chat' && !hideTopBar) && ("));
ok('student AI screen still renders as its own layer when titoOpen',
  studentPortal.includes('{titoOpen && ('));

// Tutor portal: the header renders on every tab except the chat tab (status,
// personal/group chat and the Tutor AI screen all live under activeTab==='chat').
ok('tutor header steps aside for the whole chat tab',
  tutorPortal.includes("{activeTab !== 'chat' && ("));
ok('tutor chat tab still renders the mode toggle and chat manager',
  tutorPortal.includes("activeTab === 'chat' && (") &&
  tutorPortal.includes("<ChatManager onThreadOpenChange={setChatThreadOpen} onOpenStatusReply={(link) => { setStatusDeepLink({ ...link, nonce: Date.now() }); setChatMode('status'); }} />"));
ok('tutor AI screen still renders inside the chat tab when chatMode is tito',
  tutorPortal.includes("activeTab === 'chat' && chatMode === 'tito'"));

// The chat orb / bottom nav rules are untouched: the student bottom nav still
// keys on hideBottomNav/bellOpen, the tutor nav still hides for an open thread
// or the AI screen.
ok('student bottom-nav conditions unchanged',
  studentPortal.includes('!hideBottomNav && !bellOpen && (!titoOpen || chatFanOpen)'));
ok('tutor bottom-nav conditions unchanged',
  tutorPortal.includes("chatThreadOpen || chatMode === 'tito' || bellOpen"));

console.log(`batch 104: all checks pass (${passed})`);
