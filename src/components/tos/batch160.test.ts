// Batch 160: chat ticks that tell the truth, brand-coloured read ticks and
// sender names, sender avatars in groups, a personal info sheet that only
// speaks about personal chats, time (not date) under staff messages, and a
// 30-day default mute length.
import { readFileSync } from 'fs';
import { senderNameColor, readTickColor } from '../../lib/chatColors';

let pass = 0;
let fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fail++; console.error('FAIL', m); } };
const lum = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

const routes = readFileSync('src/server/chatRoutes.ts', 'utf8');
const tab = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const mgr = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const colors = readFileSync('src/lib/chatColors.ts', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')).scripts.test as string;

// 1. The colour helpers come from the facility's accent, never a fixed brand.
ok(readTickColor('') === '#FCD34D', 'read tick falls back to amber when no accent is set');
ok(readTickColor('#16A34A') === '#16A34A', 'a green accent keeps its hue on the read tick');
ok(readTickColor('#EA580C') !== '#EA580C' && lum(readTickColor('#EA580C')) > 0.6, 'an orange-family accent is lightened so the tick reads on the orange bubble');
ok(senderNameColor('') === '#EA580C', 'sender names fall back to TOS orange');
ok(senderNameColor('#16A34A') === '#16A34A', 'a mid accent keeps its hue on sender names');
ok(senderNameColor('#FDE047') !== '#FDE047' && lum(senderNameColor('#FDE047')) < 0.72, 'a very light accent is darkened so the name reads on white');
ok(colors.includes('export function senderNameColor') && colors.includes('export function readTickColor'), 'the colour helpers are exported');

// 2. The ticks tell the truth: unknown and sent stay single, delivered and
// seen are the only double ticks, and seen wears the facility colour.
ok(tab.includes("m.status === 'delivered' || m.status === 'seen' ? ("), 'the student room double-ticks only delivered and seen messages');
ok(!tab.includes("m.status === 'sent' ? ("), 'the student room no longer double-ticks unknown statuses');
ok(tab.includes("style={m.status === 'seen' ? { color: tickColor } : undefined}"), 'a seen message turns the tick to the facility colour in the student room');
ok(mgr.includes("m.status === 'delivered' || m.status === 'seen' ? <CheckCheck"), 'the staff room double-ticks only delivered and seen messages');
ok(!mgr.includes("m.status === 'sent' ? <Check"), 'the staff room no longer double-ticks unknown statuses');
ok(mgr.includes("style={m.status === 'seen' ? { color: tickColor } : undefined}"), 'a seen message turns the tick to the facility colour in the staff room');
ok(routes.includes('status: savedStatus,'), 'the saved message rides back with its real tick');
ok(routes.includes('const savedStatus = tickFor(saved.at, savedStates, caller.uid, savedOthers);'), 'the post route computes the tick server-side');

// 3. Group and channel senders carry their picture and a brand-coloured name.
ok(tab.includes('const { brandAccent, students } = useApp();'), 'the student room reads the facility accent and roster');
ok(tab.includes('senderAvatar(m.uid)'), 'student group messages show the sender picture');
ok(tab.includes("style={isPersonal ? undefined : { color: nameColor }}"), 'student sender names wear the facility colour outside personal chats');
ok(tab.includes("className={`text-[10px] font-black hover:underline ${isPersonal ? 'text-slate-500' : ''}`}"), 'personal chat names keep their old colour');
ok(mgr.includes('const { brandAccent, students } = useApp();'), 'the staff room reads the facility accent and roster');
ok(mgr.includes('senderAvatar(m.uid)'), 'staff group messages show the sender picture');
ok(mgr.includes("group.kind !== 'personal' && (\n                <span"), 'staff avatars stay out of personal chats');

// 4. The personal info sheet speaks only about personal chats.
ok(tab.includes("{isPersonal ? 'Contact info' : 'About this channel'}"), 'the sheet keeps the batch 152 title copy');
ok(!/"Everyone in this group can post\."[\s\S]{0,200}isPersonal/.test(tab) === false || tab.includes("{!isPersonal && (\n            <div className=\"space-y-1.5 text-[11px] text-slate-600 font-medium\">"), 'the group bullets render only outside personal chats');

// 5. Staff messages carry the time under the message, not the date above it.
ok(!mgr.includes('fmtDateTime(new Date(m.at)'), 'the per-message date stamp is gone from the staff room');
ok(mgr.includes('fmtClock(m.at)'), 'the staff room shows the time under each message');
ok(!mgr.includes("text-amber-300' : 'text-orange-100/70'"), 'the old in-bubble tick row is gone');

// 6. Mute defaults to 30 days for every facility.
ok(routes.includes('muteDayOptions: [1, 3, 7, 30],'), 'the default mute options include 30 days');
ok(routes.includes('if (!s.muteDayOptions.includes(30)) {'), 'facilities that saved options before 30 still get it');
ok(mgr.includes('[1, 3, 7, 30].map((d) => ('), 'the settings panel offers the 30-day chip');
ok(mgr.includes('.sort((x, y) => y - x).map'), 'the 30-day mute is the first button on a report');

// 7. The chain runs this test, and the older chain checks agree.
ok(pkg.includes('batch159.test.ts && npx tsx src/components/tos/batch160.test.ts'), 'the npm test chain runs batch 160');
ok(readFileSync('src/components/tos/batch155.test.ts', 'utf8').includes('batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts'), 'batch 155 chain check points at batch 170');
ok(readFileSync('src/components/tos/batch156.test.ts', 'utf8').includes('batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts'), 'batch 156 chain check points at batch 170');
ok(readFileSync('src/components/tos/batch159.test.ts', 'utf8').includes('batch160.test.ts'), 'batch 159 chain check points at batch 160');

console.log(`batch 160: ${pass} checks, ${fail} failed`);
process.exit(fail ? 1 : 0);
