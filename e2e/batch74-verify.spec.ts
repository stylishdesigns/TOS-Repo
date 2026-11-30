import { test, expect, Page } from '@playwright/test';

// Batch 74 live verification: walks the Godzilla facility admin through the
// preview and checks the four batch-74 fixes on the real deploy.
const ADMIN_EMAIL = process.env.TOS_CHECK_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.TOS_CHECK_ADMIN_PASSWORD || '';
const GATE_CODE = process.env.TOS_CHECK_GATE_CODE || '973796';
// The Godzilla facility admin's login arrives through CI secrets
// (TOS_CHECK_ADMIN_*). Without it the sign-in could only hang, so the two
// tests skip themselves instead of timing out three times each.
test.skip(!(ADMIN_EMAIL && ADMIN_PASSWORD), 'TOS_CHECK_ADMIN_* secrets are not configured');

async function signInAsFacilityAdmin(page: Page) {
  await page.goto('/?centre=godzilla', { waitUntil: 'domcontentloaded' });
  const digits = GATE_CODE.split('');
  await page.locator('input').first().waitFor({ timeout: 30000 });
  const inputs = page.locator('input');
  for (let i = 0; i < digits.length; i++) {
    await inputs.nth(i).fill(digits[i]);
  }
  await page.getByRole('button', { name: /Find my facility|Continue/ }).click();
  await Promise.race([
    page.getByRole('button', { name: 'Log In' }).waitFor({ timeout: 20000 }),
    page.getByRole('button', { name: 'Continue' }).waitFor({ timeout: 20000 }),
  ]);
  // Confirmation screen: "You are entering <facility>" with a Continue button.
  const confirmBtn = page.getByRole('button', { name: 'Continue' });
  if (await confirmBtn.isVisible().catch(() => false)) await confirmBtn.click();
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.locator('input[placeholder="e.g. name@yourfacility.com"]').fill(ADMIN_EMAIL);
  await page.locator('input[placeholder="••••••••"]').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Sign In/i }).first().click();
  await page.getByText('Recent Facility Activities').first().waitFor({ timeout: 90000 });
}

test('batch 74: overview order + settings fixes on the live preview', async ({ page }) => {
  test.setTimeout(300000);
  await signInAsFacilityAdmin(page);

  // 1. Overview order: activities last, classes full width.
  const order = await page.evaluate(() => {
    const ids = ['dash-sec-classes', 'dash-sec-performers', 'dash-sec-programmes', 'dash-sec-activities'];
    const out: Record<string, { y: number; w: number } | null> = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      out[id] = el ? { y: el.getBoundingClientRect().y + window.scrollY, w: el.getBoundingClientRect().width } : null;
    }
    return out;
  });
  console.log('OVERVIEW_LAYOUT', JSON.stringify(order));
  expect(order['dash-sec-classes']).toBeTruthy();
  expect(order['dash-sec-activities']).toBeTruthy();
  expect(order['dash-sec-activities']!.y).toBeGreaterThan(order['dash-sec-performers']!.y);
  expect(order['dash-sec-activities']!.y).toBeGreaterThan(order['dash-sec-programmes']!.y);
  expect(order['dash-sec-classes']!.w).toBeGreaterThan(900);
  await page.screenshot({ path: 'e2e/artifacts/batch74-dashboard-desktop.png', fullPage: true });

  // 2. Settings: WhatsApp compulsory and 11 digits.
  await page.getByRole('button', { name: 'Facility Settings' }).click();
  await page.locator('label:has-text("WhatsApp number (11 digits)")').first().waitFor({ timeout: 30000 });
  const waInput = page.locator('div:has(> label:has-text("WhatsApp number (11 digits)")) input').first();
  await expect(waInput).toBeVisible();
  await expect(waInput).toHaveAttribute('inputmode', 'numeric');
  await expect(waInput).toHaveAttribute('maxlength', '11');
  await expect(waInput).toHaveAttribute('required', '');
  // Godzilla's Facility Public Email is empty and required; the browser
  // blocks the submit before the JS toast runs unless it is filled first.
  const emailInput = page.locator('div:has(> label:has-text("Facility Public Email")) input').first();
  if ((await emailInput.inputValue()).trim() === '') await emailInput.fill('alabi@mailto.plus');
  // An 10-digit entry must be refused with the 11-digit toast.
  await waInput.fill('0801234567');
  await page.getByRole('button', { name: 'Save Facility Parameters' }).click();
  await page.getByText('The WhatsApp number must be exactly 11 digits.').waitFor({ timeout: 10000 });
  // The correct 11-digit value saves.
  await waInput.fill('08012345678');
  await page.getByRole('button', { name: 'Save Facility Parameters' }).click();
  await page.getByText('Facility Settings Saved').waitFor({ timeout: 10000 });

  // 3. Address prefill: non-empty without the admin typing anything.
  const addrInput = page.locator('div:has(> label:has-text("Main Campus Physical Address")) input').first();
  const addr = await addrInput.inputValue();
  console.log('ADDRESS_PREFILL', JSON.stringify(addr));
  expect(addr.trim().length).toBeGreaterThan(0);
  await page.screenshot({ path: 'e2e/artifacts/batch74-settings-desktop.png', fullPage: true });

  // 4. Website landing settings: the two tabs sit side by side on desktop.
  await page.getByRole('button', { name: 'Website landing page' }).click();
  await page.getByRole('tab', { name: 'Template design' }).waitFor({ timeout: 30000 });
  const t1 = await page.getByRole('tab', { name: 'Template design' }).boundingBox();
  const t2 = await page.getByRole('tab', { name: 'Website enquiries' }).boundingBox();
  console.log('TABS_DESKTOP', JSON.stringify({ t1, t2 }));
  expect(t1).toBeTruthy();
  expect(t2).toBeTruthy();
  expect(Math.abs(t1!.y - t2!.y)).toBeLessThan(3);
  expect(t2!.x).toBeGreaterThan(t1!.x);
  await page.screenshot({ path: 'e2e/artifacts/batch74-tabs-desktop.png', fullPage: true });
});

test('batch 74: landing settings tabs side by side on mobile', async ({ page }) => {
  test.setTimeout(300000);
  await page.addInitScript(() => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => q === '(display-mode: standalone)'
      ? ({ matches: true, media: q, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList
      : orig(q);
    (window.navigator as Navigator & { standalone?: boolean }).standalone = true;
  });
  await signInAsFacilityAdmin(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1200);
  // On phone widths the menu is a drawer behind the hamburger.
  await page.locator('#mobile-menu-toggle-btn').click();
  await page.getByRole('button', { name: 'Facility Settings' }).click();
  await page.getByRole('button', { name: 'Website landing page' }).click();
  await page.getByRole('tab', { name: 'Template design' }).waitFor({ timeout: 30000 });
  const t1 = await page.getByRole('tab', { name: 'Template design' }).boundingBox();
  const t2 = await page.getByRole('tab', { name: 'Website enquiries' }).boundingBox();
  console.log('TABS_MOBILE', JSON.stringify({ t1, t2 }));
  expect(t1).toBeTruthy();
  expect(t2).toBeTruthy();
  expect(Math.abs(t1!.y - t2!.y)).toBeLessThan(3);
  expect(t2!.x).toBeGreaterThan(t1!.x);
  await page.screenshot({ path: 'e2e/artifacts/batch74-tabs-mobile.png', fullPage: true });
});
