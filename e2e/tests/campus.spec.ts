/**
 * FreeRoom Global campus picker (multi-campus app). Local only, with the picker on:
 * VITE_CAMPUS_PICKER=true pnpm dev:web  (dev:api seeds UMass LIVE + "Smith College (demo)" PREVIEW)
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { login, OWNER } from '../helpers';

test.skip(!process.env.CAMPUS_PICKER, 'needs VITE_CAMPUS_PICKER=true on the web dev server');

test('first run asks for a campus, and the page is accessible', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/campus$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find your campus.');
  await expect(page.getByRole('list', { name: 'Campuses' }).getByRole('button')).toHaveCount(2);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});

test('an email finds the campus by its domain only', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => sent.push(r.url()));
  await page.goto('/campus');
  await page.getByLabel('Your university email domain or name').fill('owl@umass.edu');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('button', { name: /University of Massachusetts/ })).toBeVisible();
  expect(sent.some((u) => u.includes('owl'))).toBe(false);
});

test('a preview campus is browse-only', async ({ page }) => {
  await page.goto('/campus');
  await page.getByRole('button', { name: /Smith College/ }).click();
  await login(page, OWNER);
  await expect(page.getByRole('status').filter({ hasText: 'Browse only' })).toBeVisible();
  await page.locator('a[href^="/rooms/"]').first().click();
  await expect(page.getByRole('button', { name: /^Reserve/ })).toHaveCount(0);
});

test('an unknown campus goes to the waitlist', async ({ page }) => {
  await page.goto('/campus');
  await page.getByLabel('Your university email domain or name').fill('mtholyoke.edu');
  await page.getByRole('button', { name: 'Look up' }).click();
  await page.getByLabel('University name').fill('Mount Holyoke');
  await page.getByRole('button', { name: 'Bring FreeRoom to my campus' }).click();
  await expect(page.getByText('we’ve counted your vote')).toBeVisible();
});
