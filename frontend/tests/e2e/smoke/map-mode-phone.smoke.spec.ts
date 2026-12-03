import { expect, test, type Page } from '@playwright/test';

// Mirrors backend/src/db/seed/e2eFixture.ts — keep in sync.
const FIXTURE_WORLD_VIEW = 9001;
const FIXTURE_REGION_ID = 9001;
const FIXTURE_REGION = 'Testland';

/**
 * Map mode on a phone (#2784). At 390 px the map and the experience panel sat
 * side by side as on a laptop: the map shrank to about 190 px, the panel ran
 * off the right edge, and the page scrolled sideways. Below the phone
 * breakpoint they stack, the panel under the map at the page's width.
 *
 * What is asserted is what the reader meets: nothing on the page scrolls
 * sideways, not the document and not any box that scrolls on its own, and the
 * panel stands under the map and as wide as it.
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
  test.describe(`Map mode at ${viewport.width} px @smoke`, () => {
    test.use({ viewport, hasTouch: true });

    test('stacks the panel under the map and never scrolls sideways', async ({ page }) => {
      await page.goto('/wv/' + FIXTURE_WORLD_VIEW + '/r/' + FIXTURE_REGION_ID);
      await expect(page.getByRole('heading', { level: 2 })).toHaveText(FIXTURE_REGION);
      expect(await sidewaysScrollers(page), 'before the panel opens').toEqual([]);

      await page.getByRole('button', { name: 'Explore experiences in this region' }).click();
      await expect(page.getByText(/World Heritage Sites \(\d+\)/)).toBeVisible();
      expect(await sidewaysScrollers(page), 'with the panel open').toEqual([]);

      const map = await page.locator('.maplibregl-map').boundingBox();
      const panel = await page.locator('[data-experience-panel]').boundingBox();
      expect(map, 'the map is drawn').not.toBeNull();
      expect(panel, 'the panel is open').not.toBeNull();
      if (!map || !panel) return;
      expect(panel.y, 'the panel stands under the map').toBeGreaterThanOrEqual(map.y + map.height);
      expect(Math.abs(panel.width - map.width), 'the panel is as wide as the map').toBeLessThanOrEqual(1);
      expect(map.x + map.width, 'the map ends inside the screen').toBeLessThanOrEqual(viewport.width);
      // A usable map, not a sliver: a little under half the screen.
      expect(map.height).toBeGreaterThanOrEqual(viewport.height * 0.4);
    });
  });
}
