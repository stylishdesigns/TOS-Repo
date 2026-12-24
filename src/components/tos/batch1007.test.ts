// BATCH 1007: seat placement rework, three rulings from the user. (1) A
// returning student is drawn a PAID seat first: the banked paid seat with
// the most days left (lowest number on a tie) wins over any free seat, and
// free seats take over only when no paid seat is open (was: free first).
// (2) A payment renews the student's own expired seat: the payment restore
// reopens the locked seat they expired from at the platform's current
// paid-seat length and clears the AI marker, and activation prefers that
// seat, so a paying student lands back on their seat 6, not a free seat.
// (3) A payment the facility cannot seat is refused: recording a payment
// (admin path) or confirming a student-submitted one returns 409 with one
// message when no seat exists for the student (their own locked seat, an
// open paid seat, or a drawable free seat). Rejections and platform-staff
// records stay allowed, and the gate fails open on error.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const seatDays = readFileSync('src/server/seatDays.ts', 'utf8');
ok(seatDays.includes('return bestBanked || bestFree;'), 'draw returns a paid seat first, free seat as fallback');
ok(!seatDays.includes('return bestFree || bestBanked;'), 'the old free-first draw order is gone');
ok(seatDays.includes('BATCH 1007 (the user'), 'draw comment names the paid-first ruling');
ok(seatDays.includes('export async function findLockedSeatForStudent('), 'findLockedSeatForStudent exported');
ok(seatDays.includes("String(last.uid || '') === studentUid"), 'locked-seat finder matches the last history entry');
ok(seatDays.includes('export async function reopenExpiredSeatForStudent('), 'reopenExpiredSeatForStudent exported');
const reopenSpan = seatDays.slice(seatDays.indexOf('/** BATCH 1007: a payment renews'), seatDays.indexOf('export async function provisionSeats('));
ok(seatDays.includes("where('status', '==', 'locked')"), 'the reopen reads locked seats only');
ok(!reopenSpan.includes("status: 'locked'"), 'the reopen never re-locks a seat');
ok(reopenSpan.includes('daysTotal: seatPaidDays,'), 'the reopen renews the seat at the config length');
ok(reopenSpan.includes("aiCreditsSeedToken: '',"), 'the reopen clears the AI marker');
ok(reopenSpan.includes('batch 163 rule'), 'the reopen documents the payment-only refill rule');
ok((reopenSpan.match(/studentUid: '',/g) || []).length === 1, 'the reopen detaches the old holder');

const ts = readFileSync('src/server/tenantService.ts', 'utf8');
ok(ts.includes('preferredSeatId?: string;'), 'activation accepts a preferred seat');
const actSpan = ts.slice(ts.indexOf('async function activateStudentTransactional('), ts.indexOf('export async function activateStudentService('));
ok(actSpan.includes('if (params.preferredSeatId) {'), 'activation honours the preferred seat');
ok(actSpan.includes("String(preferred.status || '') === 'available'"), 'the preferred seat must be open to win');
const relSpan = ts.slice(ts.indexOf('export async function releaseOverdueLock('), ts.indexOf('export async function studentSeatAvailable('));
ok(relSpan.indexOf('reopenExpiredSeatForStudent(') < relSpan.indexOf('activateStudentTransactional('), 'the restore reopens the old seat before activating');
ok(relSpan.includes('preferredSeatId: reopenedSeat?.id'), 'the restore passes the reopened seat to activation');
ok(ts.includes('export async function studentSeatAvailable('), 'studentSeatAvailable exported');
const seatAvailSpan = ts.slice(ts.indexOf('export async function studentSeatAvailable('), ts.indexOf('// SEAT SWITCHES AND SEAT ASSIGNMENT'));
ok(seatAvailSpan.includes("status || '') === 'active'"), 'an already-placed student counts as seatable');
ok(seatAvailSpan.includes('findLockedSeatForStudent'), 'the student own locked seat counts as seatable');
ok(seatAvailSpan.includes('drawFreeSeatForCentre'), 'any drawable seat counts as seatable');
ok(seatAvailSpan.includes('return true;'), 'the gate fails open on error');

const ps = readFileSync('src/server/paymentService.ts', 'utf8');
ok(ps.includes('const NO_SEAT_MESSAGE ='), 'one shared refusal message');
ok(ps.includes('This payment cannot be recorded because there are no seats available in this facility. Get more seats first.'), 'the refusal names the empty pool and the remedy');
ok(ps.includes('const resolveSeatCheck'), 'the seat gate resolver exists');
ok(ps.includes('input.seatCheck ??'), 'the unit tests can inject the seat gate');
const subSpan = ps.slice(ps.indexOf('export async function submitPayment('), ps.indexOf('export async function setStudentFee('));
ok(subSpan.includes('if (isAdminCaller && !tosOverride(caller, actor) && callerCentreId) {'), 'the record gate covers admin records only');
ok(subSpan.includes('throw new PaymentError(409, NO_SEAT_MESSAGE);'), 'the record gate refuses with 409');
const decSpan = ps.slice(ps.indexOf('export async function decidePayment('), ps.length);
ok(decSpan.includes("if (action !== 'reject' && !override && studentCentreId) {"), 'the confirm gate skips rejections');
ok((ps.match(/throw new PaymentError\(409, NO_SEAT_MESSAGE\);/g) || []).length === 2, 'both payment paths carry the gate');

const chain = readFileSync('src/components/tos/chainState.test.ts', 'utf8');
ok(chain.includes('const NEWEST = 1056;'), 'chainState horizon is 1008');

console.log(`batch1007: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { fails.forEach((f) => console.log(`  FAIL: ${f}`)); process.exit(1); }
