import { expect, test, type Page } from '@playwright/test';

// Mirrors backend/src/db/seed/e2eFixture.ts — keep in sync.
const FIXTURE_WORLD_VIEW = 9001;
const FIXTURE_REGION_ID = 9001;
const FIXTURE_REGION = 'Testland';

/**
 * The map screen on a phone (#2784): below the phone breakpoint the panel is a sheet over
 * the map at the page's width, where side by side the two ran off a 390 px screen.
 *
 * What is asserted is what the reader meets: nothing on the page scrolls
 * sideways, not the document and not any box that scrolls on its own, a good third
 * of the map stands above the sheet, and lowering the sheet uncovers the rest.
 */
async function sidewaysScrollers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const boxes = [document.scrollingElement as Element, ...document.querySelectorAll('*')].filter((el) => {
      const overflowX = getComputedStyle(el).overflowX;
      const scrolls = el === document.scrollingElement || overflowX === 'auto' || overflowX === 'scroll';
      return scrolls && el.scrollWidth > el.clientWidth + 1;
    });
    return boxes.map(el => `${el.tagName.toLowerCase()}.${el.className.toString().split(' ')[0]} ${el.scrollWidth} > ${el.clientWidth}`);
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
  test.describe(`The map screen at ${viewport.width} px @smoke`, () => {
    test.use({ viewport, hasTouch: true });

    test('lays the panel over the map as a sheet and never scrolls sideways', async ({ page }) => {
      await page.goto('/wv/' + FIXTURE_WORLD_VIEW + '/r/' + FIXTURE_REGION_ID);
      await expect(page.getByRole('heading', { level: 2 })).toHaveText(FIXTURE_REGION);
      expect(await sidewaysScrollers(page), 'with the regions listed').toEqual([]);

      await page.getByRole('tab', { name: /Places/ }).click();
      await expect(page.getByRole('button', { name: 'All kinds' })).toBeVisible();
      expect(await sidewaysScrollers(page), 'with the places listed').toEqual([]);

      const map = await page.locator('.maplibregl-map').boundingBox();
      const panel = await page.locator('[data-map-panel]').boundingBox();
      expect(map, 'the map is drawn').not.toBeNull();
      expect(panel, 'the panel is drawn').not.toBeNull();
      if (!map || !panel) return;
      expect(Math.abs(panel.width - map.width), 'the panel is as wide as the map').toBeLessThanOrEqual(1);
      expect(map.x + map.width, 'the map ends inside the screen').toBeLessThanOrEqual(viewport.width);
      // A usable map, not a sliver: a good third of the screen, its credit in it.
      expect(panel.y).toBeGreaterThanOrEqual(viewport.height * 0.33);
      const credit = page.locator('.maplibregl-ctrl-attrib');
      const above = async () => {
        const [its, sheet] = [await credit.boundingBox(), await page.locator('[data-sheet]').boundingBox()];
        return its !== null && sheet !== null && its.y + its.height <= sheet.y;
      };
      await expect.poll(above, 'the credit stands above the sheet').toBe(true);

      await page.locator('[data-sheet-grip]').press('ArrowDown');
      await expect.poll(async () => (await page.locator('[data-sheet]').boundingBox())?.y, 'the sheet is low').toBeGreaterThan(viewport.height * 0.7);
      await expect(page.getByRole('heading', { level: 2 }), 'the region is still named').toBeInViewport();
      await expect.poll(above, 'the credit stands above the low sheet').toBe(true);
    });
  });
}
