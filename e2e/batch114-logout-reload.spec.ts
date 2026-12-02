import { test, expect } from '@playwright/test';

// Batch 114 regression: after logging out, the page reloads (a fresh boot) and
// a second sign-in reaches the portal. Before the fix the second sign-in hung
// on the form and the portal never opened (Firebase JS SDK issue #10339).
const EMAIL = process.env.E2E_QA_TUTOR_EMAIL || '';
const PASSWORD = process.env.E2E_QA_TUTOR_PASSWORD || '';
const GATE_CODE = process.env.E2E_QA_ACCESS_CODE || '957484';

async function walkToTutorLogin(page: import('@playwright/test').Page) {
  await page.goto('/#tutor/home', { waitUntil: 'domcontentloaded' });
  const codeInput = page.locator('form input');
  await expect(codeInput).toHaveCount(1, { timeout: 30_000 });
  await codeInput.fill(GATE_CODE);
  await page.getByRole('button', { name: 'Find my facility' }).click();
  await expect(page.getByText('You are entering')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const emailBox = page.locator('input[placeholder="e.g. name@yourfacility.com"]');
  await emailBox.waitFor({ state: 'visible', timeout: 30_000 });
  await emailBox.fill(EMAIL);
  await page.locator('input[placeholder="••••••••"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

test('batch 114: logout reloads and a second sign-in reaches the portal', async ({ page }) => {
  test.skip(!EMAIL || !PASSWORD, 'QA tutor credentials are not set');
  test.setTimeout(240_000);

  // 1. First sign-in reaches the tutor portal.
  await walkToTutorLogin(page);
  await expect(page.locator('#user-profile-menu-btn')).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: 'e2e/artifacts/b114-first-signin.png' });

  // 2. Mark this document, then log out from the TopNav user menu.
  await page.evaluate(() => { (window as any).__b114 = 'alive'; });
  await page.locator('#user-profile-menu-btn').click();
  await page.getByText('Log Out', { exact: true }).first().click();
  // The confirm modal from the batch 114 rework.
  await page.getByRole('button', { name: /log ?out/i }).last().click();

  // 3. The page must reload: the marker dies with the old document and the
  //    login screen comes back. On the old code the page never reloaded.
  await expect.poll(async () => page.evaluate(() => (window as any).__b114 === undefined), {
    timeout: 45_000,
    message: 'page did not reload after logout',
  }).toBe(true);
  const codeInput = page.locator('form input');
  await expect(codeInput).toHaveCount(1, { timeout: 45_000 });
  await page.screenshot({ path: 'e2e/artifacts/b114-after-logout.png' });

  // 4. Sign in again with the same account: the portal must open (no hang).
  const codeInput2 = page.locator('form input');
  await codeInput2.fill(GATE_CODE);
  await page.getByRole('button', { name: 'Find my facility' }).click();
  await expect(page.getByText('You are entering')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('input[placeholder="e.g. name@yourfacility.com"]').fill(EMAIL);
  await page.locator('input[placeholder="••••••••"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.locator('#user-profile-menu-btn')).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: 'e2e/artifacts/b114-second-signin.png' });
});
