/**
 * Migration 282's mend of what migration 277 left of a curator's confirmed
 * component item (#2708), executed against PostgreSQL.
 *
 * The fixture is Berlin Modernism Housing Estates (1239) as World Heritage run
 * 1094 left it on the development catalogue: a curator had confirmed the
 * estates' items, 277 emptied the claims and kept the answers, and the run
 * then took Weiße Stadt's item off its record, since Wikidata numbers it
 * `1239-005` where the list says `1239bis-005`. The migration puts the item
 * and its claim back where the answer stands; an estate whose candidate a
 * curator turned down, or nobody answered, stays without one; one whose
 * record still holds the confirmed item gains the claim alone; one a curator
 * took back and confirmed again by hand counts as confirmed. Applied twice,
 * it changes nothing the second time.
 *
 * The migration is read from the repository and run as `db:migrate` runs it,
 * without its own BEGIN and COMMIT, inside a transaction the spec rolls back:
 * the shared database is left as it was. Ids are the fixture's own.
 */
import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { pointItemClaimedSql } from './placePoints.js';
import { repoFile } from '../testSupport/repoFile.js';

const BERLIN = 9240;
const COMPONENTS_SOURCE = 10;

const MIGRATION = readFileSync(repoFile('db', 'migrations', '282-a-confirmed-part-item-is-claimed-again.sql'), 'utf8')
  .replace(/^BEGIN;$/m, '')
  .replace(/^COMMIT;$/m, '');

afterAll(async () => {
  await pool.end();
});

/**
 * One estate: a part of the site with its point and its record, the record
 * holding `item` (none where null), and the candidate a curator answered for it.
 */
async function estate(
  client: PoolClient, ref: string, name: string, item: string | null,
  candidate: { item: string; answer: 'accepted' | 'refused' | null; takenBack?: boolean },
): Promise<void> {
  const partId = (await client.query<{ id: number }>(
    `INSERT INTO experiences (source_id, external_id, name, location)
     SELECT s.id, $1, $2, ST_SetSRID(ST_MakePoint(13.33, 52.56), 4326)
       FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites' RETURNING id`,
    [`part:${ref}`, name],
  )).rows[0].id;
  await client.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items)
     VALUES ($1, $2, $3, $4, $5::text[])`,
    [partId, BERLIN, COMPONENTS_SOURCE, ref, item === null ? null : [item]],
  );
  const pointId = (await client.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, external_ref, location, curation_state)
     VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint(13.33, 52.56), 4326), 'verified') RETURNING id`,
    [partId, name, ref],
  )).rows[0].id;
  await client.query(
    `INSERT INTO experience_component_item_proposals
            (location_id, wikidata_item, item_label, distance_m, name_similarity, basis, answer, answered_at, taken_back_at)
     VALUES ($1, $2, $3, 0, 1, 'part_of', $4::varchar, CASE WHEN $4::varchar IS NULL THEN NULL ELSE NOW() END,
             CASE WHEN $5::boolean THEN NOW() - interval '1 day' END)`,
    [pointId, candidate.item, name, candidate.answer, candidate.takenBack ?? false],
  );
}

describe('migration 282 on the items curators confirmed', () => {
  it('claims Weiße Stadt’s confirmed item again, and nothing a curator did not confirm', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO experiences (id, source_id, external_id, name, location)
         SELECT $1, s.id, '9240', 'Berlin Modernism Housing Estates (fixture)', ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326)
           FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
        [BERLIN],
      );
      await estate(client, '1239bis-005', 'Weiße Stadt', null, { item: 'Q251873', answer: 'accepted' });
      await estate(client, '1239bis-003', 'Großsiedlung Britz (Hufeisensiedlung)', 'Q644490', { item: 'Q644490', answer: 'accepted' });
      await estate(client, '1239bis-002', 'Siedlung Schillerpark', null, { item: 'Q477251', answer: 'refused' });
      await estate(client, '1239bis-004', 'Wohnstadt Carl Legien', null, { item: 'Q551347', answer: null });
      // Taken back once and confirmed again by hand: the take-back mark stays on a standing confirmation.
      await estate(client, '1239bis-001', 'Gartenstadt Falkenberg', null, { item: 'Q551256', answer: 'accepted', takenBack: true });

      const records = async () => (await client.query<{ ref: string; items: string[] | null; claims: string[]; claimed: boolean }>(
        `SELECT el.external_ref AS ref, rec.wikidata_items AS items, rec.curated_fields AS claims,
                ${pointItemClaimedSql('el')} AS claimed
           FROM source_records rec
           JOIN experience_locations el ON el.experience_id = rec.experience_id
          WHERE rec.whole_id = $1 AND rec.source_id = $2 ORDER BY el.external_ref`,
        [BERLIN, COMPONENTS_SOURCE],
      )).rows;

      await client.query(MIGRATION);
      expect(await records()).toEqual([
        { ref: '1239bis-001', items: ['Q551256'], claims: ['wikidata_items'], claimed: true },
        { ref: '1239bis-002', items: null, claims: [], claimed: false },
        { ref: '1239bis-003', items: ['Q644490'], claims: ['wikidata_items'], claimed: true },
        { ref: '1239bis-004', items: null, claims: [], claimed: false },
        { ref: '1239bis-005', items: ['Q251873'], claims: ['wikidata_items'], claimed: true },
      ]);

      // A second pass writes nothing: the records it would stamp keep an old stamp.
      await client.query(`UPDATE source_records SET updated_at = '2000-01-01' WHERE whole_id = $1`, [BERLIN]);
      await client.query(MIGRATION);
      expect((await client.query<{ touched: number }>(
        `SELECT count(*)::int AS touched FROM source_records WHERE whole_id = $1 AND updated_at > '2000-01-01'`, [BERLIN],
      )).rows[0].touched).toBe(0);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
