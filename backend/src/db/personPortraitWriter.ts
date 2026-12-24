/**
 * Every write of the portraits of famous people (ADR-0313): the picture of each
 * person a place names, held once for all their places (`person_portraits`,
 * `db/init/21-person-portraits.sql`). A run of either source of Famous people's
 * places sends what it read (`services/sync/places/personPortraits.ts`), and a
 * curator chooses another or none
 * (`controllers/experience/personPortraitController.ts`, ADR-0316).
 *
 * **A curator's row is no run's to touch.** Each statement of a run says so
 * itself, never a list read before it: a statement that waits for a curator's
 * open save reads the row again once it is saved, and passes it over.
 */

import type { PoolClient } from 'pg';
import { namesALifeSql } from './lifeSubjects.js';
import type { PersonPortraitsRow } from './schema.generated.js';

/** A connection that can run a statement: the pool or a transaction's client. */
type Queryable = Pick<PoolClient, 'query'>;

/** A picture of a person with its credit, as `experiences.metadata.imageCredit` holds one. */
export interface CreditedPicture {
  image_url: string;
  image_credit: object;
}

/** The portrait a person's item states, and the statement it was read from. */
export interface PersonPortrait extends CreditedPicture, Pick<PersonPortraitsRow, 'item'> {
  statement: string;
}

/** What a person's row held before a curator's act; a null picture is a curator's "no portrait". */
export type PortraitHeld = Pick<PersonPortraitsRow, 'image_url' | 'chosen_by_curator'>;

/**
 * Writes each portrait where it is another than the person's row holds and the
 * row is not a curator's, and answers how many it wrote. One read the same again writes nothing, its day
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
      WHERE NOT held.chosen_by_curator
        AND (held.image_url, held.image_credit, held.statement) IS DISTINCT FROM (EXCLUDED.image_url, EXCLUDED.image_credit, EXCLUDED.statement)`,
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
 * before: a curator may name a person while a run waits for Commons. What a
 * curator chose stays for when a place names the person again.
 */
export async function dropPortraitsOfNobodyNamed(client: Queryable): Promise<number> {
  const { rowCount } = await client.query(
    `DELETE FROM person_portraits p
      WHERE NOT p.chosen_by_curator
        AND NOT EXISTS (SELECT 1 FROM experience_subjects s WHERE s.item = p.item AND ${namesALifeSql('s')})`,
  );
  return rowCount ?? 0;
}

/** Takes away the portraits of `items`, but a curator's, and answers how many there were. */
export async function dropPortraits(client: Queryable, items: readonly string[]): Promise<number> {
  const { rowCount } = await client.query('DELETE FROM person_portraits WHERE item = ANY($1::text[]) AND NOT chosen_by_curator', [items]);
  return rowCount ?? 0;
}

/**
 * A curator's choice for the person `item`, a picture or none, made from the
 * place `placeId`. Answers what the row held, null where the person had none.
 */
export async function choosePortrait(
  client: PoolClient, item: string, picture: CreditedPicture | null, placeId: number,
): Promise<PortraitHeld | null> {
  const { rows } = await client.query<PortraitHeld & { item: string | null }>(
    `INSERT INTO person_portraits (item, image_url, image_credit, chosen_by_curator, chosen_at_id)
     VALUES ($1, $2, $3, true, $4)
     ON CONFLICT (item) DO UPDATE
        SET image_url = EXCLUDED.image_url, image_credit = EXCLUDED.image_credit, statement = NULL,
            chosen_by_curator = true, chosen_at_id = EXCLUDED.chosen_at_id, read_at = EXCLUDED.read_at
     RETURNING old.item, old.image_url, old.chosen_by_curator`,
    [item, picture?.image_url ?? null, picture && JSON.stringify(picture.image_credit), placeId],
  );
  const [{ item: held, ...before }] = rows;
  return held === null ? null : before;
}

/**
 * Gives a person's portrait back to the runs: the row becomes `stated`, what
 * the copy of Wikidata states of them, or goes where that is nothing. Answers
 * what the curator's row held, null where the portrait was not a curator's,
 * and then nothing is written.
 */
export async function givePortraitBack(
  client: PoolClient, item: string, stated: PersonPortrait | null,
): Promise<PortraitHeld | null> {
  const { rows } = stated
    ? await client.query<PortraitHeld>(
      `UPDATE person_portraits
          SET image_url = $2, image_credit = $3, statement = $4, chosen_by_curator = false, chosen_at_id = NULL, read_at = now()
        WHERE item = $1 AND chosen_by_curator
        RETURNING old.image_url, old.chosen_by_curator`,
      [item, stated.image_url, JSON.stringify(stated.image_credit), stated.statement],
    )
    : await client.query<PortraitHeld>(
      'DELETE FROM person_portraits WHERE item = $1 AND chosen_by_curator RETURNING image_url, chosen_by_curator', [item],
    );
  return rows[0] ?? null;
}
