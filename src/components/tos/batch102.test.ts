// Batch 102: four fixes from the user's Tue 1 Dec follow-up report.
// 1. A chat photo opens full size: the full upload is stored (chunked) and
//    served owner-only; older photos fall back to their stored thumbnail.
// 2. The AI credit balance survives sign-out and sign-in: a fresh pool is
//    seeded only when the seat has never carried credits or a payment
//    reopened the seat, never from seat field churn or a fresh sign-in.
// 3. A running-low banner shows in the AI chat once the balance reaches the
//    threshold (default 10, TOS-console override tutorAiLowCreditsThreshold).
// 4. The Tutor AI header no longer shows the facility name; it stays "Tutor AI"
//    with the credits chip and everything else in place.
import fs from 'fs';

const read = (p: string) => fs.readFileSync(p, 'utf8');
let fails = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { console.log(`FAIL ${name}`); fails += 1; }
  else console.log(`ok ${name}`);
};

const ai = read('src/server/tutorAiRoutes.ts');
const chat = read('src/components/tutor-ai/TutorAiChat.tsx');
const seatDays = read('src/server/seatDays.ts');
const tenant = read('src/server/tenantService.ts');

// 4. Facility name gone from the AI header
check('ai header: the facility name subtitle is gone', !chat.includes('activeCentre?.name'));
check('ai header: reads Tutor AI with a constant subtitle', chat.includes('>Tutor AI</p>') && chat.includes('Your study assistant'));

// 2. Credits survive sign-in
check('credits: freshness no longer derives from seat field churn', !ai.includes('seatCreditToken'));
check('credits: fresh only when the seat was never seeded', ai.includes("!seat || !String(seat.aiCreditsSeedToken || '')"));
check('credits: every response carries the threshold', ai.includes('lowAt: credits.lowAt') && ai.split('lowAt: credits.lowAt').length >= 3);
// batch 1007 added a second payment-renewal refill site (the locked-seat
// reopen loop beside the standard reopen path), so the marker clears in two
// payment paths now.
check('credits: only a payment reopen clears the seed marker (seatDays)', seatDays.split("aiCreditsSeedToken: ''").length === 3);
check('credits: assignment and switching never clear the seed marker (tenantService)', tenant.split("aiCreditsSeedToken: ''").length === 1);
check('credits: the spend writes the seed marker back', ai.includes('aiCreditsSeedToken: AI_CREDITS_SEED_TOKEN'));

// 3. Running-low banner
check('low credits: threshold is data with a default of 10', ai.includes('tutorAiLowCreditsThreshold') && ai.includes('DEFAULT_LOW_CREDITS_AT = 10'));
check('low credits: the banner renders in the chat', chat.includes("running low on AI credits") && chat.includes('lowBanner'));
check('low credits: the banner is themed in light and dark', chat.split('lowBanner:').length >= 3);

// 1. Full-size photo view
check('photos: the full upload is stored in its own documents', ai.includes("collection('tutorAiImages')") && ai.includes('AI_IMAGE_PART_MAX_CHARS'));
check('photos: the message carries the imgId reference', ai.includes('imgId: imgId || null'));
check('photos: owner-only read-back route', ai.includes("'/api/tutor-ai/image'") && ai.includes("That photo is not yours to open."));
check('photos: pruned photos lose their full-size copy', ai.includes('deleteTutorAiImage'));
check('photos: the bubble photo is a button', chat.includes('setViewer({ imgId: m.imgId || null, thumb: m.img || null })'));
check('photos: the viewer fetches the full copy', chat.includes("/api/tutor-ai/image?id="));
check('photos: the viewer overlay is topmost', chat.includes('z-[70] bg-black/85'));

// Batch 114 addition: the reply-store transaction must complete every read
// before its first write. Firestore rejects a read that follows a write in the
// same transaction, and the seat read used to sit after the conversation
// write, so every seat-based student's reply store failed with
// "Firestore transactions require all reads to be executed before all writes"
// while tutors and admins (monthly pool) kept working.
const replyTxStart = ai.indexOf("Store the assistant's reply");
const replyTxEnd = ai.indexOf("tutorAiFailure('storeReply'");
const replyTx = ai.slice(replyTxStart, replyTxEnd);
check('reply store: the seat is read inside the reply transaction', replyTx.includes('await tx.get(seatRef)'));
check('reply store: the seat read runs before the conversation write', replyTx.indexOf('await tx.get(seatRef)') < replyTx.indexOf('tx.set(convRef'));
check('reply store: the seat charge still runs after the conversation write', replyTx.indexOf('tx.set(seatRef') > replyTx.indexOf('tx.set(convRef'));
check('reply store: the transaction reads the conversation before writing either document', replyTx.indexOf('tx.get(convRef)') < replyTx.indexOf('tx.set(convRef'));

if (fails) { console.log(`batch 102: ${fails} check(s) failed`); process.exit(1); }
console.log('batch 102: all checks pass');
