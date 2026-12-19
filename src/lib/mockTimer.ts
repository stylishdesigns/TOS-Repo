// ---------------------------------------------------------------------------
// Batch 316: the per-question mock clock. A programme's settings may set a
// seconds-per-question value; when it does, every question carries its own
// countdown. Time left over on a question carries into the next one, so a
// fast student banks breathing room and the paper's total time never grows.
// These helpers hold the pure math so the server routes and the phone read
// the same rules; nothing here touches the network.
// ---------------------------------------------------------------------------

// The countdown blinks red once this fraction of the question's time is left.
export const PQ_BLINK_FRACTION = 0.2;

export type PqMode = 'flexible' | 'one_chance';

export interface PqState {
  index: number;        // the question the clock is on right now (0-based)
  deadlineMs: number;   // epoch ms when this question's clock runs out
  bankMs: number;       // time left on the current question
  bankTotalMs: number;  // what this question started with (the blink yardstick)
}

// A question answered early leaves the rest of its time to the next one.
export function carryBankMs(secondsMs: number, leftoverMs: number): number {
  return Math.max(0, secondsMs) + Math.max(0, leftoverMs);
}

// The state an attempt starts on: question 1 carries exactly its seconds.
export function pqStart(secondsMs: number, startMs: number): PqState {
  const bank = Math.max(0, secondsMs);
  return { index: 0, deadlineMs: startMs + bank, bankMs: bank, bankTotalMs: bank };
}

// Moving off the current question: the pointer steps forward and the next
// question opens with its own seconds plus whatever was saved.
export function pqAdvance(state: PqState, secondsMs: number, nowMs: number, leftoverMs: number): PqState {
  const bank = carryBankMs(secondsMs, leftoverMs);
  return { index: state.index + 1, deadlineMs: nowMs + bank, bankMs: bank, bankTotalMs: bank };
}

// Catch-up after a reload or a long sleep: the clock kept running. Every
// expired question spends its whole bank and the pointer moves on with a
// fresh one, until the paper runs out (expired=true means the exam is done).
export function pqCatchUp(nowMs: number, state: PqState, lastIndex: number, secondsMs: number): { state: PqState; expired: boolean } {
  let s: PqState = { ...state };
  let expired = false;
  const sec = Math.max(0, secondsMs);
  while (s.deadlineMs <= nowMs && s.index < lastIndex) {
    expired = true;
    s = { index: s.index + 1, deadlineMs: s.deadlineMs + sec, bankMs: sec, bankTotalMs: sec };
  }
  if (s.deadlineMs <= nowMs) return { state: s, expired: true };
  return { state: s, expired };
}
