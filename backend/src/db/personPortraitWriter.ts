/**
 * Every write of the portraits of famous people (ADR-0313): the picture of each
 * person a place names, held once for all their places (`person_portraits`,
 * `db/init/21-person-portraits.sql`). A run of either source of Famous people's
 * places sends what it read (`services/sync/places/personPortraits.ts`), and
 * nothing else writes here.
 */

import type { PoolClient } from 'pg';
import { namesALifeSql } from './lifeSubjects.js';
import type { PersonPortraitsRow } from './schema.generated.js';

/** A connection that can run a statement: the pool or a transaction's client. */
type Queryable = Pick<PoolClient, 'query'>;

export interface PersonPortrait extends Pick<PersonPortraitsRow, 'item' | 'image_url' | 'statement'> {
  /** The credit as `experiences.metadata.imageCredit` holds one. */
  image_credit: object;
}

/**
 * Writes each portrait where it is another than the person's row holds, and
 * answers how many it wrote. One read the same again writes nothing, its day
 * included. In the order of the items, so that two runs never wait for each
 * other's rows both ways.
 */
export async function writePortraits(client: Queryable, portraits: readonly PersonPortrait[]): Promise<number> {
  const { rowCount } = await client.query(
    `INSERT INTO person_portraits AS held (item, image_url, image_credit, statement)
     SELECT p.item, p.image_url, p.image_credit::jsonb, p.statement
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS p(item, image_url, image_credit, statement)
      ORDER BY p.item
     ON CONFLICT (item) DO UPDATE
        SET image_url = EXCLUDED.image_url, image_credit = EXCLUDED.image_credit, statement = EXCLUDED.statement, read_at = EXCLUDED.read_at
      WHERE (held.image_url, held.image_credit, held.statement) IS DISTINCT FROM (EXCLUDED.image_url, EXCLUDED.image_credit, EXCLUDED.statement)`,
    [
      portraits.map(({ item }) => item), portraits.map(({ image_url }) => image_url),
      portraits.map(({ image_credit }) => JSON.stringify(image_credit)), portraits.map(({ statement }) => statement),
    ],
  );
  return rowCount ?? 0;
}

/**
 * Takes away the portrait of everybody no place names as part of their life,
 * and answers how many there were. Asked as it deletes, never of a list read
 * before: a curator may name a person while a run waits for Commons.
 */
export async function dropPortraitsOfNobodyNamed(client: Queryable): Promise<number> {
  const { rowCount } = await client.query(
    `DELETE FROM person_portraits p
      WHERE NOT EXISTS (SELECT 1 FROM experience_subjects s WHERE s.item = p.item AND ${namesALifeSql('s')})`,
  );
  return rowCount ?? 0;
}

/** Takes away the portraits of `items`, and answers how many there were. */
export async function dropPortraits(client: Queryable, items: readonly string[]): Promise<number> {
  const { rowCount } = await client.query('DELETE FROM person_portraits WHERE item = ANY($1::text[])', [items]);
  return rowCount ?? 0;
}
