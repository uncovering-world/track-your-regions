import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { pointItemSql } from '../../db/placePoints.js';
import { newComponentReport, resolveSiteComponents } from './unescoComponents.js';
import { indexWorldHeritageFacts } from './unescoWikidata.js';

/**
 * What a World Heritage run writes of a serial site's components (#1269,
 * #1270), against PostgreSQL, on two estates of Berlin Modernism Housing
 * Estates (1239) as the development catalogue held them after migration 277
 * (#2708). Weiße Stadt is `1239bis-005` on the list, and its item Q251873
 * carries `1239-005`, so the run's index resolves the reference to no item:
 * the run does not know the item, and the estate keeps its item, its
 * photograph, the photograph's credit and its subtitle. Siemensstadt's
 * `1239bis-006` resolves to its item, which states no picture any more: a
 * source said so, and the part loses the picture.
 */

const BERLIN = 9239;
const WEISSE_STADT = 'http://commons.wikimedia.org/wiki/Special:FilePath/2009-09-22-luftbild-berlin-by-RalfR-18.jpg';
const WEISSE_CREDIT = {
  author: 'Ralf Roletschek', license: 'GFDL 1.2', licenseUrl: 'http://www.gnu.org/licenses/old-licenses/fdl-1.2.html',
  detailsUrl: 'https://commons.wikimedia.org/wiki/File:2009-09-22-luftbild-berlin-by-RalfR-18.jpg',
};
const SIEMENSSTADT = 'http://commons.wikimedia.org/wiki/Special:FilePath/Ringsiedlung%20Berlin.jpg';
const SIEMENS_CREDIT = { author: 'Doris Antony', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [BERLIN]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [BERLIN]);
}

/** One estate as the run leaves it: a part of the site, its point placed by the site's membership, its record holding `item`. */
async function estate(
  membershipId: number, ref: string, name: string, item: string,
  own: { subtitle: string; picture: string; credit: object },
): Promise<void> {
  const placed = await pool.query<{ id: number }>(
    `INSERT INTO experiences (source_id, external_id, name, location, subtitle, image_url, metadata)
     SELECT s.id, $1, $2, ST_SetSRID(ST_MakePoint(13.33, 52.56), 4326), $3, $4, jsonb_build_object('imageCredit', $5::jsonb)
       FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites' RETURNING id`,
    [`part:${ref}`, name, own.subtitle, own.picture, JSON.stringify(own.credit)],
  );
  const partId = placed.rows[0].id;
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items)
     VALUES ($2, $1, 10, $3, ARRAY[$4])`,
    [BERLIN, partId, ref, item],
  );
  const point = await pool.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, external_ref, location, curation_state)
     VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint(13.33, 52.56), 4326), 'verified') RETURNING id`,
    [partId, name, ref],
  );
  await pool.query('INSERT INTO experience_location_placements (location_id, membership_id) VALUES ($1, $2)', [point.rows[0].id, membershipId]);
}

const estates = async () => (await pool.query<{
  ref: string; item: string | null; image_url: string | null; credit: unknown; subtitle: string | null;
}>(
  `SELECT el.external_ref AS ref, ${pointItemSql('el')} AS item, e.image_url, e.metadata -> 'imageCredit' AS credit, e.subtitle
     FROM experience_parts p JOIN experiences e ON e.id = p.part_id JOIN experience_locations el ON el.experience_id = e.id
    WHERE p.whole_id = $1 ORDER BY el.external_ref`, [BERLIN],
)).rows;

/** Wikidata's statements, as the run's index holds them. */
const binding = (whc: string, item: string, image: string | null, description: string) => ({
  whc: { type: 'literal', value: whc }, item: { type: 'uri', value: `http://www.wikidata.org/entity/${item}` },
  ...(image ? { image: { type: 'uri', value: image } } : {}),
  description: { type: 'literal', value: description },
});

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, '9239', 'Berlin Modernism Housing Estates', ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326)
       FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
    [BERLIN],
  );
  const membership = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9239', 'verified', NOW() FROM experience_sources s
      WHERE s.name = 'UNESCO World Heritage Sites' RETURNING id`,
    [BERLIN],
  );
  const membershipId = membership.rows[0].id;
  await estate(membershipId, '1239bis-005', 'Weiße Stadt', 'Q251873',
    { subtitle: 'neighborhood', picture: WEISSE_STADT, credit: WEISSE_CREDIT });
  await estate(membershipId, '1239bis-006', 'Großsiedlung Siemensstadt (Ringsiedlung)', 'Q641741',
    { subtitle: 'residential area', picture: SIEMENSSTADT, credit: SIEMENS_CREDIT });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

/** Run the site's component step under the World Heritage source gated or not, as the run calls it. */
async function runComponents(gated: boolean) {
  const facts = indexWorldHeritageFacts([
    binding('1239-005', 'Q251873', WEISSE_STADT, 'neighborhood'),
    binding('1239bis-006', 'Q641741', null, 'residential area in Berlin, Germany'),
  ] as never);
  const report = newComponentReport();
  const source = await pool.query<{ id: number; requires_curation: boolean }>(
    `SELECT id, requires_curation FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`,
  );
  const { id: sourceId, requires_curation: wasGated } = source.rows[0];
  await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [sourceId, gated]);
  try {
    const changed = await resolveSiteComponents(
      facts, { id_no: 1239, name_en: 'Berlin Modernism Housing Estates' },
      { locations: [{ externalRef: '1239bis-005' }, { externalRef: '1239bis-006' }] },
      BERLIN, report, { syncLogId: null, sourceId }, new Map(),
    );
    return { changed, report };
  } finally {
    await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [sourceId, wasGated]);
  }
}

describe("a World Heritage run's components, resolved to their items (#2708)", () => {
  it('proposes nothing about Weiße Stadt, whose reference resolves to no item, and holds what a source changed', async () => {
    const { changed, report } = await runComponents(true);

    // Weiße Stadt keeps everything and is asked about nothing; Siemensstadt's
    // photograph is what readers see, so its removal waits for a curator.
    expect(await estates()).toEqual([
      { ref: '1239bis-005', item: 'Q251873', image_url: WEISSE_STADT, credit: WEISSE_CREDIT, subtitle: 'neighborhood' },
      { ref: '1239bis-006', item: 'Q641741', image_url: SIEMENSSTADT, credit: SIEMENS_CREDIT, subtitle: 'residential area' },
    ]);
    expect(changed.map(entry => [entry.item.ref, entry.fields.map(field => [field.field, field.new, field.held])])).toEqual([
      ['1239bis-006', [
        ['image_url', null, true], ['metadata.imageCredit', null, true], ['subtitle', 'residential area in Berlin, Germany', true],
      ]],
    ]);
    expect(report).toMatchObject({ resolved: 1, total: 2 });
  });

  it('never empties Weiße Stadt where nothing is gated, while a source that changed an item writes its change', async () => {
    const { changed } = await runComponents(false);

    expect(await estates()).toEqual([
      { ref: '1239bis-005', item: 'Q251873', image_url: WEISSE_STADT, credit: WEISSE_CREDIT, subtitle: 'neighborhood' },
      // The item Siemensstadt resolves to states no picture: its photograph
      // goes with its credit, and the item's description is its subtitle.
      { ref: '1239bis-006', item: 'Q641741', image_url: null, credit: null, subtitle: 'residential area in Berlin, Germany' },
    ]);
    expect(changed.map(entry => entry.item.ref)).toEqual(['1239bis-006']);
  });
});
