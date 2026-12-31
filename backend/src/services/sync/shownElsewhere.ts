/**
 * The works another kind already shows a reader (ADR-0103).
 *
 * A kind that would take a place only for a work it holds asks first whether
 * the work is on a card already: the Uffizi's Venus de' Medici is on the
 * Uffizi's art-museum card, so Archaeology has no question to ask about the
 * Uffizi for it. "On a card" is the reader's own test — the work published,
 * its link a reader may see, at a place a reader is offered — with one thing
 * more: the place is offered through a membership of *another* source. A place
 * the asking source alone offers is its own answer, and counting it would
 * refuse on its next run the museum a curator took for that work.
 */

import { pool } from '../../db/index.js';
import { MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { linkedForReaderSql, publishedContentSql } from '../../db/readerPredicates.js';

/**
 * The ids every source outside `sourceIds` knows the places it offers a reader
 * by: an admitted membership a curator has passed or that arrived ungated.
 * Public Art reads it to tell a work held at a venue another kind offers,
 * which that kind takes (ADR-0102), from one stranded on the grounds of a
 * venue none offers (#1444). The asking pass's own places are left out, its
 * sibling sources' as well as its own (ADR-0132): a place only they offer has
 * no other kind to take the work, since Monuments & memorials holds no works
 * to take the obelisk on Monas's grounds. A Wikidata source's ids are item
 * ids; UNESCO's are its list numbers, which no chain of items ever names.
 */
export async function placesOtherSourcesOffer(sourceIds: readonly number[]): Promise<Set<string>> {
  const result = await pool.query<{ external_id: string }>(
    `SELECT DISTINCT m.external_id FROM ${MEMBERSHIPS} m
      WHERE m.source_id <> ALL($1::int[]) AND ${membershipOfferedSql('m')}`,
    [sourceIds],
  );
  return new Set(result.rows.map((row) => row.external_id));
}

/** A place another source offers that shows a work, by its name and every item a record or an identifier knows it by. */
export interface ShowingPlace {
  name: string;
  items: readonly string[];
}

/** The item ids of the works a reader sees on the card of a place another source offers. */
export async function worksShownByOtherSources(sourceId: number): Promise<Set<string>> {
  return new Set((await worksShownAt(sourceId)).keys());
}

/** Those works, each with the places that show it. */
export async function worksShownAt(sourceId: number): Promise<Map<string, ShowingPlace[]>> {
  const result = await pool.query<{ external_id: string; name: string; items: string[] }>(
    `SELECT t.external_id, e.name,
            ARRAY(SELECT r.external_id::text FROM source_records r WHERE r.experience_id = e.id
                  UNION SELECT pi.value FROM place_identifiers pi
                         WHERE pi.experience_id = e.id AND pi.scheme = 'wikidata' AND pi.identifies) AS items
       FROM treasures t
       JOIN experience_treasures et ON et.treasure_id = t.id
       JOIN experiences e ON e.id = et.experience_id
      WHERE ${publishedContentSql('t')}
        AND ${linkedForReaderSql('e', 'et')}
        AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m
                     WHERE m.experience_id = e.id AND m.source_id <> $1 AND ${membershipOfferedSql('m')})
      ORDER BY t.external_id, e.id`,
    [sourceId],
  );
  const shown = new Map<string, ShowingPlace[]>();
  for (const { external_id: work, name, items } of result.rows) shown.set(work, [...shown.get(work) ?? [], { name, items }]);
  return shown;
}
