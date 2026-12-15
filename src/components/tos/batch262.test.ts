// Batch 262: three tutor-portal fixes from the user's feedback. (1) The
// class schedule's View Details button is smaller (tighter padding, smaller
// type). (2) The tutor settings actions (profile save, profile photo) no
// longer stack two toasts: AppContext.updateTutor gains a silent option and
// the settings screen, which raises its own confirmation, passes it. (3) The
// tutor chat settings icon is the same Settings2 sliders the student chat
// uses, not the shield-check; the admin chat settings button returns to the
// gear so the two settings entries stay distinguishable.
import { readFileSync } from 'fs';

let passed = 0;
let failed = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => {
  if (cond) { passed += 1; } else { failed += 1; fails.push(msg); }
};

const schedule = readFileSync('src/components/tutor-portal/tabs/ScheduleTab.tsx', 'utf8');
const appctx = readFileSync('src/context/AppContext.tsx', 'utf8');
const moretab = readFileSync('src/components/tutor-portal/tabs/MoreTab.tsx', 'utf8');
const chat = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');

// --- 1. The View Details button is reduced ---
ok(schedule.includes('px-3 py-1 bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] rounded-lg text-[9px] font-black uppercase tracking-wider hover:bg-orange-600 transition-colors">View Details</button>'), 'schedule: the View Details button carries the reduced sizing');
ok(!schedule.includes('px-4 py-1.5 bg-[var(--brand'), 'schedule: the old oversized View Details sizing is gone');

// --- 2. One toast per settings save ---
ok(appctx.includes('updateTutor: (id: string, tutor: Partial<Tutor>, options?: { silent?: boolean }) => void;'), 'appcontext: the updateTutor contract takes the silent option');
ok(appctx.includes('const updateTutor = async (id: string, tutorData: Partial<Tutor>, options?: { silent?: boolean }) => {'), 'appcontext: the updateTutor implementation takes the silent option');
ok(appctx.includes("if (!options?.silent) {") && appctx.includes("title: 'Tutor Profile Updated'"), 'appcontext: the updateTutor success toast is gated on silent');
ok(moretab.includes('updateTutor(tutor.id, { avatar: url }, { silent: true })'), 'moretab: the profile photo save silences the context toast');
ok(moretab.includes('bio: draftBio.trim()\n      }, { silent: true });'), 'moretab: the profile save silences the context toast');
ok(moretab.split('updateTutor(tutor.id').length - 1 === 2, 'moretab: exactly the two profile saves call updateTutor');
ok([...moretab.matchAll(/\{ silent: true \}\);/g)].length === 2, 'moretab: both updateTutor calls pass silent');
ok(moretab.includes("title: 'Profile updated'") && moretab.includes("title: 'Photo updated'"), 'moretab: its own confirmation toasts stay');

// --- 3. The chat settings icon matches the student's ---
ok(!chat.includes('ShieldCheck'), 'chatmanager: the shield-check icon is gone from the tutor chat');
const privacyBlock = chat.slice(chat.indexOf('aria-label="My chat privacy"'), chat.indexOf('aria-label="My chat privacy"') + 700);
ok(privacyBlock.includes('<Settings2 className="w-4 h-4" />'), 'chatmanager: the personal chat settings button carries the student sliders icon');
ok(chat.includes('<Settings className="w-4 h-4" />'), 'chatmanager: the admin chat settings button carries the gear');
ok(chat.split('<Settings2 className="w-4 h-4" />').length - 1 === 1, 'chatmanager: exactly one sliders button in the chat header');
ok(chat.includes('\n  Settings,\n') && chat.includes('\n  Settings2,\n') && !chat.includes('\n  ShieldCheck,\n'), 'chatmanager: the icon imports match the two buttons');

// --- guard: no newer batch in the guarded files ---
const files = [schedule, appctx, moretab, chat];
let newer = 0;
// Batch 298 adds skeleton-loader notes to ChatManager (the thread skeleton
// and the quote hand-off). Batch 328 adds the branch-switcher notes to
// AppContext, the admin TopNav and the tutor MoreTab, so the horizon now
// starts just past it.
for (const d of files) {
  if (/Batch\s*33[0-9]|Batch\s*3[4-9][0-9]|Batch\s*40[3-9]|Batch\s*4[1-9][0-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 403+ refs');

console.log(`batch262: ${passed} passed, ${failed} failed`);
if (failed) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
