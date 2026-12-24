import { expect, test } from '@playwright/test';

// Mirrors backend/src/db/seed/e2eFixture.ts — keep in sync.
const FIXTURE_WORLD_VIEW = 9001;

/**
 * The whole path, never a suffix: `/wv/9001` is a suffix of
 * `/discover/wv/9001`, so a suffix match would let the Map assertion pass with
 * Discover still open — the exact confusion these two assertions exist to catch.
 */
async function expectPath(page: import('@playwright/test').Page, path: string) {
  await expect(page).toHaveURL(url => new URL(url).pathname === path);
}

test.describe('Shell Navigation @smoke', () => {
  test('can switch between Map and Discover views', async ({ page }) => {
    // A bare `/` adopts a world view and names it, since only the default one
    // writes no segment and the fixture's is not the default (#644). Nothing
    // under an unnamed world view could be addressed at all, so the root gains
    // the address and the header then carries it across both views.
    await page.goto('/');
    await expectPath(page, `/wv/${FIXTURE_WORLD_VIEW}`);

    await expect(page.getByRole('heading', { level: 2, name: 'Track Your Regions' })).toBeVisible();
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Discover' }).click();
    await expectPath(page, `/discover/wv/${FIXTURE_WORLD_VIEW}`);
    await expect(page.getByText('Select a kind in the tree')).toBeVisible();

    // `exact`: a role name matches by substring, and the map's compass is labelled
    // "Drag to rotate map, click to reset north" (#849).
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await expectPath(page, `/wv/${FIXTURE_WORLD_VIEW}`);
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
