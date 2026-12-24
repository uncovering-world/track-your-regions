import { expect, test } from '@playwright/test';

// Mirrors backend/src/db/seed/e2eFixture.ts — keep in sync.
const FIXTURE_WORLD_VIEW = 9001;
const FIXTURE_REGION_ID = 9001;
const FIXTURE_REGION = 'Testland';
// A region that holds one, and the one it holds.
const FIXTURE_PARENT = { id: 9002, name: 'Outermark', child: 'Northmark' };
const FIXTURE_KIND = { id: 1, name: 'World Heritage Sites' };

test.describe('Explore Workflows @smoke', () => {
  test('the panel of a region lists its places and goes back to its regions', async ({ page }) => {
    // The region is in the address (#644), so the spec opens it directly.
    await page.goto('/wv/' + FIXTURE_WORLD_VIEW + '/r/' + FIXTURE_PARENT.id);

    await expect(page.getByRole('heading', { level: 2 })).toHaveText(FIXTURE_PARENT.name);
    await expect(page.getByRole('button', { name: new RegExp(`^${FIXTURE_PARENT.child}`) })).toBeVisible();

    await page.getByRole('tab', { name: /Places/ }).click();

    await expect(page.getByRole('tab', { name: /Places/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'All kinds' })).toBeVisible();

    await page.getByRole('tab', { name: 'Regions' }).click();
    await expect(page.getByRole('button', { name: 'All kinds' })).not.toBeVisible();
  });

  test('a region that holds no regions opens on its places, and has no tab of regions', async ({ page }) => {
    await page.goto('/wv/' + FIXTURE_WORLD_VIEW + '/r/' + FIXTURE_REGION_ID);

    await expect(page.getByRole('heading', { level: 2 })).toHaveText(FIXTURE_REGION);
    await expect(page.getByRole('tab', { name: /Places/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: 'Regions' })).toHaveCount(0);
  });

  test('a kind chosen on the map counts the regions by it and holds in a region', async ({ page }) => {
    await page.goto('/wv/' + FIXTURE_WORLD_VIEW + '?kind=' + FIXTURE_KIND.id);

    // The row's number is read out with the kind it counts, never the source (ADR-0045 §8, #819).
    await page.getByRole('button', { name: new RegExp(`${FIXTURE_REGION}.*\\d\\s*${FIXTURE_KIND.name}`) }).click();
    await expect(page).toHaveURL(url => url.pathname === '/wv/9001/r/9001-testland' && url.search === `?kind=${FIXTURE_KIND.id}`);

    await page.getByRole('tab', { name: /Places/ }).click();
    await expect(page.getByRole('button', { name: FIXTURE_KIND.name })).toBeVisible();
  });
});
