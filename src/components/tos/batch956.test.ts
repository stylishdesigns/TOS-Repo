// BATCH 956: three rulings land together. (1) Paid-seat days become a live
// platform setting (paidSeatDays, default 30) so TOS can shorten the length
// and watch a seat expire end to end: the config wins over each seat's stored
// daysTotal everywhere the day math runs, and new or reopened seats are
// created at the current length. (2) The fee sweep now pauses students with
// NO confirmed payment window at all, from the day after they were added (the
// onboarding day itself stays free); a submitted-but-unconfirmed payment does
// not hold the pause off, only a confirmed window does, and it rides the same
// autoLock toggle as the overdue pause. (3) Students and tutors who are
// logged out all get one message, contact the admin because the account
// needs approval, with two buttons: WhatsApp the admin and back to login. No
// try-again button anywhere on those screens.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

// 1. paidSeatDays: the setting, the default, and every place the math runs.
const defaults = readFileSync('src/server/platformDefaults.ts', 'utf8');
ok(defaults.includes('paidSeatDays: 30,'), 'STARTING_CONFIG carries paidSeatDays: 30');

const seatDays = readFileSync('src/server/seatDays.ts', 'utf8');
ok(seatDays.includes('export function paidSeatTotalFrom('), 'paidSeatTotalFrom helper exported');
ok(seatDays.includes('export async function readSeatConfig'), 'readSeatConfig exported');
ok(seatDays.includes('paidTotal !== undefined ? paidTotal : seat.daysTotal || SEAT_DAYS_PAID'), 'seatUsage honours the config total when passed');

const addSpan = seatDays.slice(seatDays.indexOf('export async function addSeatsForCentre('), seatDays.indexOf('export async function lockExpiredSeatsForCentre('));
ok(addSpan.includes('const seatPaidDays = paidSeatTotalFrom(await readSeatConfig());'), 'addSeatsForCentre reads the config length');
ok(addSpan.includes('daysTotal: seatPaidDays,'), 'new manual seats carry the config length');

const lockSpan = seatDays.slice(seatDays.indexOf('export async function lockExpiredSeatsForCentre('), seatDays.indexOf('export async function drawFreeSeatForCentre('));
ok(lockSpan.includes('seatUsage(seat, now, seatPaidDays)'), 'expiry check runs at the config length');
ok(lockSpan.includes('const total = seatPaidDays;'), 'lock copy quotes the config length');

const provSpan = seatDays.slice(seatDays.indexOf('export async function provisionSeats('), seatDays.indexOf('export async function getSeatPool('));
ok((provSpan.match(/daysTotal: seatPaidDays,/g) || []).length === 2, 'reopened and payment seats carry the config length');

const poolSpan = seatDays.slice(seatDays.indexOf('export async function getSeatPool('), seatDays.indexOf('export async function countPaidSeatsForCentre('));
ok(poolSpan.includes('seatUsage(s, now, seatPaidDays)'), 'seat pool banked-days math uses the config length');

const sweep = readFileSync('src/server/seatDaysSweep.ts', 'utf8');
ok(sweep.includes('paidSeatTotalFrom(await readSeatConfig())'), 'seat-days sweep reads the config length once per run');
ok(sweep.includes('seatUsage(seat, now, paidTotal)'), 'seat-days sweep judges expiry at the config length');
ok(sweep.includes('daysTotal: paidTotal,'), 'seat reminder copy quotes the config length');

const ts = readFileSync('src/server/tenantService.ts', 'utf8');
ok(ts.includes("readSeatConfig, paidSeatTotalFrom } from './seatDays';"), 'tenantService imports the config helpers');
const switchSpan = ts.slice(ts.indexOf('export async function setSeatSwitchService'), ts.indexOf('export async function assignStudentToSeatService'));
ok(switchSpan.includes('completed its ${seatPaidDays} days and is locked'), 'locked-seat message quotes the config length');
ok(switchSpan.includes('remaining: Math.max(0, seatPaidDays - daysUsed),'), 'switch-off remaining uses the config length');
ok((switchSpan.match(/seatUsage\([^)]*, seatPaidDays\)/g) || []).length >= 3, 'switch-service day maths use the config length');
const summaryStart = ts.indexOf('export async function getSeatsSummaryService');
const summarySpan = ts.slice(summaryStart, ts.indexOf('\nexport ', summaryStart + 10));
ok(summarySpan.includes("daysTotal: seatKind(s) === 'paid' ? seatPaidDays : Number(s.daysTotal || 30),"), 'seats panel shows the config length for paid seats');

const ext = readFileSync('src/server/extendedRoutes.ts', 'utf8');
ok(ext.includes("'paidSeatMinimum', 'paidSeatDays'"), 'platform settings endpoint accepts paidSeatDays');

const tos = readFileSync('src/components/tos/TosPortal.tsx', 'utf8');
ok(tos.includes('Days a paid seat runs'), 'TOS console Seat policy card has the length field');
ok(tos.includes('config.paidSeatDays'), 'the field binds to the platform config');

// 2. The no-record fee pause.
const fee = readFileSync('src/server/feeReminders.ts', 'utf8');
ok(fee.includes("const joinedDay = lagosDayOf((s as any).createdAt);"), 'the sweep reads each student\'s joining day');
ok(fee.includes('settings.autoLock && !due && joinedDay < today'), 'no confirmed window and past the joining day means pause');
ok(fee.includes('__lock-norecord__push'), 'the no-record pause has its own once-only push key');
ok(fee.includes('has not been recorded yet'), 'the no-record push says the payment has not been recorded');
ok(ts.includes("reason: 'no_record'"), 'the no-record stamp is distinct from the overdue stamp');
ok(fee.includes('settings.autoLock && due && Date.parse'), 'the overdue pause still needs a due date in the past');
ok(fee.includes('lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, studentName })'), 'the no-record lock passes no due date');

const lockFn = ts.slice(ts.indexOf('export async function lockStudentAccessForOverdue'), ts.indexOf('export async function releaseOverdueLock'));
ok(lockFn.includes('due?: string;'), 'the lock function accepts a missing due date');
ok(lockFn.includes("reason: 'no_record'"), 'the lock stamps no_record when no due date is given');

// 3. The unified logged-out message and its two buttons.
const sp = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
ok((sp.match(/Account needs approval/g) || []).length === 2, 'both student blocked screens carry the unified heading');
ok((sp.match(/Your account needs approval\. Please contact your facility admin to get back in\./g) || []).length === 2, 'the unified body copy is on both screens');
ok(sp.includes('https://wa.me/${adminWhatsApp}'), 'the WhatsApp button points at the facility line');
ok((sp.match(/Chat the admin on WhatsApp/g) || []).length === 2, 'the WhatsApp button is on both screens');
ok(!sp.includes("'Check again'"), 'no try-again button remains on the seat gate');
ok((sp.match(/Back to login/g) || []).length >= 2, 'both screens keep a way back to the login page');

const sl = readFileSync('src/components/student-portal/StudentLogin.tsx', 'utf8');
ok((sl.match(/Account needs approval/g) || []).length === 2, 'both login bounces carry the unified heading');
ok((sl.match(/Your account needs approval\. Please contact your facility admin to get back in\./g) || []).length === 2, 'the login bounces carry the unified body copy');
ok(sl.includes('https://wa.me/${gateWhatsapp}'), 'the login bounce offers the facility WhatsApp line');
ok(sl.includes('MessageCircle'), 'the WhatsApp icon is imported on the login screen');

console.log(`batch956: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
