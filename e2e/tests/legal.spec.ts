/** App Store / Play requirements: public privacy, terms and support pages, linked from sign-in. */
import { expect, test } from '@playwright/test';

test('privacy, terms and support are public', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('FreeRoom Privacy Policy');
  await expect(page.getByText('Deleting your account')).toBeVisible();
  await page.goto('/terms');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('FreeRoom Terms of Use');
  await page.goto('/support');
  await expect(page.getByRole('link', { name: /@/ })).toBeVisible();
});

test('sign-in links to them', async ({ page }) => {
  await page.goto('/login');
  const legal = page.getByRole('navigation', { name: 'Legal' });
  await expect(legal.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  await expect(legal.getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/support');
});
