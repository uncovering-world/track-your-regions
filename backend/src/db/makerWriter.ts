/**
 * The writes to a place's makers (#2651, ADR-0225 decisions 7 and 11): who
 * made it and in what role (`experience_makers`, `db/init/07-makers.sql`), a
 * list in its order.
 *
 * What a place shows of its sources' lists is derived, and written by the
 * database (`settle_shown_values()`, `db/init/17-shown-values.sql`, #3549).
 * Every other write of the table is this module's, which the backend lint holds
 * (`MAKER_WRITE_RULES`, ADR-0069). Every write is made under the place's lock
 * and requires its `LockedExperience`, so a run writing a place and a curator
 * editing it never interleave. Whether to write is the caller's:
 * `services/sync/makerWrites.ts` for the articles of a claimed list, the publish
 * of a held list and a curator's accept of the source's,
 * `curationEditController.ts` for a curator's edit.
 *
 * A list is written whole: the place's rows are taken off and the list then
 * written in its order, so a write leaves exactly the list it was given.
 */

import type { PoolClient } from 'pg';
import { isMakerArticle, isMakerRole, type Maker } from '@tyr/shared/makers';
import type { LockedExperience } from './experienceWriter.js';
import { MEMBERSHIPS } from './membership.js';

/** Write the place's makers whole: the list in its order, or none for an empty list. */
export async function writeMakers(client: PoolClient, lock: LockedExperience, makers: readonly Maker[]): Promise<void> {
  await client.query('DELETE FROM experience_makers WHERE experience_id = $1', [lock.id]);
  if (makers.length === 0) return;
  await client.query(
    `INSERT INTO experience_makers (experience_id, ordinal, maker_item, maker_label, role, maker_article_url, attributed)
     SELECT $1, m.ordinal, m.item, m.label, m.role, m.article, m.attributed
       FROM jsonb_to_recordset($2::jsonb) AS m(ordinal smallint, item text, label text, role text, article text, attributed boolean)`,
    [lock.id, JSON.stringify(makers.map((maker, ordinal) => ({
      ordinal, item: maker.item ?? null, label: maker.label, role: maker.role, article: (maker.item && maker.article) || null,
      attributed: maker.attributed === true,
    })))],
  );
}

interface MakerRow {
  experience_id: number;
  maker_item: string | null;
  maker_label: string;
  role: string;
  maker_article_url: string | null;
  attributed: boolean;
}

/**
 * The makers each place holds, in their order, read on the caller's
 * connection: under the place's lock where the caller writes after it. A place
 * that holds none has no entry.
 */
async function makersOfPlaces(client: Pick<PoolClient, 'query'>, placeIds: readonly number[]): Promise<Map<number, Maker[]>> {
  const out = new Map<number, Maker[]>();
  if (placeIds.length === 0) return out;
  const result = await client.query<MakerRow>(
    `SELECT experience_id, maker_item, maker_label, role, maker_article_url, attributed FROM experience_makers
      WHERE experience_id = ANY($1::int[]) ORDER BY experience_id, ordinal`,
    [placeIds],
  );
  for (const row of result.rows) {
    if (!isMakerRole(row.role)) continue;
    const maker: Maker = {
      ...(row.maker_item ? { item: row.maker_item } : {}), label: row.maker_label, role: row.role,
      ...(row.maker_item && row.maker_article_url ? { article: row.maker_article_url } : {}),
      ...(row.attributed ? { attributed: true } : {}),
    };
    out.set(row.experience_id, [...out.get(row.experience_id) ?? [], maker]);
  }
  return out;
}

/** The makers one place holds, in their order. */
export async function placeMakers(client: Pick<PoolClient, 'query'>, placeId: number): Promise<Maker[]> {
  return (await makersOfPlaces(client, [placeId])).get(placeId) ?? [];
}

/**
 * The list with each maker that names an item given the English article the
 * place holds for that item (#2712), and every other maker without one: a
 * curator's list carries the items it kept and no address of its own, so
 * Bernini typed back onto Saint Peter's Square links again, and a name typed by
 * hand stays plain. The place's own rows answer for an item they name, a row
 * without an article included, since a run took that one off; a source's view
 * answers only for an item the rows do not name.
 */
export async function withHeldArticles(client: Pick<PoolClient, 'query'>, placeId: number, makers: readonly Maker[]): Promise<Maker[]> {
  const items = [...new Set(makers.flatMap((maker) => (maker.item ? [maker.item] : [])))];
  const articles = new Map<string, string>();
  if (items.length > 0) {
    const { rows } = await client.query<{ item: string; article: string | null }>(
      `SELECT DISTINCT ON (item) item, article FROM (
         SELECT maker_item AS item, maker_article_url AS article, 0 AS rank FROM experience_makers
          WHERE experience_id = $1 AND maker_item = ANY($2::text[])
         UNION ALL
         SELECT v->>'item', v->>'article', 1 FROM ${MEMBERSHIPS} m, jsonb_array_elements(m.reported_makers) v
          WHERE m.experience_id = $1 AND jsonb_typeof(m.reported_makers) = 'array'
            AND v->>'item' = ANY($2::text[]) AND v->>'article' IS NOT NULL
       ) held
       ORDER BY item, rank, article NULLS LAST`,
      [placeId, items],
    );
    for (const row of rows) if (isMakerArticle(row.article)) articles.set(row.item, row.article);
  }
  return makers.map(({ article: _sent, ...maker }) => {
    const article = maker.item ? articles.get(maker.item) : undefined;
    return { ...maker, ...(article ? { article } : {}) };
  });
}
