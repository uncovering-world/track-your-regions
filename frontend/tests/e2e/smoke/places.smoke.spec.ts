import { expect, test } from '@playwright/test';

/**
 * A reader finds a place at its pin (ADR-0232 decision 3, #2652): a serial
 * site's card lists its places, a part opens on its own card under an address
 * that names the part's place, and a link naming no place of the site, as an
 * older link naming a stored point does, degrades to the site's card.
 */

// Mirrors backend/src/db/seed/e2eFixture.ts — keep in sync.
const FIXTURE_WORLD_VIEW = 9001;
const FIXTURE_REGION_ID = 9001;
const FIXTURE_SITE_ID = 9006;
const SITE_ADDRESS = /\/wv\/9001\/r\/9001-testland\/e\/9006-testland-walls$/;

test.describe('Places at their pins @smoke', () => {
  test("a site's part opens on its own card, under the part's place", async ({ page }) => {
    // The site's places as the card reads them, from the region's batch of
    // pins: each gate's place id, which the run gave it, so the address is
    // held to the place and not to any number.
    const read = page.waitForResponse(response =>
      new RegExp(`/api/experiences/by-region/${FIXTURE_REGION_ID}/locations(\\?|$)`).test(response.url()) && response.ok());
    await page.goto(`/wv/${FIXTURE_WORLD_VIEW}/r/${FIXTURE_REGION_ID}/e/${FIXTURE_SITE_ID}`);
    await expect(page).toHaveURL(SITE_ADDRESS);
    const { locationsByExperience } = await (await read).json() as {
      locationsByExperience: Record<string, Array<{ id: number; name: string | null }>>;
    };
    const places = locationsByExperience[String(FIXTURE_SITE_ID)] ?? [];
    const placeOf = (name: string) => places.find(place => place.name === name)?.id;
    const north = placeOf('North Gate');
    const south = placeOf('South Gate');
    expect(north).toBeDefined();
    expect(south).toBeDefined();
    expect(north).not.toBe(south);

    // The gates are places of the site, each one line of its card.
    await page.getByRole('button', { name: /North Gate/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`/e/9006-testland-walls/p/${north}-north-gate$`));

    await page.getByRole('button', { name: 'Next place' }).click();
    await expect(page).toHaveURL(new RegExp(`/e/9006-testland-walls/p/${south}-south-gate$`));
  });

  test('a link naming no place of the site opens the site, silently', async ({ page }) => {
    await page.goto(`/wv/${FIXTURE_WORLD_VIEW}/r/${FIXTURE_REGION_ID}/e/${FIXTURE_SITE_ID}/p/424242`);
    await expect(page).toHaveURL(SITE_ADDRESS);
  });
});
