/**
 * What replaced a place, read from Wikidata and proposed to a curator (#3022,
 * ADR-0225 decision 21): Old St. Peter's Basilica and St. Peter's Basilica.
 *
 * Read from *structure replaced by* (P167) on the gone place's item and
 * *structure replaces* (P1398) on its successor's, in the local Wikidata
 * subset, whose items are kept whole; the table of statements derived from them
 * leaves both properties out. The wider *replaced by* (P1366) is not read: it
 * names Hadrian's Wall and the Antonine Wall, 100 km apart, as well.
 *
 * Both places have to be ones readers are offered in a kind of their own, which
 * is what the queue asks about, and the item has to be the place itself: a World
 * Heritage site also refers to the items of what it holds, and what replaced one
 * of those did not replace the site. Nothing is written over a pair
 * the catalogue holds (`proposeSuccessors`), so a run after a curator's answer
 * asks nothing. On the development catalogue on 2026-12-29 the pass read nine
 * pairs in 3.4 s, and in 24 s with nothing cached.
 */

import { pool } from '../../db/index.js';
import { placeOfferedSql } from '../../db/membership.js';
import { proposeSuccessors, type StatedReplacement } from '../../db/relationWriter.js';

/** Proposes every pair of offered places Wikidata states, and answers how many are new; null where the subset is not there. */
export async function proposeStatedSuccessors(): Promise<number | null> {
  const ready = await pool.query<{ present: boolean }>(
    `SELECT to_regclass('workbench.wikidata_entities') IS NOT NULL AS present`,
  );
  if (!ready.rows[0]?.present) return null;
  // One statement a pair: the gone place's own before its successor's.
  const { rows } = await pool.query<StatedReplacement>(
    `WITH items AS MATERIALIZED (
       SELECT DISTINCT pi.experience_id AS place_id, pi.value AS item
         FROM place_identifiers pi JOIN experiences e ON e.id = pi.experience_id
        WHERE pi.scheme = 'wikidata' AND pi.identifies AND ${placeOfferedSql('e')}
     ), stated AS MATERIALIZED (
       SELECT i.place_id, p.property, s->>'value' AS other, s->>'id' AS statement_id
         FROM items i
         JOIN wikidata_entities w ON w.id = i.item
        CROSS JOIN (VALUES ('P167'), ('P1398')) p(property)
        CROSS JOIN LATERAL jsonb_array_elements(w.entity->'claims'->p.property) s
        WHERE s->>'rank' IS DISTINCT FROM 'deprecated'
     ), pairs AS (
       SELECT CASE s.property WHEN 'P167' THEN s.place_id ELSE o.place_id END AS gone_id,
              CASE s.property WHEN 'P167' THEN o.place_id ELSE s.place_id END AS successor_id,
              s.property, s.statement_id
         FROM stated s JOIN items o ON o.item = s.other
        WHERE o.place_id <> s.place_id
     )
     SELECT DISTINCT ON (gone_id, successor_id)
            gone_id AS "goneId", successor_id AS "successorId", property, statement_id AS "statementId"
       FROM pairs ORDER BY gone_id, successor_id, property = 'P167' DESC, statement_id`,
  );
  return proposeSuccessors(pool, rows);
}
