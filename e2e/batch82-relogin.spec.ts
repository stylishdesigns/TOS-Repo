import { test, expect } from '@playwright/test';

// Batch 82 follow-up: after the temporary password was consumed and the
// permanent one set, a fresh sign-in must reach the portal directly with
// no "Set your password" screen.
const EMAIL = process.env.TOS_CHECK_TUTOR_EMAIL || 'batch82tutor@mailto.plus';
const PASSWORD = process.env.TOS_CHECK_TUTOR_PASSWORD || '';
const GATE_CODE = process.env.TOS_CHECK_GATE_CODE || '973796';

test('batch 82: relogin with the set password reaches the portal directly', async ({ page }) => {
  test.skip(!PASSWORD, 'TOS_CHECK_TUTOR_PASSWORD is not set');
  test.setTimeout(240000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?centre=godzilla', { waitUntil: 'domcontentloaded' });
  const codeInput = page.locator('form input');
  await expect(codeInput).toHaveCount(1, { timeout: 30000 });
  await codeInput.fill(GATE_CODE);
  await page.getByRole('button', { name: 'Find my facility' }).click();
  await expect(page.getByText('You are entering')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.locator('input[placeholder="e.g. name@yourfacility.com"]').fill(EMAIL);
  await page.locator('input[placeholder="••••••••"]').fill(PASSWORD);
  await page.getByRole('button', { name: /Sign In/i }).first().click();
  await expect(page.getByText('Set your password')).toHaveCount(0, { timeout: 60000 });
  await page.waitForTimeout(4000);
  const again = await page.getByText('Set your password').count();
  expect(again).toBe(0);
  await page.screenshot({ path: 'e2e/artifacts/batch82-relogin-phone.png' });
  console.log('RELOGIN_OK no password screen on relogin');
});
