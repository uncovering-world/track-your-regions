/**
 * Which places a whole holds in a list read as of a past year (#3775, ADR-0217
 * decisions 4 and 6): those that belonged to it then. The Church of Colònia
 * Güell joined Works of Antoni Gaudí in 2005, so the site of 1995 neither
 * shows nor counts it, and the church is a place of its own.
 *
 * `whole_leaves` holds today's places of every whole. A past read takes from
 * them the places that joined later, and every fragment that reads a whole's
 * places for a list takes the same ones: the wholes a row is a part of
 * (`wholesOfPinSql`), the site's own numbers (`leafCountSql`, `pinsShownSql`),
 * and the places a map is told to leave out of it (`laterPartsSql`).
 *
 * Today's read asks nothing here, and its statements hold none of this.
 */

import { MEMBERSHIPS, partRecordListedSql } from './membership.js';
import { grownSitesSql, heldPartSql } from './pastPositions.js';
import { TODAY, listedOnlyAfterSql, type PastDays, type ReadDays } from './readDays.js';

/**
 * The (whole_id, part_id) pairs of the parts each site's list named only after
 * the days, by every line a reader is shown them by. A line with no listing, or
 * one whose start is not known, was the site's as long as the site was listed.
 */
const laterLinesSql = (days: PastDays): string =>
  `SELECT line.whole_id, line.experience_id AS part_id FROM ${MEMBERSHIPS} line
    WHERE ${heldPartSql('line')} AND ${partRecordListedSql('line')} AND line.whole_id = ANY(${grownSitesSql(days)})
    GROUP BY line.whole_id, line.experience_id
   HAVING bool_and(${listedOnlyAfterSql('line', days)})`;

/**
 * The (whole_id, leaf_id) rows of `whole_leaves` that were not the whole's on
 * the days. The whole's own list decides where it names the place. Any other
 * place was in the whole while some way down to it through the parts held then
 * exists: a chapel a curator put inside a component joined with the component,
 * in the site and in every whole above it. A part no list dates (a Wikidata
 * statement's, a cast, a curator's) was always one, so the Limes forts stay in
 * the Upper Germanic-Rhaetian Limes in a year the Frontiers of the Roman Empire
 * did not hold them yet.
 *
 * A common table a past list's statement declares once (`WITH RECURSIVE`), since
 * several columns of a row read it, and the fragments below read it by its name.
 * What is held is taken away as a set, never asked row by row: the planner
 * cannot tell how far a walk goes, and asked it once per leaf (239 ms for every
 * site as of 1995, against 15 ms, on the development catalogue).
 */
export function laterLeavesCte(days: PastDays): string {
  const joinedLater = '(prt.whole_id, prt.part_id) IN (SELECT later.whole_id, later.part_id FROM later)';
  return `later_leaves (whole_id, leaf_id) AS MATERIALIZED (
        WITH RECURSIVE later AS MATERIALIZED (${laterLinesSql(days)}),
        grown (id) AS (SELECT later.whole_id FROM later
                       UNION SELECT up.place_id FROM place_ancestors(ARRAY(SELECT later.whole_id FROM later)) AS up(place_id)),
        held (whole_id, place_id) AS (
          SELECT prt.whole_id, prt.part_id FROM grown JOIN experience_parts prt ON prt.whole_id = grown.id WHERE NOT ${joinedLater}
          UNION
          SELECT held.whole_id, prt.part_id FROM held JOIN experience_parts prt ON prt.whole_id = held.place_id WHERE NOT ${joinedLater})
        SELECT later.whole_id, later.part_id FROM later
        UNION
        (SELECT leaf.whole_id, leaf.leaf_id FROM grown JOIN whole_leaves leaf ON leaf.whole_id = grown.id
         EXCEPT SELECT held.whole_id, held.place_id FROM held))`;
}

/** The place `column` of the row `link` is one its whole did not hold yet, in a statement that declares `laterLeavesCte`. */
export const joinedLaterSql = (link: string, column: 'leaf_id' | 'place_id' = 'leaf_id'): string =>
  `(${link}.whole_id, ${link}.${column}) IN (SELECT ll.whole_id, ll.leaf_id FROM later_leaves ll)`;

/**
 * Narrows a read of the `whole_leaves` rows `link` to the places the whole held
 * on the days: a further `AND`, and nothing today. The statement of a past read
 * declares `laterLeavesCte` for the same days, or PostgreSQL refuses it.
 */
export function andHeldOnDaysSql(link: string, days: ReadDays): string {
  return days === TODAY ? '' : ` AND NOT ${joinedLaterSql(link)}`;
}

/**
 * The places a reader is shown the whole `place` (an id expression) by today
 * that were not yet its on the days of the statement's `laterLeavesCte`, by id,
 * or NULL where every one was: what a map holding today's pins leaves out of
 * the whole.
 */
export function laterPartsSql(place: string): string {
  return `(SELECT array_agg(lp.leaf_id ORDER BY lp.leaf_id) FROM whole_leaves lp
            WHERE lp.whole_id = ${place} AND lp.offered AND ${joinedLaterSql('lp')})`;
}
