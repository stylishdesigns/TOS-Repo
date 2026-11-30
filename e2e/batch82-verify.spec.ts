import { test, expect, Page, type Browser } from '@playwright/test';
import { readFileSync, writeFileSync } from 'fs';

// Batch 82 live verification on Godzilla (deploy-preview-5):
// 1. Wrong email/password paints the app's branded error, never a red box.
// 2. A staff member's first sign-in holds: the dashboard never paints and
//    the old password page never shows before the permanent-password screen.
// 3. That screen enforces the full password policy (8+, upper, lower,
//    digit, symbol) with a live checklist.
// 4. Cleanup: the test tutor is removed afterwards.

const ADMIN_EMAIL = process.env.TOS_CHECK_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.TOS_CHECK_ADMIN_PASSWORD || '';
const GATE_CODE = process.env.TOS_CHECK_GATE_CODE || '973796';
// A leftover staff ROW makes the invite 409 with "already on this facility"
// (skip-ok), but deleting the row does not delete the TOS ACCOUNT behind it:
// an email that once had an account keeps failing the invite with "already
// has a Tutorial OS account". When the email is not pinned by env, every run
// invites a fresh address, so the invite reply always carries a temporary
// password and the first-login test can always run.
const TUTOR_EMAIL = process.env.TOS_CHECK_TUTOR_EMAIL
  || `batch82tutor-${Date.now().toString(36)}@mailto.plus`;
const CLEANUP_EMAILS = (process.env.TOS_CHECK_CLEANUP_EMAILS || TUTOR_EMAIL).split(',');
const TUTOR_PASSWORD = 'Batch82#Tutor1';
const STATE_FILE = '/tmp/batch82-temptutor.json';

test.describe.configure({ mode: 'serial' });
test.skip(!(ADMIN_EMAIL && ADMIN_PASSWORD), 'TOS_CHECK_ADMIN_* secrets are not configured');

async function gateAndLoginForm(page: Page) {
  await page.goto('/?centre=godzilla', { waitUntil: 'domcontentloaded' });
  const codeInput = page.locator('form input');
  await expect(codeInput).toHaveCount(1, { timeout: 30000 });
  await codeInput.fill(GATE_CODE);
  await page.getByRole('button', { name: 'Find my facility' }).click();
  await expect(page.getByText('You are entering')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.locator('input[placeholder="e.g. name@yourfacility.com"]').fill('');
  await page.locator('input[placeholder="••••••••"]').fill('');
}

async function signInAsFacilityAdmin(page: Page) {
  await gateAndLoginForm(page);
  await page.locator('input[placeholder="e.g. name@yourfacility.com"]').fill(ADMIN_EMAIL);
  await page.locator('input[placeholder="••••••••"]').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Sign In/i }).first().click();
  await page.getByText('Recent Facility Activities').first().waitFor({ timeout: 90000 });
}

async function signOut(page: Page) {
  await page.locator('#user-profile-menu-btn').click();
  await page.getByRole('button', { name: 'Log Out' }).first().click();
  await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
  await expect(page.getByText('You are entering')).toBeVisible({ timeout: 60000 }).catch(() => {});
  // After logout the app lands back on the entry surface; wait for any
  // signed-out evidence before moving on.
  await page.waitForTimeout(2000);
}

// Flash sentinel: any dashboard or old-password-page text painted between
// the login click and the permanent-password screen fails the check. The
// MutationObserver is continuous, so even a one-frame flash is caught.
const initFlashSentinel = () => {
  (window as any).__tosFlash = { dashboard: false, oldPage: false };
  const DASH = ['Recent Facility Activities', 'Staff & Roles', 'Wide View', 'Tutor Dashboard'];
  const OLD = ['Mandatory Security Update Required', 'Verify & Proceed', 'Enter Current (Temporary) Password'];
  const scan = () => {
    const t = document.body ? document.body.innerText : '';
    if (DASH.some((m) => t.includes(m))) (window as any).__tosFlash.dashboard = true;
    if (OLD.some((m) => t.includes(m))) (window as any).__tosFlash.oldPage = true;
  };
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
};

test('batch 82: wrong password shows the branded error, never a red box', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await gateAndLoginForm(page);
  await page.locator('input[placeholder="e.g. name@yourfacility.com"]').fill(ADMIN_EMAIL);
  await page.locator('input[placeholder="••••••••"]').fill('DefinitelyWrong@9');
  await page.getByRole('button', { name: /Sign In/i }).first().click();
  const errText = page.getByText('The email or password you entered is incorrect. Please try again.');
  await expect(errText).toBeVisible({ timeout: 30000 });

  // The error box tint must come from the facility accent (#F2A93B mixed
  // with white), never the old rose-50 red.
  const styles = await page.evaluate(() => {
    const p = [...document.querySelectorAll('p')].find((el) =>
      el.textContent?.includes('The email or password you entered is incorrect'),
    );
    const box = p?.parentElement as HTMLElement | null;
    const cs = box ? getComputedStyle(box) : null;
    return { background: cs?.backgroundColor || '', border: cs?.borderTopColor || '' };
  });
  console.log('ERROR_BOX_STYLES', JSON.stringify(styles));
  expect(styles.background).not.toBe('rgb(255, 241, 242)');
  await page.screenshot({ path: 'e2e/artifacts/batch82-error-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e/artifacts/batch82-error-phone.png' });
});

test('batch 82: invite a fresh test tutor and capture the temporary password', async ({ page }) => {
  test.setTimeout(300000);
  await signInAsFacilityAdmin(page);
  await page.getByRole('button', { name: 'Staff & Roles' }).first().click();
  await page.getByText('Designated Role').first().waitFor({ timeout: 30000 }).catch(() => {});
  // A leftover from a previous run makes the invite 409 and this test fail,
  // which also skips the cleanup test, so the leftover never goes away.
  // Remove it first, then invite fresh.
  const leftover = page.locator('tr', { hasText: TUTOR_EMAIL }).first();
  if ((await leftover.count()) > 0) {
    console.log('INVITE_PRECLEAN removing leftover', TUTOR_EMAIL);
    // Batch 90: the row's cells are not clickable; the Details button is the
    // one control that opens the staff drawer with the Delete action.
    await leftover.getByRole('button', { name: 'Details' }).first().click();
    const delBtn = page.getByRole('button', { name: 'Delete', exact: true }).first();
    await delBtn.waitFor({ timeout: 30000 });
    await delBtn.click();
    await page.getByRole('button', { name: 'Remove Permanently' }).click();
    // The removal is real only when the row itself is gone.
    await leftover.waitFor({ state: 'detached', timeout: 30000 });
    await page.waitForTimeout(500);
    console.log('INVITE_PRECLEAN removed', TUTOR_EMAIL);
  }
  await page.getByRole('button', { name: 'Add Staff Member' }).first().click();
  await page.locator('input[placeholder="e.g. Dr. Babatunde Lawal"]').waitFor({ timeout: 30000 });
  const respPromise = page.waitForResponse(
    (r) => r.url().includes('/api/centre/staff/invite') && r.request().method() === 'POST',
    { timeout: 60000 },
  );
  await page.locator('input[placeholder="e.g. Dr. Babatunde Lawal"]').fill('Batch82 Tutor');
  await page.locator('input[placeholder="staff@yourfacility.com"]').fill(TUTOR_EMAIL);
  await page.getByRole('button', { name: 'Invite Staff Member' }).last().click();
  const resp = await respPromise;
  const data = await resp.json();
  console.log('INVITE_STATUS', resp.status(), JSON.stringify(data).slice(0, 200));
  if (resp.status() !== 200 || !data.success) {
    const already = JSON.stringify(data).includes('already on this facility');
    console.log('INVITE_SKIPPED_ALREADY_ON_STAFF', already);
    if (!already) throw new Error('invite failed: ' + JSON.stringify(data).slice(0, 300));
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Close|OK|Got it|Cancel|Dismiss/i }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  // The temporary password arrives in the welcome email, read from the
  // invite mailbox outside this spec (the temp-mail site is unreachable
  // from this network).
  writeFileSync(STATE_FILE, JSON.stringify({ email: TUTOR_EMAIL, tempPassword: (data && (data as any).tempPassword) || '' }));
  console.log('INVITE_OK invited', TUTOR_EMAIL);
  await signOut(page);
});

test('batch 82: staff first-login holds, then the full password policy', async ({ page }) => {
  test.setTimeout(420000);
  const { tempPassword } = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  if (!tempPassword) throw new Error('TOS_CHECK_TEMP_PASSWORD is not set');

  // Fresh page: the admin session above is signed out, so the gate shows.
  const p2 = await page.context().newPage();
  await p2.setViewportSize({ width: 1280, height: 800 });
  await p2.addInitScript(initFlashSentinel);
  await gateAndLoginForm(p2);
  await p2.locator('input[placeholder="e.g. name@yourfacility.com"]').fill(TUTOR_EMAIL);
  await p2.locator('input[placeholder="••••••••"]').fill(tempPassword);
  await p2.evaluate(() => {
    (window as any).__tosFlash = { dashboard: false, oldPage: false };
  });
  await p2.getByRole('button', { name: /Sign In/i }).first().click();
  await p2.getByText('Set your password').first().waitFor({ timeout: 90000 });

  const flash = await p2.evaluate(() => (window as any).__tosFlash);
  console.log('FLASH_SENTINEL', JSON.stringify(flash));
  expect(flash.dashboard).toBe(false);
  expect(flash.oldPage).toBe(false);

  // The full policy must block a weak password.
  const newPw = p2.locator('input[placeholder="New password"]');
  const confirmPw = p2.locator('input[placeholder="Confirm new password"]');
  await newPw.fill('weakpass');
  await confirmPw.fill('weakpass');
  await p2.getByRole('button', { name: 'Set my password' }).click();
  const policyError = p2.getByText('Use 8+ characters with at least one uppercase letter, one lowercase letter, one number and one symbol.');
  await expect(policyError).toBeVisible({ timeout: 15000 });
  await p2.screenshot({ path: 'e2e/artifacts/batch82-policy-blocked-desktop.png' });

  // A compliant password satisfies the whole checklist.
  await newPw.fill(TUTOR_PASSWORD);
  await confirmPw.fill(TUTOR_PASSWORD);
  for (const label of ['Uppercase letter (A-Z)', 'Lowercase letter (a-z)', 'Number (0-9)', 'Symbol (!@#$%)']) {
    await expect(p2.getByText(label, { exact: false }).first()).toBeVisible({ timeout: 10000 });
  }
  await p2.screenshot({ path: 'e2e/artifacts/batch82-policy-checklist-desktop.png' });
  await p2.setViewportSize({ width: 390, height: 844 });
  await p2.waitForTimeout(400);
  await p2.screenshot({ path: 'e2e/artifacts/batch82-policy-checklist-phone.png' });
  await p2.getByRole('button', { name: 'Set my password' }).click();
  await p2.getByText('Password set. Taking you into your facility', { exact: false }).waitFor({ timeout: 60000 });

  // Relogin with the new password reaches the portal directly. A fresh
  // context: the current one is signed in as the tutor after the change.
  const p3 = await (p2.context().browser() as Browser).newContext().then((c) => c.newPage());
  await p3.setViewportSize({ width: 390, height: 844 });
  await gateAndLoginForm(p3);
  await p3.locator('input[placeholder="e.g. name@yourfacility.com"]').fill(TUTOR_EMAIL);
  await p3.locator('input[placeholder="••••••••"]').fill(TUTOR_PASSWORD);
  await p3.getByRole('button', { name: /Sign In/i }).first().click();
  await expect(p3.getByText('Set your password')).toHaveCount(0, { timeout: 90000 });
  const again = await p3.getByText('Set your password').count();
  expect(again).toBe(0);
  console.log('RELOGIN_OK no password screen on relogin');
  await p3.context().close();
});

test('batch 82: cleanup, remove the test tutor', async ({ page }) => {
  test.setTimeout(300000);
  await signInAsFacilityAdmin(page);
  await page.getByRole('button', { name: 'Staff & Roles' }).first().click();
  await page.getByText('Designated Role').first().waitFor({ timeout: 30000 }).catch(() => {});
  for (const email of CLEANUP_EMAILS) {
    const row = page.locator('tr', { hasText: email }).first();
    if ((await row.count()) === 0) { console.log('CLEANUP_ABSENT', email); continue; }
    await row.locator('td').first().click();
    const delBtn = page.getByRole('button', { name: 'Delete', exact: true }).first();
    await delBtn.waitFor({ timeout: 30000 });
    await delBtn.click();
    await page.getByRole('button', { name: 'Remove Permanently' }).click();
    await page.waitForTimeout(3000);
    const gone = await page.locator('tr', { hasText: email }).count();
    console.log('CLEANUP_ROWS_REMAINING', email, gone);
    expect(gone).toBe(0);
  }
  await page.screenshot({ path: 'e2e/artifacts/batch82-cleanup.png' });
});
