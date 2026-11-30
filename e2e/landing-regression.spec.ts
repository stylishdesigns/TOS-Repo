import { test, expect } from '@playwright/test';

// REGRESSION SUITE (batch 71): the landing surface's settled behaviour,
// watched in a real browser so a future change fails CI before it ships.
// The two public tests always run; the TOS-console copy test skips itself
// unless the E2E_TOS_ADMIN_* environment variables are configured.

test('the facility-type dropdown lists tutorial centre, A-level centre, then school', async ({ page }) => {
  test.setTimeout(120_000);
  // A direct visit to /start bounces a fresh visitor back to the landing page
  // (the signup flow only opens once the owner's details are on file), so the
  // test walks the same path a real visitor does: fill the landing's owner
  // form, then land on the facility step.
  await page.goto('/');
  const form = page.locator('form').filter({ has: page.locator('label:has-text("First name")') });
  await form.scrollIntoViewIfNeeded();
  const inputs = form.locator('input');
  await inputs.nth(0).waitFor({ timeout: 30_000 });
  await inputs.nth(0).fill('E2E');
  await inputs.nth(1).fill('Landing Check');
  await inputs.nth(2).fill('e2e.landing.check@example.com');
  await inputs.nth(3).fill('08012345678');
  // The landing form's State field is a custom dropdown: a button labelled
  // "State" that opens the option list.
  await form.getByRole('button', { name: 'State', exact: true }).click();
  await page.getByRole('option', { name: 'Lagos' }).click({ timeout: 10_000 });
  await form.getByRole('button', { name: 'Start free. No card needed.' }).click();
  // The facility step's type list is fetched, not hardcoded: wait for the
  // response before reading the options.
  await page.waitForResponse((r) => r.url().includes('facility-types'), { timeout: 30_000 });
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
