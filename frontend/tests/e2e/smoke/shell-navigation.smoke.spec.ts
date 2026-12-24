import { expect, test } from '@playwright/test';

// Mirrors backend/src/db/seed/e2eFixture.ts — keep in sync.
const FIXTURE_WORLD_VIEW = 9001;

test.describe('Shell Navigation @smoke', () => {
  test('a bare address opens the map under the world view it adopts', async ({ page }) => {
    // Only the default world view writes no segment, and the fixture's is not the
    // default (#644), so the root gains the address.
    await page.goto('/');
    await expect(page).toHaveURL(url => url.pathname === `/wv/${FIXTURE_WORLD_VIEW}`);

    await expect(page.getByRole('heading', { level: 2, name: 'Track Your Regions' })).toBeVisible();
  });

  test('can open and close sign in dialog', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByLabel(/^Password/)).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { name: 'Sign In' })).not.toBeVisible();
  });
});
