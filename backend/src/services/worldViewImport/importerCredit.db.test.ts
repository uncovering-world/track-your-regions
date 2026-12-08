import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { VIEW_SOURCES } from '@tyr/shared/viewCredits';
import { pool } from '../../db/index.js';
import { importTree } from './importer.js';
import { createInitialProgress } from './types.js';

/**
 * Whose work an imported world view is (#2086, ADR-0248), against PostgreSQL:
 * the view a Wikivoyage import makes carries its contributors' credit, the
 * licence and that it adapts them; a tree from a file carries none.
 */

const NAME = 'Credit fixture (#2086)';
const tree = { name: 'World', children: [{ name: 'Hunter (credit fixture)', sourceUrl: 'https://en.wikivoyage.org/wiki/Hunter', children: [] }] };

async function clear(): Promise<void> {
  await pool.query('DELETE FROM world_views WHERE name = $1', [NAME]);
}

afterEach(clear);
afterAll(async () => {
  await clear();
  await pool.end();
});

const viewOf = async (id: number) => (await pool.query(
  'SELECT source_credit, source_licence, source_adapted FROM world_views WHERE id = $1', [id],
)).rows[0];

describe("an imported world view's credit (#2086)", () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  it("names Wikivoyage's contributors and the licence, and says the view adapts them", async () => {
    const id = await importTree(tree, NAME, createInitialProgress(), { sourceType: 'wikivoyage', credit: VIEW_SOURCES.wikivoyage });
    expect(await viewOf(id)).toEqual({ source_credit: 'Wikivoyage contributors', source_licence: 'CC BY-SA 4.0', source_adapted: true });
  });

  it('names nobody on a tree that came with no credit', async () => {
    const id = await importTree(tree, NAME, createInitialProgress());
    expect(await viewOf(id)).toEqual({ source_credit: null, source_licence: null, source_adapted: false });
  });

  it('refuses a view said to adapt a work it credits to nobody', async () => {
    const id = await importTree(tree, NAME, createInitialProgress());
    await expect(pool.query('UPDATE world_views SET source_adapted = true WHERE id = $1', [id]))
      .rejects.toThrow(/world_views_adapted_credited/);
  });
});
