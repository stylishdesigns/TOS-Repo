// Batch 1027: the JAMB mock styles come down to two. Flexible is removed
// everywhere and One chance is renamed Sprint (the internal key stays
// one_chance so saved attempts keep working). The per-question clock moves
// out of the header to a slim pill fixed at the left edge, vertically
// centred, plain text that never takes a tap, still blinking red in its
// last fifth. Answering a question and moving on before the clock takes it
// drops a toast from the top that says how many seconds were banked, with
// warmer wording the bigger the save, and only when the question was
// actually answered; a question the clock takes never toasts.
import { readFileSync, existsSync } from 'fs';

const pass: string[] = []; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass.push(m); else fails.push(m); };
const tab = readFileSync('src/components/student-portal/tabs/StudentMockTab.tsx', 'utf8');
const timer = readFileSync('src/lib/mockTimer.ts', 'utf8');
const routes = readFileSync('src/server/studentMockRoutes.ts', 'utf8');
const mocks = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

// 1. the rename: One chance becomes Sprint, the key stays
ok(tab.includes("{ key: 'one_chance', name: 'Sprint',"), 'the picker names Sprint');
ok(!tab.includes("name: 'One chance'"), 'no One chance label is left in the phone');
ok(!routes.includes('One chance'), 'no One chance wording is left on the server');
ok(mocks.includes('Students then pick Classic or Sprint before they start.'), 'the console explains the two styles');

// 2. Flexible is gone everywhere
ok(!tab.includes("key: 'flexible'"), 'the picker has no Flexible entry');
ok(!tab.includes("'flexible'"), 'the phone type has no Flexible');
ok(timer.includes("export type PqMode = 'one_chance';"), 'the shared timer type names only one clock style');
ok(!timer.includes('flexible'), 'the shared timer carries no Flexible');
ok(!routes.includes('flexible'), 'the server carries no Flexible');
ok(routes.includes("pqModeIn === 'one_chance'"), 'the start route seeds only Sprint clocks');
ok(routes.includes("!['classic', 'one_chance'].includes(pqModeIn)"), 'the style check accepts the two styles');
ok(routes.includes("'Pick a mock style first: Classic or Sprint.'"), 'the refusal names the two styles');
ok(tab.includes("const [mockMode, setMockMode] = useState<'classic' | 'one_chance' | ''>('');"), 'the picker state carries the two styles');
ok(!tab.includes('const pqMode:'), 'the per-attempt style cast is gone; every clock attempt is Sprint');

// 3. the Sprint clock lives at the left edge, mid-screen
ok(tab.includes('fixed left-0 top-1/2 -translate-y-1/2 z-30'), 'the clock pill is fixed at the left edge, vertically centred');
ok(tab.includes('pointer-events-none select-none'), 'the clock pill never takes a tap or a selection');
ok((tab.match(/tos-pq-blink/g) || []).length === 2, 'the blink lives in the keyframes and the pill only');
ok(tab.includes('bg-rose-600 tos-pq-blink'), 'the pill still turns red in its last fifth');
ok(tab.includes("<Clock className=\"w-5 h-5\" />"), 'the header carries the single paper countdown');
ok(!tab.includes('Exam {mmss(remaining)}'), 'the header keeps the single paper countdown');
ok(tab.includes('{pq && ('), 'the pill only renders on a per-question attempt');

// 4. the banked-seconds toast
ok(tab.includes('const [sprintToast, setSprintToast] = useState<{ id: number; gained: number } | null>(null);'), 'the toast state exists');
ok(tab.includes('const gained = Math.round(leftoverMs / 1000);'), 'the toast counts the banked seconds');
ok(tab.includes('if (gained > 0 && pushView && Boolean(movedAnswer && (movedAnswer.choice || movedAnswer.text)))'), 'the toast fires only on an answered, early move-on');
ok(tab.includes("setSprintToast({ id: Date.now(), gained });"), 'the toast carries the gained seconds');
ok(tab.includes("if (gained >= half) return `Sprint star! You banked ${gained}s`;"), 'a big save earns the top wording');
ok(tab.includes("if (gained >= quarter) return `+${gained}s banked. Keep the pace`;"), 'a mid save earns the middle wording');
ok(tab.includes("return `+${gained}s saved. Take the next one faster`;"), 'a small save still encourages');
ok(tab.includes('slide-in-from-top-2'), 'the toast drops from the top');
ok(tab.includes('pointer-events-none select-none animate-in'), 'the toast never blocks taps');
ok(tab.includes('setTimeout(() => setSprintToast(null), 2600)'), 'the toast clears itself');
ok(routes.includes('advancePq(0, idxRef.current === pqRef.current!.index);') || tab.includes('if (pq.deadlineMs <= nowMs) advancePq(0, idxRef.current === pqRef.current!.index);'), 'an expiry advances with zero left, so it never toasts');

// 5. chain
ok(chainState.includes('const NEWEST = 1027;'), 'the chain horizon records batch 1027');
ok(readFileSync('src/components/tos/batch1027.test.ts', 'utf8').length > 0, 'the batch 1027 test file exists');
ok(!existsSync('src/components/tos/batch1028.test.ts'), 'no batch 1028 test file exists yet');

console.log(`batch1027: ${pass.length} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { fails.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
console.log('batch1027: checks complete');
