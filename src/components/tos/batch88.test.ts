// Batch 88: two user changes.
// 1. A facility's brand colour paints before anything renders: the colour is
//    remembered on the device per facility door and painted on the document
//    root at boot, so a returning visitor never sees TOS orange first.
// 2. Personal AI credits: every member spends from their OWN pool sized by
//    the facility plan (Free 50, Standard 200, Premium 500). A student spends
//    from the pool riding their seat (fresh when the seat reopens, gone with
//    an expired seat); tutors and admins get their own free monthly pool. A
//    plain message costs 1 credit, a message with a photo attached costs 5,
//    and the remaining balance rides the chat header live.

import { readFileSync } from 'fs';
const root = process.cwd();

let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failures++; };

const index = readFileSync(`${root}/index.html`, 'utf8');
check('the boot paints no remembered colour; the live lookup paints with the same var mix (batch 1036)', !index.includes("'tos:accent:'") && index.includes('color-mix(in oklab'));
check('the boot colours a facility door only, never a TOS surface', index.includes('wantFacility88') && index.includes('tosRoute88'));
check('the boot colours the ?centre= door and the facility path door', index.includes("[?&]centre=([^&]+)") && index.includes('pFacility88'));

const cache = readFileSync(`${root}/src/lib/brandCache.ts`, 'utf8');
check('the colour cache module exists with its four exports', ['doorSlug', 'cachedAccentFor', 'rememberAccent', 'applyAccentToRoot'].every((f) => cache.includes(`export function ${f}`)));
check('the cache is keyed per facility, lowercase', cache.includes("tos:accent:${String(slug).toLowerCase()}"));
check('the root paint computes the same brand vars as a facility wrapper', cache.includes("'--color-orange-500': a") && cache.includes("'--on-brand'"));

const main = readFileSync(`${root}/src/main.tsx`, 'utf8');
check('the boot never paints a remembered colour before the app renders (batch 1036: the live lookup paints)', !main.includes('applyAccentToRoot(cachedAccentFor'));
check('the boot paint comment explains why the memory is gone', main.includes('the boot no longer paints a remembered colour'));

const app = readFileSync(`${root}/src/App.tsx`, 'utf8');
check('the app remembers each door colour when the centre is known', app.includes('rememberAccent(slug, rememberedAccent)') && app.includes('applyAccentToRoot(rememberedAccent)'));

const ai = readFileSync(`${root}/src/server/tutorAiRoutes.ts`, 'utf8');
check('the old facility-wide monthly cap is gone', !ai.includes('DEFAULT_MONTHLY_CAP') && !ai.includes('tutorAiMonthlyCap'));
check('a plain message costs 1 credit, a photo message costs 5', ai.includes('const DEFAULT_COST_MESSAGE = 1') && ai.includes('const DEFAULT_COST_IMAGE = 5'));
check('the pool size falls back to 50 / 200 / 500 by plan', ai.includes('centre_free: 50') && ai.includes('standard: 200') && ai.includes('premium: 500'));
check('the real pool size comes from the facility plan', ai.includes('aiCreditsPerSeat'));
check('a student spends from their seat, staff from their monthly pool', ai.includes("kind: 'seat'") && ai.includes("kind: 'monthly'") && ai.includes("collection('centreSeats')"));
check('the seat pool rides the seat: fresh only when never seeded, survives sign-in', ai.includes('AI_CREDITS_SEED_TOKEN') && ai.includes("!seat || !String(seat.aiCreditsSeedToken || '')"));
check('an exhausted seat pool names the renewal, an exhausted staff pool names the month', ai.includes('renews with a new payment.') && ai.includes('Credits on a free seat do not renew.') && ai.includes('They refresh at the start of next month.'));
check('the pool is enforced inside the transaction', ai.includes('tx.get(seatRef)'));
check('a failed question never eats a credit', ai.indexOf("storeReply'") > ai.indexOf('aiCreditsLeft'));
check('every response carries the remaining balance for the header', (ai.match(/remaining,/g) || []).length >= 1 && ai.includes('allowance,') && ai.includes('kind: creditsKind'));

const chat = readFileSync(`${root}/src/components/tutor-ai/TutorAiChat.tsx`, 'utf8');
check('the chat header carries the live credit counter', chat.includes('Zap') && chat.includes('creditsChip') && chat.includes('{credits.remaining}'));
check('the counter reads the server on open, on send and on opening a chat', (chat.match(/setCredits\(/g) || []).length === 3);
check('the counter label says what is left', chat.includes('left') && chat.includes('1 per message, 5 with a photo attached'));

console.log(`batch 88: ${failures ? `${failures} FAILED` : 'all checks pass'}`);
if (failures) process.exit(1);
