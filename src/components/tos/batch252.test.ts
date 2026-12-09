// Batch 252: two fixes. (1) In the status viewer the reply row can no longer
// push the send button off the right edge of the screen: the input shrinks
// (min-w-0) and renders at 16px so phones stop zooming the page on focus,
// and the send button is pinned in place. (2) The amber "Running late" nudge
// can no longer check a student in after the facility's closing time: it
// disappears once the day is settled, and the check-in handler itself
// refuses to run after closing, however it is reached.
import { readFileSync } from 'fs';

let passed = 0, failures: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) passed++; else failures.push(msg); };

const status = readFileSync('src/components/student-portal/tabs/StatusTab.tsx', 'utf8');
const home = readFileSync('src/components/student-portal/tabs/HomeTab.tsx', 'utf8');

// ---- 1. the reply row keeps its send button on screen
ok(status.includes('className="flex-1 min-w-0 h-11 rounded-full px-4 text-base font-medium outline-none shadow-lg"'),
  'the reply input shrinks with the row and renders at 16px so phones do not zoom on focus');
ok(status.includes('className="shrink-0 px-4 h-11 rounded-full font-black text-sm active:scale-95 transition disabled:opacity-40 shadow-lg"'),
  'the reply send button is pinned instead of sliding off the right edge');
ok(status.includes('onClick={sendReply}') && status.includes('placeholder="Reply to status"'),
  'the reply row still sends and still reads as the status reply box');

// ---- 2. the reply-box contracts from batch 228/229 survive
ok(status.includes('const [replyOpen, setReplyOpen] = useState(false);'),
  'the reply box still opens through the Comment button state');
ok(status.includes("onClick={() => { setReplyOpen(true); window.setTimeout(() => replyInputRef.current?.focus(), 60); }}"),
  'Comment still opens and focuses the reply box');
ok(status.includes('onClick={() => { replyInputRef.current?.blur(); pausedRef.current = false; setReplyOpen(false); }}'),
  'closing the reply box still unpauses the status clock');

// ---- 3. the amber running-late nudge respects closing time
ok(home.includes('{openToday && isRunningLate && !beforeResumption && !afterClosing && ('),
  'the amber running-late nudge disappears once closing time has passed');
ok(home.includes('const handleClockInAction = () => {') && home.includes('if (afterClosing) return;'),
  'the check-in handler itself refuses to run after the day is settled');
ok(home.indexOf('if (afterClosing) return;') > home.indexOf('const afterClosing = !clockedInAt && isClosingTime;'),
  'the closing guard reads the same afterClosing the button disable uses');

// ---- 4. the check-in and check-out contracts survive
ok(home.includes('const afterClosing = !clockedInAt && isClosingTime;'),
  'afterClosing still means: nobody has checked in and the closing hour has passed');
ok(home.includes('disabled={!!clockedInAt || beforeResumption || afterClosing}'),
  'the Check In button is still disabled before resumption and after closing');
ok(home.includes('disabled={!clockedInAt || !!clockedOutAt || !isClosingTime}'),
  'Check Out still requires a checked-in student who has not yet checked out');
ok(home.includes(`? \`Check-in is closed for today. It opens again at \${attendanceSettings.resumptionTime} on your next class day.\``),
  'the closed-for-today line still tells the student when check-in returns');

if (failures.length === 0) { console.log(`batch252: ${passed} passed, 0 failed`); process.exit(0); }
console.log(`batch252: ${passed} passed, ${failures.length} failed`); failures.forEach((f) => console.log(`  FAIL: ${f}`)); process.exit(1);
