import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getSiteFinds } from './experienceFindsController.js';
import { getExperienceTreasures } from './experienceTreasureController.js';
import { findsOnViewCountSql } from './siteFinds.js';

/**
 * The count a region's list carries on a site's row and the site's own list
 * of finds are one answer (#907), executed against PostgreSQL: the two reads
 * are composed from the same fragments, and only the real planner can say the
 * composition means what each read means on its own.
 *
 * The fixture is a made-up dig and two made-up museums: one a reader may be
 * sent to, one still waiting for a curator. Five works name a place they were
 * found, and exactly one of them is a find of the dig on view — the others are
 * held only by the unread museum, placed by a link the source no longer
 * makes, not yet passed themselves, or found at another dig. Deleted before
 * and after.
 */

const DIG = 9560;
const SHOWN = 9561;
const UNREAD = 9562;
const DIG_QID = 'Q9560001';
const WORKS = {
  onView: 'Q9560-bronze-mask',
  onlyUnread: 'Q9560-gold-cup',
  linkGone: 'Q9560-clay-tablet',
  workUnread: 'Q9560-stone-seal',
  elsewhere: 'Q9560-silver-bowl',
  // No place of discovery on its item: on the dig's card only by a link (#2242).
  relief: 'Q9560-ceiling-relief',
} as const;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[DIG, SHOWN, UNREAD]]);
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [Object.values(WORKS)]);
}

/** A place of the Archaeology kind: the dig, or a museum, read or not. */
async function place(id: number, type: string, state: string): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(22.75, 37.73), 4326))`,
    [id, `Place ${id}`],
  );
  // The type within the kind is the membership's (ADR-0084).
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, admission, curation_state)
     VALUES ($1, 5, 5, $4, $3, 'admitted', $2)`,
    [id, state, type, id === DIG ? DIG_QID : `Q${id}001`],
  );
}

/**
 * A work found at `findSpot`, its find spot's item (none where null), held by each venue of `links` —
 * a missing date says the source stopped placing it.
 */
async function work(
  externalId: string, findSpot: string | null, state: string, links: [number, string | null][],
): Promise<number> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type, curation_state, found_at_item, found_at_label)
     VALUES ($1, $1, 'artifact', $2, $3, $3)
     RETURNING id`,
    [externalId, state, findSpot],
  );
  for (const [venue, missingSince] of links) {
    await pool.query(
      `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state, missing_since)
       VALUES ($1, $2, 'verified', $3)`,
      [venue, row.rows[0].id, missingSince],
    );
  }
  return row.rows[0].id;
}

/** The relief, held by the museum a reader may go to, with its link to the dig in `state`. */
async function relief(state: 'proposed' | 'confirmed' | 'refused'): Promise<number> {
  const id = await work(WORKS.relief, null, 'verified', [[SHOWN, null]]);
  await pool.query(
    `INSERT INTO find_site_links (treasure_id, site_id, state, origin, distance_m)
     VALUES ($1, $2, $3, 'coordinate', 0)`,
    [id, DIG, state],
  );
  return id;
}

beforeEach(async () => {
  await clear();
  await place(DIG, 'site', 'verified');
  await place(SHOWN, 'museum', 'verified');
  await place(UNREAD, 'museum', 'pending');
  await work(WORKS.onView, DIG_QID, 'verified', [[SHOWN, null], [UNREAD, null]]);
  await work(WORKS.onlyUnread, DIG_QID, 'verified', [[UNREAD, null]]);
  await work(WORKS.linkGone, DIG_QID, 'verified', [[SHOWN, '2026-09-01']]);
  await work(WORKS.workUnread, DIG_QID, 'pending', [[SHOWN, null]]);
  await work(WORKS.elsewhere, 'Q9560003', 'verified', [[SHOWN, null]]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

/** The count a region's list would carry on this row. */
async function countOn(id: number): Promise<number> {
  const row = await pool.query<{ n: number }>(
    `SELECT ${findsOnViewCountSql('e')} AS n FROM experiences e WHERE e.id = $1`, [id],
  );
  return row.rows[0].n;
}

describe('the finds on view of a site', () => {
  it('lists and counts the one find a reader can go and see, and no other', async () => {
    const list = await getSiteFinds({ params: { id: DIG } });

    expect(list.finds.map((find) => find.external_id)).toEqual([WORKS.onView]);
    // Shown at the museum a reader may be sent to, never at the unread one.
    expect(list.finds[0].shown_at.map((venue) => venue.id)).toEqual([SHOWN]);
    expect(await countOn(DIG)).toBe(list.total);
  });

  it('says the shape of a find\'s picture where it is known, on the site\'s page and the museum\'s (#3689)', async () => {
    const [url, unread] = ['mask', 'cup'].map((name) => `http://commons.wikimedia.org/wiki/Special:FilePath/Q9560-${name}.jpg`);
    await pool.query('INSERT INTO picture_shapes (image_url, width, height) VALUES ($1, 600, 800) ON CONFLICT DO NOTHING', [url]);
    await pool.query('UPDATE treasures SET image_url = $2 WHERE external_id = $1', [WORKS.onView, url]);
    await pool.query('UPDATE treasures SET image_url = $2 WHERE external_id = $1', [WORKS.elsewhere, unread]);
    try {
      expect((await getSiteFinds({ params: { id: DIG } })).finds[0].image_shape).toBe(0.75);
      const held = (await getExperienceTreasures({ params: { id: SHOWN }, caller: undefined })).treasures;
      expect(held.find((work) => work.external_id === WORKS.onView)?.image_shape).toBe(0.75);
      expect(held.find((work) => work.external_id === WORKS.elsewhere)).not.toHaveProperty('image_shape');
    } finally {
      await pool.query('DELETE FROM picture_shapes WHERE image_url = $1', [url]);
    }
  });

  it('stays one answer when the museum a reader could go to no longer stands', async () => {
    await pool.query(`INSERT INTO place_periods (experience_id, says, ordinal, ended, source_id, decided_at) VALUES ($1, 'stood', 1, true, 11, NOW())`, [SHOWN]);

    const list = await getSiteFinds({ params: { id: DIG } });
    expect(list.total).toBe(0);
    expect(await countOn(DIG)).toBe(0);
  });

  it('lists and counts the finds of a site that no longer stands, which are still on view', async () => {
    // A dig flooded by a dam: gone, and shown to a reader who asks for what is
    // gone, while what was found there is in a museum a traveller can visit.
    await pool.query(`INSERT INTO place_periods (experience_id, says, ordinal, ended, source_id, decided_at) VALUES ($1, 'stood', 1, true, 11, NOW())`, [DIG]);

    const list = await getSiteFinds({ params: { id: DIG } });
    expect(list.total).toBe(1);
    expect(await countOn(DIG)).toBe(list.total);
  });

  it('lists no finds where the site\'s Archaeology membership is refused, though another kind shows the place', async () => {
    // A merged place (ADR-0084): the dig is also a place of worship, and the
    // Archaeology rule has turned the site down. The place is still on show,
    // through its other kind, but it is no site a reader is sent to for finds.
    await pool.query(
      `UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND kind_id = 5`, [DIG],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state)
       VALUES ($1, 4, 4, 'Q9560002', 'temple', 'auto')`,
      [DIG],
    );

    const list = await getSiteFinds({ params: { id: DIG } });
    expect(list.total).toBe(0);
    expect(await countOn(DIG)).toBe(0);
  });

  it('says the find from the dig\'s own item was dug up there', async () => {
    const list = await getSiteFinds({ params: { id: DIG } });
    expect(list.finds.map((find) => find.relation)).toEqual(['dug_up']);
  });

  it('lists and counts a find a curator confirmed comes from the site, as from this site', async () => {
    await relief('confirmed');

    const list = await getSiteFinds({ params: { id: DIG } });
    expect(Object.fromEntries(list.finds.map((find) => [find.external_id, find.relation])))
      .toEqual({ [WORKS.onView]: 'dug_up', [WORKS.relief]: 'from_site' });
    expect(await countOn(DIG)).toBe(list.total);
  });

  it('lists a linked find no more once its own item names a find spot', async () => {
    const id = await relief('confirmed');
    await pool.query(
      `UPDATE treasures SET found_at_item = 'Q9560003', found_at_label = 'Another dig' WHERE id = $1`,
      [id],
    );
    expect((await getSiteFinds({ params: { id: DIG } })).finds.map((find) => find.external_id)).toEqual([WORKS.onView]);
    expect(await countOn(DIG)).toBe(1);
  });

  it('lists no find whose link is only proposed, or refused', async () => {
    const id = await relief('proposed');
    expect((await getSiteFinds({ params: { id: DIG } })).finds.map((find) => find.external_id))
      .toEqual([WORKS.onView]);

    await pool.query(`UPDATE find_site_links SET state = 'refused' WHERE treasure_id = $1`, [id]);
    expect((await getSiteFinds({ params: { id: DIG } })).finds.map((find) => find.external_id))
      .toEqual([WORKS.onView]);
    expect(await countOn(DIG)).toBe(1);
  });

  it('names the site on the find\'s row in its museum once the link is confirmed', async () => {
    const reliefId = await relief('proposed');
    const before = await getExperienceTreasures({ params: { id: SHOWN }, caller: undefined });
    expect(before.treasures.find((row) => row.external_id === WORKS.relief)?.from_site).toBeNull();

    await pool.query(`UPDATE find_site_links SET state = 'confirmed' WHERE treasure_id = $1`, [reliefId]);
    const after = await getExperienceTreasures({ params: { id: SHOWN }, caller: undefined });
    expect(after.treasures.find((row) => row.external_id === WORKS.relief)?.from_site)
      .toMatchObject({ id: DIG, name: `Place ${DIG}` });
  });

  it('counts nothing on a row that is not a site', async () => {
    expect(await countOn(SHOWN)).toBe(0);
  });
});
