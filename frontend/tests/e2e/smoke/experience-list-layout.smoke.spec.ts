import { expect, test } from '@playwright/test';

// Mirrors backend/src/db/seed/e2eFixture.ts — keep in sync.
const FIXTURE_WORLD_VIEW = 9001;
const FIXTURE_REGION_ID = 9001;
const FIXTURE_REGION = 'Testland';

/**
 * The windowed list positions every row absolutely, so a row whose height the virtualiser has not
 * learned is drawn on top of its neighbour. The place opens over the list (ADR-0314), and the list
 * under it keeps its rows and its scroll: Back lands on the tile that was left.
 */
async function worstOverlap(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-index]')].sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));
    return rows.slice(1).reduce(
      (worst, row, i) => Math.max(worst, Math.round(rows[i].getBoundingClientRect().bottom - row.getBoundingClientRect().top)), 0,
    );
  });
}

test.describe('Experience list layout @smoke', () => {
  test('no row is drawn over the next, before a place is opened and after it is closed', async ({ page }) => {
    await page.goto('/wv/' + FIXTURE_WORLD_VIEW + '/r/' + FIXTURE_REGION_ID);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(FIXTURE_REGION);
    await page.getByRole('tab', { name: /Places/ }).click();

    const place = page.locator('[data-place="9001"]');
    await expect(place).toBeVisible();
    expect(await worstOverlap(page)).toBeLessThanOrEqual(1);
    const stood = await place.boundingBox();

    await place.click();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('Testland Old Town');
    await expect(place, 'the list cannot be reached under an open place').not.toBeVisible();

    await page.getByRole('button', { name: FIXTURE_REGION, exact: true }).click();
    await expect(place).toBeFocused();
    expect(await place.boundingBox()).toEqual(stood);
    expect(await worstOverlap(page)).toBeLessThanOrEqual(1);
  });
});

/**
 * A place's row in a site's card holds its name beside its actions: an article
 * link and up to four buttons, some shown only under the pointer but always
 * holding their width. A long name wraps beside them and never runs under them
 * (#2840): "Großsiedlung Siemensstadt (Ringsiedlung)" of the Berlin Modernism
 * Housing Estates ran under its Wikipedia link at 1440 px.
 *
 * The fixture's gates have short names, so the spec gives the North Gate's row
 * that name in the page, which the layout then answers for as it would for the
 * name itself.
 */
const LONG_NAME = 'Großsiedlung Siemensstadt (Ringsiedlung)';
const FIXTURE_SITE_ID = 9006;

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`A place's row at ${viewport.width} px @smoke`, () => {
    test.use({ viewport });

    test('a long name wraps beside the row\'s actions and never runs under them', async ({ page }) => {
      await page.goto(`/wv/${FIXTURE_WORLD_VIEW}/r/${FIXTURE_REGION_ID}/e/${FIXTURE_SITE_ID}`);
      const name = page.getByRole('button', { name: /North Gate/ }).first();
      await expect(name).toBeVisible();
      await name.scrollIntoViewIfNeeded();

      const boxes = await name.evaluate((element, long) => {
        element.textContent = long;
        const row = element.closest('.MuiListItem-root');
        const actions = row?.querySelector('.MuiListItemSecondaryAction-root');
        const box = (e: Element | null | undefined) => {
          const r = e?.getBoundingClientRect();
          return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
        };
        return { name: box(element), actions: box(actions), row: box(row) };
      }, LONG_NAME);

      expect(boxes.name && boxes.actions && boxes.row, 'the row, its name and its actions are drawn').toBeTruthy();
      const { name: n, actions: a, row: r } = boxes as { [k in 'name' | 'actions' | 'row']: NonNullable<typeof boxes.name> };
      expect(n.right, 'the name ends before the actions begin').toBeLessThanOrEqual(a.left + 1);
      expect(a.right, 'the actions end inside the row').toBeLessThanOrEqual(r.right + 1);
      expect(n.bottom, 'the name stays inside its row').toBeLessThanOrEqual(r.bottom + 1);
    });
  });
}
