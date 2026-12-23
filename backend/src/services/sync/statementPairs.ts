/**
 * The pairs a Wikidata part statement proposes toward a place that has parts
 * (#3073, ADR-0259), whatever the names and the distance: the near-places
 * pass's third finder beside the near rules and the shared item
 * (`mergeProposalFinder.ts`). Hadrian's Wall (Archaeology, Q57357) states P361
 * "part of" toward Q4147903, the item on the Frontiers of the Roman Empire, a
 * serial site that no near rule pairs: it has no pin, and its nearest part is
 * called "Grindon School Roman temporary camp".
 *
 * The pass answers such a pair *part of* only where the part stands within
 * `STATEMENT_ANSWER_REACH_M` of the nearest place of the whole
 * (`wikidataPartsSql`); farther, a curator answers it on the near-places card.
 * Every one of the 288 pairs of the development catalogue was read by hand on
 * 2026-12-16: none within 10 km was wrong, and the five wrong ones lay beyond
 * it, St Simeon Stylites in Crac des Chevaliers (108 km) among them.
 */

import { hasPinSql, placeOrPartOfferedSql } from '../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import { componentsOfOneSiteSql, ownPartSql } from '../../db/placeWholes.js';
import { BEST } from './subset/entities.js';

/** Within this distance of the whole's nearest place the pass answers a statement's pair part of (ADR-0259 decision 2). */
export const STATEMENT_ANSWER_REACH_M = 10000;

/**
 * Whether the `place_identifiers` row `pi` is an item its place is read by as
 * a part (ADR-0259 decision 3): one it claims, or, for a serial object, which
 * claims none (ADR-0218 decision 13), the item one of its own records in a
 * kind is keyed by. Hadrian's Wall answered *a group of places* holds Q57357
 * as referring, by its Archaeology record, and is read by it as before.
 */
export const partItemSql = (pi: string): string => `(${pi}.claims_identity OR 'membership' = ANY(${pi}.basis))`;

/**
 * The id a statement `c` of the subset keys its part's record by: Wikidata's
 * own, its item's letter upper case (`Q19665$ac9cc338-…`), which the record's
 * scheme holds it to (`source_id_fits_scheme`).
 */
export const statementKeySql = (c: string): string => `regexp_replace(${c}.statement_id, '^q', 'Q')`;

/** A statement `c` the pass reads: best-ranked, never deprecated, with an id that can key the part's record. */
const readableSql = (c: string): string =>
  `${c}.rank >= 0 AND ${BEST(c)} AND source_id_fits_scheme('wikidata-statement', ${statementKeySql(c)})`;

/**
 * The statements between a part's item and a whole's, as (`part_id`,
 * `whole_id`, `property`, `subject`, `value`): a P361 from the part's item,
 * or a P527 from the whole's, each read from whichever side `among` names,
 * along the subset's indexes (subject, or property and value), or from every
 * place where `among` is null.
 */
function statementsSql(among: string | null): string {
  const parts = (side: string) => `SELECT pi.experience_id AS place_id, pi.value AS item FROM place_identifiers pi
                     WHERE pi.scheme = 'wikidata' AND ${partItemSql('pi')}${side}`;
  const wholes = (side: string) => `SELECT pi.experience_id AS place_id, pi.value AS item FROM place_identifiers pi
                      WHERE pi.scheme = 'wikidata'${side}`;
  const named = among === null ? '' : ` AND pi.experience_id = ANY(${among})`;
  const columns = (part: string, whole: string) =>
    `${part}.place_id AS part_id, ${whole}.place_id AS whole_id, c.property, c.subject, c.value_item AS value`;
  return `
    SELECT ${columns('pa', 'wh')} FROM (${parts(named)}) pa
      JOIN wikidata_claims c ON c.subject = pa.item AND c.property = 'P361'
      JOIN (${wholes('')}) wh ON wh.item = c.value_item
     WHERE ${readableSql('c')}
    UNION
    SELECT ${columns('pa', 'wh')} FROM (${wholes(named)}) wh
      JOIN wikidata_claims c ON c.property = 'P361' AND c.value_item = wh.item
      JOIN (${parts('')}) pa ON pa.item = c.subject
     WHERE ${readableSql('c')}
    UNION
    SELECT ${columns('pa', 'wh')} FROM (${wholes(named)}) wh
      JOIN wikidata_claims c ON c.subject = wh.item AND c.property = 'P527'
      JOIN (${parts('')}) pa ON pa.item = c.value_item
     WHERE ${readableSql('c')}
    UNION
    SELECT ${columns('pa', 'wh')} FROM (${parts(named)}) pa
      JOIN wikidata_claims c ON c.property = 'P527' AND c.value_item = pa.item
      JOIN (${wholes('')}) wh ON wh.item = c.subject
     WHERE ${readableSql('c')}`;
}

/**
 * The pins a place `e` stands on as a pair measures it: its own, and those of
 * its offered leaves, as one geometry; null where it has neither. Asked as
 * one list of ids, so each is read by its key: an `OR` of the two read every
 * place, 5 ms a pair.
 */
function groundSql(e: string): string {
  return `(SELECT ST_Collect(gp.pin) FROM experiences gp
            WHERE gp.id IN (SELECT ${e}.id
                            UNION ALL SELECT gl.leaf_id FROM whole_leaves gl WHERE gl.whole_id = ${e}.id AND gl.offered)
              AND ${hasPinSql('gp')})`;
}

/** Whether `e` may be either place of a statement's pair: offered, a part through its whole, standing and not folded. */
function standingSql(e: string): string {
  return `${e}.merged_into_id IS NULL AND ${placeOrPartOfferedSql(e)} AND ${placeStandsSql(e, TODAY)}`;
}

/**
 * Every pair a Wikidata part statement proposes holding one of the places
 * `among` names (an `int[]` expression), or any place where it is null, in the columns the pass's `found`
 * table holds (`writeProposals`), one row per pair in id order, with the
 * statement as `found_statement`: {property, subject, value, partId}.
 *
 * - The part is offered, standing and not folded, and may be a serial
 *   object; it is read by the items `partItemSql` names.
 * - The whole has a part (ADR-0259 decision 1): toward a place with none the
 *   series check asks, one question per would-be whole (ADR-0250), and 182
 *   stretches of a wall stating P361 toward it make one question, not 182.
 *   It is offered, standing and not folded, and read by every item it
 *   carries, as `wikidataPartsSql` reads it.
 * - Neither is already below the other at any depth (`ownPartSql`), nor are
 *   both components of one site (`componentsOfOneSiteSql`, ADR-0263), nor
 *   did a curator separate them (ADR-0144). A statement between a part and its own
 *   whole, most of them (a site's components state P361 toward it), is left
 *   out first, so the walk up the parts is asked of the few that remain:
 *   read over every place, as a new subset build asks (`statementRound`), the
 *   walk asked of every statement took 50 s on the development catalogue.
 * - Measured between the nearest of their pins, each place's own or its
 *   offered leaves' (`groundSql`); a place with neither has nothing to
 *   measure and gets no pair. `reach_m` is `STATEMENT_ANSWER_REACH_M`.
 * - `shared_kind` is false: a part and its whole may stand in one kind, and
 *   the merge refuses *one place* with its reason.
 *
 * Where statements name each place the part of the other, the pair is one
 * row, its first statement in property, subject and value order, and the
 * pass asks it (`wikidataPartsSql`). A pair a near rule or the shared item
 * also finds, and one waiting on the part's twin question, are left out by
 * `writeProposals`.
 */
export function statementPairsSql(among: string | null): string {
  return `
  SELECT DISTINCT ON (LEAST(s.part_id, s.whole_id), GREATEST(s.part_id, s.whole_id))
         LEAST(s.part_id, s.whole_id) AS place_a, GREATEST(s.part_id, s.whole_id) AS place_b,
         round(ST_Distance(g.part_ground::geography, g.whole_ground::geography))::int AS distance_m,
         ${STATEMENT_ANSWER_REACH_M} AS reach_m,
         similarity(unaccent(lower(a.name)), unaccent(lower(w.name)))::real AS name_similarity,
         false AS exact, false AS shared_kind, 'statement' AS found_by, NULL::text[] AS matched_words,
         NULL::text AS shared_item,
         jsonb_build_object('property', s.property, 'subject', s.subject, 'value', s.value, 'partId', s.part_id) AS found_statement
    FROM (SELECT s0.* FROM (${statementsSql(among)}) s0
           WHERE s0.part_id <> s0.whole_id
             AND EXISTS (SELECT 1 FROM experience_parts wp WHERE wp.whole_id = s0.whole_id)
             AND NOT EXISTS (SELECT 1 FROM experience_parts dp
                              WHERE (dp.part_id = s0.part_id AND dp.whole_id = s0.whole_id)
                                 OR (dp.part_id = s0.whole_id AND dp.whole_id = s0.part_id))
          OFFSET 0) s
    JOIN experiences a ON a.id = s.part_id
    JOIN experiences w ON w.id = s.whole_id
    CROSS JOIN LATERAL (SELECT ${groundSql('a')} AS part_ground, ${groundSql('w')} AS whole_ground) g
   WHERE ${standingSql('a')} AND ${standingSql('w')}
     AND NOT ${ownPartSql('a.id', 'w.id')}
     AND NOT ${componentsOfOneSiteSql('w.id', 'a.id')}
     AND NOT EXISTS (SELECT 1 FROM experience_separations sep
                      WHERE sep.undone_at IS NULL
                        AND ((sep.original_id = a.id AND sep.separated_id = w.id)
                          OR (sep.original_id = w.id AND sep.separated_id = a.id)))
     AND g.part_ground IS NOT NULL AND g.whole_ground IS NOT NULL
   ORDER BY LEAST(s.part_id, s.whole_id), GREATEST(s.part_id, s.whole_id), s.property, s.subject, s.value`;
}

/**
 * Whether the statement pair `f` (a row of `found`) waits on its part's twin
 * question (ADR-0259 decision 4): its part has an open pair with a place
 * below its whole, one this pass found among the batch's places (`found`,
 * which holds an answered pair the rules find again, so one a curator has
 * answered *two places* no longer holds it back) or one that stands open and
 * holds none of them (`among`). "The same place as
 * one of its parts" is answered first, since a *part of* written first would
 * make the two parts of one whole, which are never merged (ADR-0203 decision
 * 4): Avebury, 0 m from its own component of Stonehenge, Avebury and
 * Associated Sites.
 */
export function waitsOnTwinSql(f: string, among: string): string {
  const part = partOfPairSql(f);
  const outsideBatch = `AND tq.place_a <> ALL(${among}) AND tq.place_b <> ALL(${among})`;
  return `(EXISTS (SELECT 1 FROM found tw
                    WHERE NOT tw.shared_kind AND tw.found_by NOT IN ('shared_item', 'statement')
                      AND ${part} IN (tw.place_a, tw.place_b) AND ${twinBelowSql('tw', f)}
                      AND NOT EXISTS (SELECT 1 FROM experience_merge_proposals ta
                                       WHERE ta.place_a = tw.place_a AND ta.place_b = tw.place_b
                                         AND ta.answer IS NOT NULL))
           OR ${storedTwinSql(f, outsideBatch)})`;
}

/**
 * Whether the stored statement pair `p` waits on its part's twin question
 * among the stored pairs, the way `waitsOnTwinSql` asks it of a batch: read
 * once every batch of a round has written its pairs, so a twin another batch
 * found holds the pair back whichever batch held its part (`pairRound`).
 */
export function waitsOnStoredTwinSql(p: string): string {
  return storedTwinSql(p, '');
}

/** The part a statement pair `f` names, from its statement. */
const partOfPairSql = (f: string): string => `(${f}.found_statement->>'partId')::int`;

/** Whether the other place of the pair `pair`, beside the part of the statement pair `f`, is below `f`'s whole. */
function twinBelowSql(pair: string, f: string): string {
  const part = partOfPairSql(f);
  return `(${f}.place_a + ${f}.place_b - ${part}) IN (SELECT place_ancestors(ARRAY[${pair}.place_a + ${pair}.place_b - ${part}]))`;
}

/** An open stored near pair holding the part of the statement pair `f` and a place below its whole, narrowed by `also`. */
function storedTwinSql(f: string, also: string): string {
  return `EXISTS (SELECT 1 FROM experience_merge_proposals tq
                   WHERE tq.answer IS NULL AND tq.found_by NOT IN ('shared_item', 'statement')
                     AND ${partOfPairSql(f)} IN (tq.place_a, tq.place_b) ${also}
                     AND ${twinBelowSql('tq', f)})`;
}
