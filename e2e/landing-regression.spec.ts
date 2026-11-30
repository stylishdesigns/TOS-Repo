import { test, expect } from '@playwright/test';

// REGRESSION SUITE (batch 71): the landing surface's settled behaviour,
// watched in a real browser so a future change fails CI before it ships.
// The two public tests always run; the TOS-console copy test skips itself
// unless the E2E_TOS_ADMIN_* environment variables are configured.

test('the facility-type dropdown lists tutorial centre, A-level centre, then schools first', async ({ page }) => {
  await page.goto('/start');
  await page.getByRole('button', { name: 'Type of facility' }).click({ timeout: 30_000 });
  const labels = (await page.getByRole('option').allTextContents()).map((t) => t.trim());
  expect(labels.slice(0, 4)).toEqual(['Choose one', 'Tutorial centre', 'A-level centre', 'School']);
});

test('a facility landing opens on the facility splash, never the TOS splash', async ({ page }) => {
  await page.goto('/c/godzilla-581d');
  // The facility splash (logo, name, dots) paints before the landing body. The
  // neutral boot splash carries no name, so a splash showing the facility name
  // can only be the facility's own.
  const splash = page.locator('[role="status"][aria-label="Loading"]').filter({ hasText: 'Godzilla' });
  await expect(splash).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Learn. Excel. Succeed with us.' })).toBeVisible({ timeout: 30_000 });
});

test('the TOS console landing-link copy button answers with feedback', async ({ page }) => {
  test.skip(!process.env.E2E_TOS_ADMIN_EMAIL || !process.env.E2E_TOS_ADMIN_PASSWORD, 'TOS admin credentials not configured');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/#tos');
  await page.getByPlaceholder('Staff email').fill(process.env.E2E_TOS_ADMIN_EMAIL!, { timeout: 30_000 });
  await page.getByPlaceholder('Password').fill(process.env.E2E_TOS_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: /Sign in to Platform/i }).click();
  await page.getByRole('button', { name: 'Facilities', exact: true }).click({ timeout: 60_000 });
  const copy = page.locator('button[aria-label="Copy landing page link"]').first();
  await copy.click({ timeout: 30_000 });
  await expect(page.getByText('Copied!')).toBeVisible({ timeout: 5_000 });
});
