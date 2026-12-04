/**
 * Store screenshots at the exact App Store / Play pixel sizes (docs/store/LISTING.md).
 * Generator, not a test: STORE_SHOTS=1, against the local dev stack with VITE_CAMPUS_PICKER=true.
 * Demo labels are switched off by serving a non-demo config.json.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test.skip(!process.env.STORE_SHOTS, 'set STORE_SHOTS=1 to regenerate store screenshots');

const SLOTS = [
  { dir: 'iphone-6.9', width: 440, height: 956, scale: 3, mobile: true },
  { dir: 'iphone-6.5', width: 428, height: 926, scale: 3, mobile: true },
  { dir: 'ipad-13', width: 1032, height: 1376, scale: 2, mobile: true },
  { dir: 'play-phone', width: 360, height: 640, scale: 3, mobile: true },
] as const;
const OUT = fileURLToPath(new URL('../../docs/store/screenshots/', import.meta.url));

async function prepare(page: Page, campus: string | null) {
  await page.route('**/config.json', (r) =>
    r.fulfill({
      json: {
        apiUrl: '/api',
        region: 'us-east-1',
        demoMode: false,
        features: { directions: true, invites: true, campusPicker: true },
      },
    }),
  );
  await page.addInitScript(
    ([c]) => {
      try {
        localStorage.setItem('freeroom.tour.v1', 'done');
        localStorage.setItem('freeroom.fox', 'off');
        if (c) localStorage.setItem('freeroom.campus', c);
        else localStorage.removeItem('freeroom.campus');
      } catch {
        /* storage blocked */
      }
    },
    [campus],
  );
}

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Dev user id').fill('faculty1');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'Search' }).first(),
  ).toBeVisible();
}

for (const s of SLOTS) {
  test.describe(s.dir, () => {
    test('screenshots', async ({ browser }) => {
      const dir = `${OUT}${s.dir}`;
      mkdirSync(dir, { recursive: true });
      const ctxOpts = {
        viewport: { width: s.width, height: s.height },
        deviceScaleFactor: s.scale,
        isMobile: s.mobile,
        hasTouch: true,
      };
      // First run (no campus yet) and a returning user (UMass picked) are separate devices.
      let page = await (await browser.newContext(ctxOpts)).newPage();
      const shot = async (name: string) => {
        await page.waitForTimeout(900);
        await page.screenshot({ path: `${dir}/${name}.png` });
      };

      await prepare(page, null);
      await page.goto('/campus');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await shot('1-find-your-campus');

      page = await (await browser.newContext(ctxOpts)).newPage();
      await prepare(page, 'umass');
      await signIn(page);
      await page.goto('/');
      await expect(page.locator('a[href^="/rooms/"]').first()).toBeVisible();
      await shot('2-free-rooms-now');

      await page.locator('a[href^="/rooms/"]').first().click();
      await expect(page.getByRole('button', { name: /^Reserve/ })).toBeVisible();
      await shot('3-room-timeline');

      await page.getByRole('button', { name: /^Reserve/ }).click();
      await page.waitForTimeout(600);
      await shot('4-hold-a-room');

      await page.goto('/me');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await shot('5-my-reservations');
    });
  });
}
