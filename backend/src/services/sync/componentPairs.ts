/**
 * The open near pairs the World Heritage list answers *two places* (#3162,
 * ADR-0272): two components of one site, each under a reference of its own,
 * that nothing ties further. Two lines of one list are two places on the
 * ground (ADR-0203 decision 4), so *one place* is never an answer to such a
 * pair, and a curator is left only *two places* or *part of*. The sixteen rock
 * shelters of Barranc de l'Infern stand at one rough point the list gives for
 * all of them, and their 120 pairs asked a curator nothing the list had not
 * said already.
 *
 * Read on the development catalogue on 2026-12-19, 901 of the queue's 1,383
 * open pairs joined two components of one site. What holds a pair back for a
 * curator is what could make it more than two lines: the two places sharing a
 * Wikidata item (4 pairs, Cova de l'Arc and L'Arc under Q43128537 among them),
 * or a part statement between their items, either way (none open; the four
 * such pairs answered before were the Theatre of Herculaneum and three
 * more). Names and distance are not read: a number is all that tells *Abric
 * I* from *Abric II*, and a rough point measures nothing.
 */

import { partRecordSql } from '../../db/membership.js';
import { ENTITIES_HELD_SQL } from '../dumps/wikidata/subsetTables.js';

/**
 * The places `a` and `b` (SQL expressions over integers) share a Wikidata
 * item in the registry (`place_identifiers`), as their own or as one they
 * carry: L'Arc (874-281) and Cova de l'Arc (874-273), both of whose
 * references Q43128537 carries, which may be one cave listed twice.
 */
export function shareAnItemSql(a: string, b: string): string {
  return `EXISTS (SELECT 1 FROM place_identifiers sia
                    JOIN place_identifiers sib ON sib.scheme = sia.scheme AND sib.value = sia.value
                   WHERE sia.experience_id = ${a} AND sib.experience_id = ${b} AND sia.scheme = 'wikidata')`;
}

/**
 * A part statement runs between the items of places `a` and `b`, either way:
 * P361 "part of" or P527 "has part", any rank but deprecated, in the local
 * subset. The Theatre of Herculaneum's item states P527 toward Herculaneum's
 * component item; such a pair is a curator's *part of* to give.
 */
function partStatementBetweenSql(a: string, b: string): string {
  return `EXISTS (SELECT 1 FROM place_identifiers psa
                    JOIN place_identifiers psb ON psb.experience_id = ${b} AND psb.scheme = 'wikidata'
                    JOIN wikidata_claims psc ON psc.property IN ('P361', 'P527') AND psc.rank >= 0
                     AND ((psc.subject = psa.value AND psc.value_item = psb.value)
                       OR (psc.subject = psb.value AND psc.value_item = psa.value))
                   WHERE psa.experience_id = ${a} AND psa.scheme = 'wikidata')`;
}

/**
 * The open pairs among `scope` (a predicate over the proposal `p`) the list
 * answers *two places*, one row each with its places, the site they are
 * components of and each place's reference in it (`place_a`, `place_b`,
 * `site_id`, `site_name`, `ref_a`, `ref_b`):
 * found by names (`similar` or `words`), not by one outline, never taken back
 * by a curator; each place a component of the site (`experience_parts`,
 * reason `component`) by its record of World Heritage components there; the
 * two references distinct; no item shared and no part statement between them.
 * Nothing is answered while the local subset holds no build, or holds one
 * whose unlogged tables a database crash emptied (`heldSubset`'s rule), since
 * the two signals that hold a pair back are read there; the build swapped in
 * next asks these pairs again (`statementRound`).
 */
export function componentsApartSql(scope: string): string {
  // Staged so a batch reads its own few pairs, then the few of those that are
  // two components of one site, and only then asks the Wikidata tables of each:
  // left to plan it whole, the planner reads every component record of every
  // site and asks the statements of each against every pair of the batch.
  return `
  WITH asked AS MATERIALIZED (
    SELECT p.id, p.place_a, p.place_b FROM experience_merge_proposals p
     WHERE p.answer IS NULL AND p.taken_back_at IS NULL AND p.found_by IN ('similar', 'words') AND ${scope}
  ),
  components AS MATERIALIZED (
    SELECT DISTINCT ON (p.id) p.id, p.place_a, p.place_b, ca.whole_id AS site_id,
           ra.external_id AS ref_a, rb.external_id AS ref_b
      FROM asked p
      JOIN experience_parts ca ON ca.part_id = p.place_a AND ca.reason = 'component'
      JOIN experience_parts cb ON cb.part_id = p.place_b AND cb.whole_id = ca.whole_id AND cb.reason = 'component'
      JOIN source_records ra ON ra.experience_id = p.place_a AND ra.whole_id = ca.whole_id AND ${partRecordSql('ra')}
      JOIN source_records rb ON rb.experience_id = p.place_b AND rb.whole_id = ca.whole_id AND ${partRecordSql('rb')}
     WHERE ra.external_id <> rb.external_id
     ORDER BY p.id, ca.whole_id
  )
  SELECT c.id, c.place_a, c.place_b, c.site_id, site.name AS site_name, c.ref_a, c.ref_b
    FROM components c
    JOIN experiences site ON site.id = c.site_id
   WHERE NOT ${shareAnItemSql('c.place_a', 'c.place_b')}
     AND NOT ${partStatementBetweenSql('c.place_a', 'c.place_b')}
     AND EXISTS (SELECT 1 FROM wikidata_subset_builds) AND ${ENTITIES_HELD_SQL}`;
}
