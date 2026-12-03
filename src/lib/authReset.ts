// Batch 114: auth reset helpers.
//
// firebase-js-sdk#10339: on some Android devices, once a session has lived on
// a page, Firebase Auth's persistence initialisation wedges. The NEXT
// sign-in's promise never settles (no resolve, no reject) even though the
// SDK's own REST calls return 200, and onAuthStateChanged never fires. The
// user sees an eternal sign-in spinner, and the only recovery is a fresh page
// load, exactly what "close the app and open it again" does.
//
// These helpers make that recovery automatic:
//  - signOutAndReset: every explicit sign-out ends with a page reload, so the
//    next sign-in always starts on a fresh auth initialisation.
//  - scheduleAuthReset: a belt around the sign-in chain itself. If the chain
//    is still running after the cap, reload. A wedged sign-in still reached
//    the server, so the fresh boot resumes straight into the portal.

export const AUTH_RESET_CAP_MS = 10000;
export const SIGNIN_RESET_CAP_MS = 20000;

// Sign out, then reload the page no matter how sign-out ended (resolved,
// rejected, or still hanging at the cap). Any local cleanup has already run
// by the time this is called; the reload is the exit, not an error path.
export async function signOutAndReset(
  signOutFn: () => Promise<void>,
  reload: () => void,
  capMs: number = AUTH_RESET_CAP_MS,
): Promise<void> {
  try {
    await Promise.race([
      signOutFn(),
      new Promise<void>((resolve) => setTimeout(resolve, capMs)),
    ]);
  } catch {
    // The reload below is the real exit; a failed sign-out still ends the
    // session locally before it can fail on the network call.
  }
  try { reload(); } catch { /* nothing else to do */ }
}

// Arm a page-reset timer for the sign-in chain; returns its cancel handle.
// Call the handle the moment the chain settles (success, error, or gate
// bounce) so a healthy sign-in never triggers the reload.
export function scheduleAuthReset(reload: () => void, capMs: number = SIGNIN_RESET_CAP_MS): () => void {
  const timer = setTimeout(() => {
    try { reload(); } catch { /* nothing else to do */ }
  }, capMs);
  return () => { clearTimeout(timer); };
}
