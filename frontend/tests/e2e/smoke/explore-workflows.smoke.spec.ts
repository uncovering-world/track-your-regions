import { expect, test } from '@playwright/test';

// Mirrors backend/src/db/seed/e2eFixture.ts — keep in sync.
const FIXTURE_WORLD_VIEW = 9001;
const FIXTURE_REGION_ID = 9001;
const FIXTURE_REGION = 'Testland';

test.describe('Explore Workflows @smoke', () => {
  test('the panel of a region lists its places and goes back to its regions', async ({ page }) => {
    // The region is in the address (#644), so the spec opens it directly.
    await page.goto('/wv/' + FIXTURE_WORLD_VIEW + '/r/' + FIXTURE_REGION_ID);

    await expect(page.getByRole('heading', { level: 2 })).toHaveText(FIXTURE_REGION);

    await page.getByRole('tab', { name: /Places/ }).click();

    await expect(page.getByRole('tab', { name: /Places/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'All kinds' })).toBeVisible();

    await page.getByRole('tab', { name: 'Regions' }).click();
    await expect(page.getByRole('button', { name: 'All kinds' })).not.toBeVisible();
  });

  test('discover mode opens a kind list from a region kind tag', async ({ page }) => {
    await page.goto('/discover/wv/' + FIXTURE_WORLD_VIEW);

    await expect(page.getByText('Select a kind in the tree')).toBeVisible();

    // The tag names the kind, never the source (ADR-0045 §8, #819).
    const kindTag = page
      .locator([
        '[aria-label*="World Heritage Sites in"]', '[aria-label*="Art Museums in"]',
        '[aria-label*="Public art in"]', '[aria-label*="Monuments & memorials in"]',
      ].join(', '))
      .first();

    await expect(kindTag).toBeVisible();
    await kindTag.click();

    await expect(page.getByRole('heading', { name: / in / })).toBeVisible();
    await expect(page.getByText(/\d+\s+experiences/)).toBeVisible();
    await expect(page.getByText('Select a kind in the tree')).not.toBeVisible();
  });
});
