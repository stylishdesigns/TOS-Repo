import { test, expect } from '@playwright/test';
import { qaPoseAsInstalledApp, qaPortalSignin, QA_TUTOR_EMAIL, QA_TUTOR_PASSWORD } from './helpers/qa';

// Batch 114 regression: after logging out, the page reloads (a fresh boot) and
// a second sign-in reaches the portal. Before the fix the second sign-in hung
// on the form and the portal never opened (Firebase JS SDK issue #10339).
// The tutor portal only opens inside the installed app, so the suite poses as
// the installed app exactly like the sign-in helper; a plain browser meets the
// landing page instead of the gate (that was the first CI run's red: the
// landing's trial form carries exactly the four form inputs the old first
// step kept counting).
test('batch 114: logout reloads and a second sign-in reaches the portal', async ({ page }) => {
  test.skip(!QA_TUTOR_EMAIL || !QA_TUTOR_PASSWORD, 'QA tutor credentials are not set');
  test.setTimeout(240_000);
  await qaPoseAsInstalledApp(page);

  // 1. First sign-in reaches the tutor portal through the proven helper walk.
  await qaPortalSignin(page, QA_TUTOR_EMAIL, QA_TUTOR_PASSWORD);
  // Batch 993: the tutor portal is its own surface (TutorPortal) with a bottom
  // nav, not the admin shell, so the TopNav profile button never renders here.
  await expect(page.locator('nav').getByRole('button', { name: 'More' })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: 'e2e/artifacts/b114-first-signin.png' });

  // 2. Mark this document, then log out from the portal's More tab.
  await page.evaluate(() => { (window as any).__b114 = 'alive'; });
  await page.locator('nav').getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Log out' }).first().click();
  // The confirm modal from the batch 114 rework.
  await page.getByRole('button', { name: 'Log out' }).last().click();

  // 3. The page must reload: the marker dies with the old document. On the
  //    old code the page never reloaded.
  await expect.poll(async () => page.evaluate(() => (window as any).__b114 === undefined), {
    timeout: 45_000,
    message: 'page did not reload after logout',
  }).toBe(true);

  // 4. Sign in again through the same walk: the portal must open (no hang).
  await qaPortalSignin(page, QA_TUTOR_EMAIL, QA_TUTOR_PASSWORD);
  await expect(page.locator('nav').getByRole('button', { name: 'More' })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: 'e2e/artifacts/b114-after-relogin.png' });
});
