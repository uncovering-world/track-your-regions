/**
 * Writing an experience's locations without destroying anything hanging off them.
 *
 * The obvious implementation — delete every location for the experience and
 * insert the incoming ones — forces a full region re-assignment after every
 * run: `experience_location_regions.location_id` is `ON DELETE CASCADE`, so deleting
 * a location silently takes its region assignments with it, `manual` ones
 * included. The recompute afterwards was not placing new objects; it was
 * rebuilding what the run had just destroyed. Measured on the live database
 * after one acceptance round: 6647 of 6677 location rows had been re-created
 * that day.
 *
 * So a location that has not moved must keep its row, and therefore its id.
 *
 * **And a location the source stopped offering keeps its row too.** Deleting
 * the row of a withdrawn point would take a curator's verdict on it and its
 * manual region assignments with it, which no later run can put back. Instead
 * the row is marked: `missing_since` records when a run first offered the experience
 * without it, `ordinal` goes to NULL because it has no place in a list it is
 * no longer in, and every reader-facing query passes it over. A source that
 * offers the point again finds the same row and gives it its place back.
 *
 * That is a machine observation, not a verdict — the same split
 * `experiences.missing_since` already makes. Whether the point is gone or the
 * source merely blinked is a question for a curator, and until it is answered
 * nothing about the row is irreversible.
 *
 * **Identity is the point together with the reference**, and neither alone
 * works — the measurements that say so, and the PostGIS rule that follows from
 * them, live in `locationPairing.ts` beside the fragments that ask the question.
 *
 * **A point that moved is a withdrawal plus an insert, and under a gated source
 * the two halves become visible at different moments.** The insert lands
 * `pending`, so applying the withdrawal in the same run takes the old pin off the
 * map while the new one is invisible — and 1119 of the catalogue's 1604
 * experiences hold exactly one point (measured 2026-08-11: 788 of 1272 UNESCO
 * sites, all 128 museums, 203 of 204 landmarks), so for most of them that is an
 * object still in every list with nothing on the map. So the arrival records
 * which point it replaces, in `withdrawal_deferred_for_location_id`, and the
 * withdrawal waits for the publish that makes the arrival visible
 * (`publishController.ts`, ADR-0025 decision 5).
 *
 * **The pairing has to be created here, because nothing else in the run knows
 * it.** This function returns aggregates — a `rowCount` and a flat id list — and
 * the withdrawal `UPDATE` does not report the ids it marked, so no caller could
 * reconstruct "old point X moved to new point Y" afterwards. The definition
 * available is the reference: `external_ref` is populated on all but one stored
 * location, and a move is *the same reference at a point more than ten metres
 * away* — the tolerance being ADR-0027's, because within it the source is writing
 * the same place more precisely rather than moving it. For museums
 * and landmarks it is the experience's own Wikidata id, so it cannot change while
 * the experience stays the same; for UNESCO it names a component.
 *
 * Three shapes make the reference an imperfect key, and all three hold rather
 * than apply, because the mistakes are not the same size: holding too long leaves
 * a pin the source dropped, applying too early leaves an object with no pin at
 * all while it is still in every list.
 *
 * - Nine `(experience_id, external_ref)` pairs are duplicated, across nine
 *   objects — usually a component extended across a border and listed once per
 *   country under one number (`354rev-001` is Waterton Glacier in the US and in
 *   Canada; `749ter-001` holds three, for Benin, Burkina Faso and Niger), though
 *   one is a single country with two parts of one city (`412-003`, the historic
 *   centre of Mexico City *and* Xochimilco). Withdrawals and arrivals are numbered
 *   within a reference and
 *   matched by position, so each arrival holds one withdrawal and no two arrivals
 *   claim the same one.
 * - One location carries no reference at all (8754, "Routes of Santiago de
 *   Compostela in France"), and it is that experience's only point — so the match
 *   is `IS NOT DISTINCT FROM` rather than `=`. Under `=` that site's withdrawal
 *   would apply at once and leave a World Heritage site with nothing on the map.
 * - A component renumbered *and* moved changes the reference itself, so no match by
 *   reference is possible at all — and 787 of the 788 single-point UNESCO sites carry
 *   one. A serial site's component is paired by its name first (`heldByNameSql`,
 *   ADR-0189), and whatever neither the name nor the reference pairs is paired by
 *   position. One renumbered at its point is not a withdrawal at all (ADR-0090, and
 *   by its name ADR-0189).
 *
 * That makes the promise a count rather than a hope. Exactly
 * min(withdrawals, arrivals) withdrawals are held, so the points a reader can see
 * after a run are min(what they could see before, what the source now offers) —
 * and therefore **never zero while the source still offers a point**. Stated that
 * way rather than as "never below the source's list", which is not what happens:
 * an arrival is gated, so a run that adds more points than it drops leaves the
 * visible count below the new list, on purpose, until a curator answers.
 *
 * A withdrawal with no arrival left to hold it is applied at once, exactly as
 * before. So is one whose arrival the source withdrew in turn — that arrival can
 * never be published, since the publish statement carries `missing_since IS
 * NULL`, so a pairing left standing on it would hold the old point visible for
 * ever. That one takes a further run to notice, because the arrival still looks
 * offered while the statement withdrawing it is deciding what to pass over.
 */

import { pool, rollbackQuietly } from '../../db/index.js';
import { retirePassAfterNewContent } from './curationDecay.js';
import { proposeHeldParts, type WriteRun } from './heldProposalPointer.js';
import { tidyLabel } from '@tyr/shared/labels';
import { settleShortMoves, shortMoveChange, type ShortMove } from './shortMoveWriter.js';
import { sameTypographySql } from './labelFold.js';
import type { ContentsDelta } from './types.js';
// The source's list, before anything is known about the store: how it becomes a
// CTE, how its values bind, and the duplicates the source itself ships.
import {
  bindParams, dedupeByIdentity, incomingCte, type IncomingLocation,
} from './locationIncoming.js';
// The vocabulary these statements are built from, in its own module since the
// per-point diff took this file past the guide's length limit: what makes a
// stored row the point the source is offering, and what a kept row's own columns
// say happened to it.
import {
  claimed, claimedPointSql, heldByNameSql, keptChanges, named, renumberedSql, sameReferenceSql, samePointSql, withinUnchangedSql, NO_CHANGE,
} from './locationPairing.js';
import { offeredLocationSql, publishedContentSql } from '../../db/readerPredicates.js';
import { lockExperience, lockPartsAndRegionKeys } from '../../db/experienceWriter.js';
import { MEMBERSHIPS, componentRecordSql, contentArrivesHeldSql } from '../../db/membership.js';
import { inscribedAreaSql } from '../../db/inscription.js';
import { foldedPointsSql, pointItemClaimedSql, pointItemSql, shownBySql } from '../../db/placePoints.js';
import { writePartItems } from '../../db/partFieldsWriter.js';
import {
  lineWithdrawnOnItsRecordSql, listingRoughness, listingsDrift, partsBehind, writeParts,
} from './componentListings.js';
import { completePairing } from './locationMatching.js';
import { claimedSql } from '../../db/claims.js';


/** Which rows the write touched, so assignment can be limited to them. */
export interface LocationWriteResult {
  /**
   * Rows that already held this point, at this coordinate. Assignments still valid.
   *
   * "At this coordinate" is the part ADR-0027 adds: the keeping arm adopts
   * the source's value, so matching does not imply standing still, and a row that
   * moved inside the tolerance belongs in `needsAssignment` instead. The distinction
   * is not cosmetic even at a centimetre — see the `RETURNING` clause of that arm.
   */
  unchanged: number[];
  /** Rows inserted, moved, or offered again. These need region assignment. */
  needsAssignment: number[];
  /** How many stored points this run was the first to find missing. */
  unoffered: number;
  /**
   * What the run did to the object's set of points, named (ADR-0026).
   *
   * Separate from the id lists above, which exist for region placement: these
   * are the same events read as news about the object rather than as work still
   * to do, and a reader of one has no use for the other.
   */
  delta: ContentsDelta;
}

/**
 * The run this write belongs to — `WriteRun`, and the source it is a run of:
 * whose gate a point passes through and whose membership places it (ADR-0084).
 */
export type LocationWriteRun = WriteRun & {
  sourceId: number;
  /**
   * The points are a serial site's components (ADR-0100): the World Heritage
   * run's. The write ends by parting them (`part_site_components`), so a
   * component that arrived is a part before the site's lock is let go; every
   * line is a part, the one named like the site too, and only a point carrying
   * the site's own reference stays the site's (ADR-0210).
   */
  components?: boolean;
};

/**
 * A stored point of the place this write is about (`$1`): one it shows, its
 * parts' included, and never one a merge folded, which is hidden from every
 * reader and is the run's only as `foldedPointsSql` hands it over (#1662).
 */
const ownPointSql = (alias: string) => `(${shownBySql(alias, 'ARRAY[$1::int]')} AND ${alias}.merged_into_id IS NULL)`;

/**
 * Why the list's coordinate says only roughly where each component the run
 * writes stands (#1853), per own point matched by reference and coordinate,
 * since one reference covers a component listed once per country. A point
 * that stands for the whole site of an area that outsizes its minute
 * (`stands_for_whole_site`, `outsizes_its_minute`) is not approximate:
 * anywhere in the minute stands for Virunga well enough, while the Longmen
 * Grottoes' point, 10 km off, is still asked (#1903). Read with
 * `approximateParams`.
 */
const APPROXIMATE_REASONS = `(SELECT p.id AS point_id,
         CASE WHEN stands_for_whole_site(p.name, u.ref, site.name, m.external_id, $6)
               AND outsizes_its_minute(${inscribedAreaSql('site')}, u.lat) THEN NULL
              ELSE u.reason END AS reason
    FROM unnest($2::text[], $3::float8[], $4::float8[], $5::text[]) AS u(ref, lon, lat, reason)
    JOIN experience_locations p ON ${ownPointSql('p')} AND p.missing_since IS NULL
     AND p.external_ref IS NOT DISTINCT FROM u.ref
     AND round(ST_X(p.location)::numeric, 6) = round(u.lon::numeric, 6)
     AND round(ST_Y(p.location)::numeric, 6) = round(u.lat::numeric, 6)
    JOIN experiences site ON site.id = $1
    JOIN ${MEMBERSHIPS} m ON m.experience_id = $1 AND m.source_id = $7)`;

/**
 * A point whose recorded mark is not the one `r` reads for it. A curator's own
 * placement is not approximate, and the run's point under a claim stands
 * elsewhere, so a claimed point never drifts.
 */
const APPROXIMATE_DRIFTS = `NOT ${claimedSql('el', 'location')} AND el.approximate IS DISTINCT FROM r.reason`;

/** The parameters `APPROXIMATE_REASONS` reads. */
function approximateParams(experienceId: number, incoming: readonly IncomingLocation[], sourceId: number): unknown[] {
  return [experienceId, incoming.map(point => point.externalRef), incoming.map(point => point.lon),
    incoming.map(point => point.lat), listingRoughness(incoming), incoming.length, sourceId];
}

/**
 * Whether a point the run would leave as it is carries another mark than the
 * one it reads now: the site's area crossed the ten cells of its minute, say
 * (#1903). The fast path then gives way to the write, which records it under
 * the object's lock as every other change of the points is.
 */
async function approximateDrifts(experienceId: number, incoming: readonly IncomingLocation[], sourceId: number): Promise<boolean> {
  const drift = await pool.query(
    `SELECT 1 FROM ${APPROXIMATE_REASONS} AS r JOIN experience_locations el ON el.id = r.point_id
      WHERE ${APPROXIMATE_DRIFTS} LIMIT 1`,
    approximateParams(experienceId, incoming, sourceId),
  );
  return (drift.rowCount ?? 0) > 0;
}

/** A point of the place a reader sees: offered and read (ADR-0025). */
const standingPointSql = (alias: string) => `(${ownPointSql(alias)} AND ${offeredLocationSql(alias)} AND ${publishedContentSql(alias)})`;

/**
 * Whether a run's point may take the point a reader sees `alias` under another
 * reference: within ten metres (ADR-0137), or at any distance where the run
 * offers one point and the place stands on one, which is the one point a merge
 * makes of two places of one point (ADR-0088 decision 3) and a run joining such
 * a place keeps (ADR-0143 decision 3). The Cave of Altamira's Wikidata point and
 * UNESCO's stand 753 m apart: the second source's view of the coordinate is its
 * membership's (`reported_location`), and the sources card asks which stands.
 * Only a point another source places is taken that way: a source's own point
 * moved far is its own move to ask about. Read inside a statement whose
 * `incoming` holds the run's points and whose `i` is one of them; `run` names
 * the run's membership.
 */
const adoptableSql = (alias: string, run: string) => `(${withinUnchangedSql(alias)}
  OR ((SELECT count(*) FROM incoming) = 1
      AND (SELECT count(*) FROM experience_locations one_point WHERE ${standingPointSql('one_point')}) = 1
      AND ${placedByAnotherSql(alias, run)}))`;

/**
 * A point another membership places as well as, or instead of, the run's
 * (`run` names the run's membership). Only such a point is taken under another
 * reference: a source's own references are its own components, and UNESCO
 * gives one coordinate to seventeen rock shelters of site 874, so its point
 * for a component it dropped is not the point of one it added there.
 */
const placedByAnotherSql = (alias: string, run: string) => `EXISTS (SELECT 1 FROM experience_location_placements other
                    WHERE other.location_id = ${alias}.id AND other.membership_id IS DISTINCT FROM ${run})`;

/**
 * Whether the run places a point as its own rather than under the reference it
 * offers now (`adopted_ref`, ADR-0137): a point the run wrote, or one it took
 * under another of its references. Such a point is never taken under another
 * reference, or a component UNESCO dropped would lend its point, name and
 * visits to the one it added at the same coordinate once a second source
 * shared the place.
 */
const placedAsOwnSql = (alias: string, run: string) => `EXISTS (SELECT 1 FROM experience_location_placements own_placement
                    WHERE own_placement.location_id = ${alias}.id AND own_placement.membership_id = ${run}
                      AND own_placement.adopted_ref IS DISTINCT FROM i.external_ref)`;

/**
 * Make `experience_locations` for one experience match `incoming`, keeping the
 * row — and the id — of every point that is still offered.
 *
 * Returns the ids that need region assignment, which is empty in the common
 * case where nothing about the object's geometry changed.
 */
export async function writeExperienceLocations(
  experienceId: number,
  offered: IncomingLocation[],
  run: LocationWriteRun,
): Promise<LocationWriteResult> {
  // A point's name as a person would type it (`tidyLabel`, #835): the World
  // Heritage Centre's component names carry runs of spaces — *marmalo  IV*,
  // *Geoagiu  / Drumul Romanilor* — and the writer is where every source's
  // points pass. Before the pairing and the per-point diff, so a kept row's
  // name compares tidied to tidied.
  const incoming = dedupeByIdentity(offered.map(point => (
    point.name === null ? point : { ...point, name: tidyLabel(point.name) }
  )));
  const cte = incomingCte(incoming.length);
  const params = bindParams(experienceId, incoming);
  // The run's source, bound after the incoming list by the statements that name
  // it (`withSource`) — a statement binding a parameter it never names is refused
  // by Postgres — and its membership of this place is the one whose placements
  // this run reads and writes (ADR-0084): its record in a kind, else its first in
  // a whole, as a cast two works state is one place with a record in each.
  const sourceParam = `$${params.length + 1}`;
  const withSource = [...params, run.sourceId];
  const runMembership = `(SELECT id FROM ${MEMBERSHIPS} WHERE experience_id = $1 AND source_id = ${sourceParam} ORDER BY whole_id IS NOT NULL, id LIMIT 1)`;
  /**
   * A stored point this run answers for: one its membership places, or one no
   * membership places at all, as every point was before the placements. A point
   * only another source places is that source's to keep or withdraw, so the
   * Archaeology run never withdraws the Louvre's point the Art Museums run
   * still offers.
   */
  const runsPoint = (alias: string) => `(EXISTS (SELECT 1 FROM experience_location_placements mine
                    WHERE mine.location_id = ${alias}.id AND mine.membership_id = ${runMembership})
               OR NOT EXISTS (SELECT 1 FROM experience_location_placements any_placement
                    WHERE any_placement.location_id = ${alias}.id))`;
  /** A line withdrawn on its part's record (`lineWithdrawnOnItsRecordSql`): a component run's only. */
  const lineWithdrawnOnItsRecord = (alias: string) => (run.components === true ? lineWithdrawnOnItsRecordSql(alias) : 'FALSE');
  /**
   * The stored points this run pairs with: the ones the place shows, and the
   * ones a merge folded into them (#1662). A folded point keeps the reference
   * its source knows it by, so the source's point pairs with it rather than
   * being written to the place again as a second pin. A folded point follows
   * the source quietly (the arm after the returning one) and is never reported, placed or
   * shown.
   */
  // The run's own: the merge that folded a point recorded the membership that
  // placed it (`FoldedPoints.removed`, `placeMerge.ts`), and that membership
  // is this run's on the place now. Another source's folded point under the same
  // reference is that source's to pair, unless the run's membership places the
  // point it was folded into: a kind split from the source whose point was
  // folded took that placement with it (Monuments & memorials from Public Art,
  // #1807), and the folded point under the reference it offers is its own (#1846).
  const folded = `ARRAY(SELECT fp.id FROM ${foldedPointsSql('ARRAY[$1::int]')} fp
    WHERE (EXISTS (SELECT 1 FROM experience_merges mg
                   CROSS JOIN jsonb_array_elements(mg.moved->'foldedPoints'->'removed') placed
                   WHERE mg.undone_at IS NULL AND (placed->>'location')::int = fp.id
                     AND (placed->>'membership')::int = ${runMembership})
      -- A placement an earlier fold copied onto the point is not the run's own
      -- point: down a chain, the run's point is the one that fold folded.
      AND NOT EXISTS (SELECT 1 FROM experience_merges mg
                   CROSS JOIN jsonb_array_elements(mg.moved->'foldedPoints'->'added') gained
                   WHERE mg.undone_at IS NULL AND (gained->>'location')::int = fp.id
                     AND (gained->>'membership')::int = ${runMembership}))
       OR (EXISTS (SELECT 1 FROM experience_locations twin JOIN incoming i ON ${sameReferenceSql('twin')}
                    WHERE twin.missing_since IS NULL AND twin.id = fp.id)
           AND EXISTS (SELECT 1 FROM experience_location_placements kept_placement
                        WHERE kept_placement.location_id = fp.kept_id AND kept_placement.membership_id = ${runMembership})))`;
  const runsOver = (alias: string) =>
    `(${ownPointSql(alias)} OR (${alias}.id = ANY(${folded}) AND ${alias}.missing_since IS NULL))`;
  /**
   * A shown point the run answers for through its folded twin: the point a
   * reader sees, which carries the run's placement since the merge, while the
   * source's own point, folded into it or down a chain of merges, is the one
   * the run pairs (`paired` names the pairing). The run neither counts it as
   * its own nor withdraws it.
   */
  const standsForFolded = (alias: string, paired: string) => `EXISTS (SELECT 1 FROM ${foldedPointsSql('ARRAY[$1::int]')} tw
                    JOIN experience_locations twin ON twin.id = tw.id
                    WHERE ${paired} AND tw.kept_id = ${alias}.id AND twin.id = ANY(${folded}))`;

  /**
   * The hold, as one SQL expression over the stored row: a gated source may not
   * overwrite what a reader can already see (ADR-0025 decision 5), and since
   * ADR-0037 that covers a point's name as it covers the object's own columns.
   * A row still `pending` has nothing to protect and keeps being refreshed in
   * place, so the curator reviews the newest state rather than whatever
   * arrived first.
   *
   * The gate is the run's own source, as the insert arm reads it: a place two
   * sources fill is gated per source (ADR-0084). Evaluated inside the keeping arm on the
   * row it locked, and again in that arm's RETURNING, so the report cannot
   * disagree with the write about whether the write happened (`PLACE_HELD` in
   * experienceUpsert.ts, and the reason it answers for itself: #519).
   *
   * One column only. `location` is deliberately outside it: a kept row is
   * within ten metres of the source's point, which is the same place written
   * more precisely (ADR-0027 decision 4) and nothing a reader can see — and a
   * claimed coordinate is the claim's to refuse, never the gate's.
   */
  const heldPoint = `((SELECT requires_curation FROM experience_sources WHERE id = ${sourceParam})
                     AND ${publishedContentSql('el')})`;
  /**
   * A name the source extended with a qualifier and nothing removed passes the
   * gate (#1353, `GatePass`, ADR-0099): the stored name, not empty, followed by
   * a separator — `, `, ` (` or a spaced dash — and more. *Church of All
   * Saints* → *Church of All Saints, Blizne* is the same church told apart from
   * its namesakes; *Church of St Mary* → *Church of St Mary Magdalene* is
   * another dedication, and is asked. Null-safe, since a point may have had no
   * name.
   */
  const qualifierAdded = (stored: string) => `COALESCE(length(${stored}) > 0
                     AND left(i.name, length(${stored})) = ${stored}
                     AND substr(i.name, length(${stored}) + 1) ~ '^(, | \\(| [-–] ).', false)`;
  /**
   * A name rewritten only in its typesetting passes too (#1834, ADR-0139):
   * *Maltepe Tumulus\t* as the World Heritage list once wrote it, and
   * *Maltepe Tumulus* as it writes it now.
   */
  const namePasses = (stored: string) => `(${qualifierAdded(stored)} OR ${sameTypographySql(stored, 'i.name')})`;

  /**
   * One stored row per incoming point, and one incoming point per stored row.
   *
   * The exact comparison was injective for free: two rows cannot share a coordinate
   * *and* a reference, so at most one could match. A tolerance gives that away, and
   * what it costs is not cosmetic. Two rows within ten metres under one reference —
   * a marked row and its offered replacement, or the two an ungated run inserts —
   * both satisfy the predicate for one incoming point, so the keeping and
   * resurrection arms would each adopt the one incoming point on a different row —
   * two pins for one place, the second one a duplicate no later run could tell
   * apart from the first.
   *
   * So the arms stop asking the predicate and read a decided pairing instead.
   * `DISTINCT ON` twice makes it one-to-one from both directions, and the order
   * inside it is the product decision: **prefer the row that is not marked**, then
   * the nearer one. Not "the row a reader can see" — under a gate those come apart,
   * and the difference is load-bearing. In the held shape both rows carry
   * `missing_since NULL`, so the first term ties and `metres` gives the pairing to
   * the `pending` arrival sitting on the source's own coordinate rather than to the
   * visible row a centimetre off it. Which is right here: what keeps the visible
   * row visible is the arrival's pointer at it, not the pairing. It is not the
   * last word, though: the statement after the pairing (ADR-0137) hands an unread
   * arrival's point to the point a reader sees within the ten metres, so in that
   * shape the visible row is kept and the arrival withdrawn. A tie reaching
   * `location_id` is two rows equidistant under one reference, where nothing
   * distinguishes them and any choice is the same choice.
   *
   * What loses is withdrawn, and *because* it lost rather than on any merits of its
   * own. The withdrawal and hold arms ask membership of this relation for the reason
   * a nearness test cannot serve them: a row that lost the pairing is by
   * construction near the incoming point, so nearness would exclude it from every
   * arm at once and strand it, offered and unwithdrawable, beside its winner. An
   * unmatched marked row stays marked; an unmatched offered row reaches the
   * withdrawal arm. Degrading to "the point stays where it was" is the only failure
   * mode that keeps a reader's map and a curator's queue answering the same
   * catalogue.
   *
   * Greedy, and then made complete: the first pass commits an ordinal before the
   * second learns two of them chose one row, so a complete pairing inside the
   * tolerance can go unfound where a source lists two points of one reference
   * between ten and twenty metres apart — six Wikidata items did on 2026-10-17, the
   * Bronze Horseman's two points among them. So the table these passes build is
   * then completed by `completePairing` (`locationMatching.ts`, ADR-0117), which
   * keeps every pair they made unless moving one is what lets another point pair.
   */
  // A component the list renumbered at its point, by its name (#2182): the
  // World Heritage run's references are component numbers, and no other
  // source's are.
  const byName = renumberedSql('el', run.components === true);
  const candidates = `${cte},
     candidate AS (
       SELECT i.ordinal, el.id AS location_id, el.missing_since,
              (el.external_ref IS NOT DISTINCT FROM i.external_ref) AS exact_ref,
              -- Paired by its name across a renumbering (#2182), after every
              -- pairing by reference: the two never meet, since a renumbered
              -- reference differs in its bare form.
              ${byName} AS by_name,
              -- A point a reader sees before a folded one on the same reference.
              el.merged_into_id IS NOT NULL AS folded,
              ST_Distance(el.location::geography,
                          ST_SetSRID(ST_MakePoint(i.lon, i.lat), 4326)::geography) AS metres
       FROM incoming i
       JOIN experience_locations el
         ON ${runsOver('el')}
        AND (${samePointSql('el')} OR ${claimedPointSql('el')}
             -- A folded point pairs on its reference alone: no reader sees it, so
             -- the source moving it is no move to ask about, and the ten metres
             -- would only let the point back in as a second pin.
             OR (el.id = ANY(${folded}) AND ${sameReferenceSql('el')})
             OR ${byName})
     )`;
  // The reference exactly before one read past its variant (ADR-0090 decision 3):
  // where a property's rows carry both numberings, the row the incoming reference
  // names outright is the candidate, not whichever is a centimetre nearer. One
  // statement of the order, read by the greedy pass and by its completion alike.
  const preference = 'exact_ref DESC, by_name, folded, (missing_since IS NULL) DESC, metres, location_id';
  // A row two points chose goes to the one whose reference names it, then to
  // one that does not need its name (#2182), then to the earlier: a component
  // whose number stayed keeps its row before a namesake listed first under a
  // new number takes it.
  const paired = `${candidates},
     best_row AS (
       SELECT DISTINCT ON (ordinal) ordinal, location_id, metres, exact_ref, by_name
       FROM candidate
       ORDER BY ordinal, ${preference}
     ),
     paired AS (
       SELECT DISTINCT ON (location_id) ordinal, location_id, metres
       FROM best_row
       ORDER BY location_id, exact_ref DESC, by_name, ordinal
     )`;
  // Fast path, and the reason this is cheap to call on every object of every
  // run: ask in one round trip whether the stored rows already say exactly
  // this. Most objects in most runs are unchanged — 1235 of 1272 UNESCO rows
  // in the acceptance round — and those must cost no writes at all, or the
  // churn this function exists to remove comes back in another form.
  //
  // All three subqueries ask about the *offered* rows only. Counting marked
  // ones as stored would fail this comparison on every later run for any
  // experience that ever lost a point, which is the slow path forever over an
  // object nothing is changing. And only about the points this run answers
  // for: a place another source also fills holds that source's points too,
  // and counting them would put this run on the slow path for ever.
  const same = await pool.query(
    `WITH ${cte}
     SELECT -- A point that is another reference's point a reader sees, one
            -- adoptableSql lets the run take, which this run placed under the
            -- reference it offers (the adopting statement below): it matches,
            -- since there is nothing to write on it.
            (SELECT count(*) FROM incoming i
              -- What the pairing would keep: an own row within the ten metres, or a
              -- claimed one; a row of the reference that went missing far off is
              -- no claim on this point (Tel Be'er Sheva's moved Wikidata point).
              WHERE NOT EXISTS (SELECT 1 FROM experience_locations own
                                 WHERE ${ownPointSql('own')} AND (${samePointSql('own')} OR ${claimedPointSql('own')})
                                   AND (own.missing_since IS NULL OR ${publishedContentSql('own')}))
                AND NOT EXISTS (SELECT 1 FROM experience_locations f
                                 WHERE f.missing_since IS NULL AND f.id = ANY(${folded}) AND ${sameReferenceSql('f')})
                AND EXISTS (SELECT 1 FROM experience_locations el
                             WHERE ${standingPointSql('el')} AND ${adoptableSql('el', runMembership)}
                               AND EXISTS (SELECT 1 FROM experience_location_placements mine
                                            WHERE mine.location_id = el.id AND mine.membership_id = ${runMembership}
                                              AND mine.adopted_ref = i.external_ref))) AS adopted,
            (SELECT count(*) FROM experience_locations el
               WHERE ${ownPointSql('el')} AND el.missing_since IS NULL AND ${runsPoint('el')}
                 AND NOT ${standsForFolded('el', `twin.missing_since IS NULL
                                                  AND EXISTS (SELECT 1 FROM incoming i WHERE ${sameReferenceSql('twin')})`)})
            -- A folded point counts where the source still offers its reference:
            -- another source's folded point is that source's, and one this source
            -- dropped stays folded and hidden as it was.
            + (SELECT count(*) FROM experience_locations el
                WHERE el.missing_since IS NULL AND el.id = ANY(${folded})
                  AND EXISTS (SELECT 1 FROM incoming i WHERE ${sameReferenceSql('el')})) AS stored,
            (SELECT count(*) FROM incoming i
               JOIN experience_locations el
                 ON el.missing_since IS NULL
                AND ${runsOver('el')}
                AND ${runsPoint('el')}
                AND ${samePointSql('el')}
                -- The reference exactly, where the pairing reads past the
                -- inscription's variant (ADR-0090): a renumbered component is
                -- the same row, and the one change to write is its reference,
                -- which the keeping arm writes on the slow path this term buys
                -- once; the next run matches here again.
                AND el.external_ref IS NOT DISTINCT FROM i.external_ref
                AND el.ordinal = i.ordinal
                -- A claimed name against a source that offers none is matched, and
                -- it is the one claim this comparison forgives. upsertSingleLocation
                -- synthesises a null name for every museum's and every landmark's
                -- single point, so a curator who names such a point would fail this
                -- term on every run for ever — and the slow path it buys can only
                -- publish silence, because noNameOffered suppresses the rename the
                -- run would otherwise report against a name nobody offered. ADR-0029
                -- decision 5 keeps the path narrow so a claimed field reaches the
                -- keeping arm that computes its conflict; there is no conflict to
                -- compute where the source proposes nothing. A source that starts
                -- offering a name fails this term again, which is when there is.
                -- COALESCE rather than IS NULL, so this is the same question
                -- noNameOffered asks: it folds the empty string, which the UNESCO
                -- parser produces from a malformed "name:" with nothing after it.
                -- Written differently, the two would disagree on exactly that row —
                -- a transaction every run, recording nothing.
                AND (el.name IS NOT DISTINCT FROM i.name
                     OR (${claimedSql('el', 'name')} AND COALESCE(i.name, '') = ''))
                -- A row the source lists while recorded as delisted is *not* matched:
                -- it needs the one-direction restore below, and this comparison is how
                -- the writer decides there is nothing to do. Without the term the fast
                -- path returns first and a delisting written on an offered point is
                -- permanent, and such a point can never be asked about again, since
                -- the queue reads the axes as nobody having answered.
                AND el.source_membership = 'present') AS matched,
            (SELECT array_agg(el.id) FROM experience_locations el
               WHERE ${ownPointSql('el')} AND el.missing_since IS NULL AND ${runsPoint('el')}) AS ids`,
    withSource,
  );
  const { adopted, stored, matched, ids } = same.rows[0] as
    { adopted?: string; stored: string; matched: string; ids: number[] | null };

  if (Number(stored) === incoming.length && Number(matched) + Number(adopted ?? 0) === incoming.length
      && !(run.components && (await approximateDrifts(experienceId, incoming, run.sourceId)
                              || await listingsDrift(experienceId, incoming)
                              || await partsBehind(experienceId)))) {
    return { unchanged: ids ?? [], needsAssignment: [], unoffered: 0, delta: NO_CHANGE };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // **The object first, then its points** — the rule every curator write follows
    // (`OBJECT_LOCK`), and this transaction has to follow it too rather than being
    // the one writer excused from it. It reaches `experiences` twice: the FK of the
    // insert below key-shares the row, which the curator lock is deliberately
    // compatible with, and `retirePassAfterNewContent` at the end is a real
    // `UPDATE` on it, which is not. Without this line a run holding a parked point
    // and reaching that update, against a curator holding the object and waiting
    // for the parked point, is a cycle — and Postgres breaks a cycle by failing one
    // of them, which for the curator is a 500 on a verdict they gave correctly.
    //
    // Taken in the same mode for the same reason: it self-conflicts, so a run and a
    // curator on one object serialise, and it does not conflict with the key share
    // this transaction's own insert needs.
    const locked = await lockExperience(client, experienceId);
    // Then its parts and the region keys: the point writes below take those keys
    // through their triggers, and `writeParts` writes the parts' rows after them.
    if (locked) await lockPartsAndRegionKeys(client, [locked.lock]);

    // `ordinal` is the order a reader sees the points in, written by every run
    // that places them; two sources' lists may both start at 1, so it is not
    // unique per place (ADR-0084), and a renumbering is written in place.
    //
    // Rows the source has stopped offering keep their ordinal until the
    // withdrawal below nulls it, which is what lets the withdrawal read the
    // pairing: the column lives on the arrival, so nothing can be paired until
    // the insert has run.

    // **Decided once, here, and read as a table by every arm below.**
    //
    // As a CTE it was decided six times, and the arms disagreed — because the first of
    // them changes the state the next one would decide from. `kept` adopts the source's
    // coordinate, which moves a stored row *off* every other incoming point it had been
    // near, so an ordinal that lost the pairing to that row can win it back from a second
    // row afterwards. Every later arm then agrees the pair exists and skips it: nothing
    // inserts the point, nothing withdraws the row, and nothing writes the row's ordinal —
    // leaving it visible in a list position the source no longer gives it, on every run
    // after, with nothing to settle it.
    //
    // Only reachable in the shape ADR-0027 decision 5a-i describes, two points of one
    // reference between ten and twenty metres apart. But a relation has to mean the same
    // thing to everything that reads it, whatever shape reaches it — and the completion
    // below (ADR-0117) is a rewrite of this table that the arms must all see the result of,
    // which only a table decided before the first of them can give.
    //
    // Which is *every statement below this one* — stated as a class rather than a count,
    // so a statement moving onto the pairing cannot falsify it. The five arms read it, the unpairing statement reads it, and
    // so does the deferral's `withdrawn`, which asks it for a reason of its own.
    //
    // `ON COMMIT DROP` rather than an explicit drop: it goes on COMMIT and on ROLLBACK
    // alike, so no path can leave it behind on a pooled connection.
    await client.query(
      `CREATE TEMP TABLE paired_rows ON COMMIT DROP AS
       WITH ${paired}
       -- The stored row's own values ride along, and this is the only moment they
       -- can: the arms below overwrite them, and RETURNING answers with what was
       -- written. Read here, they are what the run found -- the "before" side of
       -- every change it is about to report (contentsChangeSet.ts).
       SELECT p.ordinal, p.location_id, p.metres,
              el.name AS old_name,
              ST_X(el.location::geometry) AS old_lon,
              ST_Y(el.location::geometry) AS old_lat,
              el.curated_fields AS old_curated_fields,
              -- Set only by the adopting statement below: another reference's
              -- point, which the run places and never writes.
              false AS adopted
       FROM paired p JOIN experience_locations el ON el.id = p.location_id`,
      withSource,
    );

    // ADR-0117: the greedy pairing completed before any arm reads it. The
    // candidates are read only for a place where some point holds a candidate
    // and no row, so the common run, every point paired, reads nothing here
    // and writes nothing.
    const leftover = await client.query<{ ordinal: number; location_id: number; metres: number }>(
      `WITH ${candidates}
       SELECT ordinal, location_id, metres FROM candidate
       WHERE EXISTS (SELECT 1 FROM candidate o
                      WHERE NOT EXISTS (SELECT 1 FROM paired_rows p WHERE p.ordinal = o.ordinal))
       ORDER BY ordinal, ${preference}`,
      withSource,
    );
    if (leftover.rows.length > 0) {
      const greedy = await client.query<{ ordinal: number; location_id: number; metres: number }>(
        'SELECT ordinal, location_id, metres FROM paired_rows',
      );
      const complete = completePairing(
        leftover.rows.map(row => ({ ordinal: row.ordinal, locationId: row.location_id, metres: row.metres })),
        greedy.rows.map(row => ({ ordinal: row.ordinal, locationId: row.location_id, metres: row.metres })),
      );
      if (complete) {
        await client.query('DELETE FROM paired_rows');
        await client.query(
          `INSERT INTO paired_rows (ordinal, location_id, metres, old_name, old_lon, old_lat, old_curated_fields)
           SELECT p.ordinal, p.location_id, p.metres,
                  el.name, ST_X(el.location::geometry), ST_Y(el.location::geometry), el.curated_fields
           FROM unnest($1::int[], $2::int[], $3::float8[]) AS p(ordinal, location_id, metres)
           JOIN experience_locations el ON el.id = p.location_id`,
          [complete.map(pair => pair.ordinal), complete.map(pair => pair.locationId), complete.map(pair => pair.metres)],
        );
      }
    }

    // **Two points of a place within ten metres are one point** (ADR-0137, #1846),
    // whichever source placed the one a reader sees and whatever either calls it.
    // A source's point the pairing gave nothing a reader sees or saw — none, or
    // an unread arrival, withdrawn or not — takes the nearest one within
    // `LOCATION_UNCHANGED_METERS` that no other point of the run holds (or, a
    // run of one point on a place of one, that point at any distance:
    // `adoptableSql`),
    // preferring one the run already places, and under another reference only a
    // point another source places too. The Genbaku Dome's Wikidata point
    // sits 5 cm from UNESCO's `775`: written as a new point, it asked a curator
    // about a 0 m move. The row it had (an unread arrival) loses the pairing and
    // is withdrawn below, unread. Another reference's point is `adopted`: the run
    // places it and writes nothing on it, so no source's name or coordinate is
    // rewritten by another's. One of its own reference is kept as any pair is.
    //
    // Repeated while it takes a point: two of the run's points nearest one
    // point a reader sees leave one of them to the next pass, which finds it the
    // next nearest, rather than writing it as a second pin beside it.
    const adoptPass = () => client.query(
      `WITH ${cte},
       wanting AS (
         SELECT i.* FROM incoming i
          WHERE NOT EXISTS (SELECT 1 FROM paired_rows p JOIN experience_locations el ON el.id = p.location_id
                             WHERE p.ordinal = i.ordinal
                               -- Only an unread row is given up: one a reader sees or
                               -- saw is the run's to keep or bring back with its
                               -- visits, and the run's folded point already places it
                               -- on the point a reader sees (#1662).
                               AND (${publishedContentSql('el')} OR el.id = ANY(${folded})))
       ),
       near AS (
         SELECT DISTINCT ON (i.ordinal) i.ordinal, el.id AS location_id,
                ST_Distance(el.location::geography, ST_SetSRID(ST_MakePoint(i.lon, i.lat), 4326)::geography) AS metres
           FROM wanting i
           JOIN experience_locations el
             ON NOT EXISTS (SELECT 1 FROM paired_rows p WHERE p.location_id = el.id)
            -- The run's folded point of this reference first: the fold placed
            -- the run on the point a reader sees (#1662).
            AND ((el.id = ANY(${folded}) AND ${sameReferenceSql('el')})
                 OR (${standingPointSql('el')}
                     -- Its own reference as the pairing asks it: exact where the
                     -- point carries none (ADR-0027).
                     AND (${samePointSql('el')}
                          -- Another reference's only where the source names its
                          -- point: the placement records the adoption by that name.
                          OR (i.external_ref IS NOT NULL AND ${adoptableSql('el', runMembership)}
                              AND ${placedByAnotherSql('el', runMembership)} AND NOT ${placedAsOwnSql('el', runMembership)}))))
          ORDER BY i.ordinal, (el.id = ANY(${folded})) DESC,
                   EXISTS (SELECT 1 FROM experience_location_placements mine
                            WHERE mine.location_id = el.id AND mine.membership_id = ${runMembership}) DESC,
                   metres, el.id
       ),
       chosen AS (
         SELECT DISTINCT ON (location_id) ordinal, location_id, metres FROM near ORDER BY location_id, metres, ordinal
       ),
       dropped AS (
         DELETE FROM paired_rows p USING chosen c WHERE p.ordinal = c.ordinal
       )
       INSERT INTO paired_rows (ordinal, location_id, metres, old_name, old_lon, old_lat, old_curated_fields, adopted)
       SELECT c.ordinal, c.location_id, c.metres, el.name,
              ST_X(el.location::geometry), ST_Y(el.location::geometry), el.curated_fields,
              NOT ${sameReferenceSql('el')}
         FROM chosen c
         JOIN experience_locations el ON el.id = c.location_id
         JOIN incoming i ON i.ordinal = c.ordinal`,
      withSource,
    );
    for (let pass = 0; pass < incoming.length && ((await adoptPass()).rowCount ?? 0) > 0; pass++) { /* until none is taken */ }

    // Survivors keep their id. At most one incoming entry can match, since the
    // incoming list is deduped by identity above.
    //
    // `source_membership` is restored here as well as in the `returned` arm, and that
    // is what makes this the analogue of the experience upsert rather than a narrower
    // copy of it: `experienceUpsert.ts` writes `present` unconditionally, so a still-listed
    // object carrying `former` is corrected on the next run. Gated on the flag, the
    // restore would reach a flagged row only, and a `former` written on an offered
    // point would be permanent (ADR-0021, and ADR-0026 decision 6, which states the
    // restore as unconditional wherever the source lists the point — both arms and the
    // fast path's `matched` term — precisely so it cannot be rebuilt as one arm).
    //
    // Runs *before* the arm below, and the order is what keeps the two over
    // disjoint sets: that one clears `missing_since`, so a row it had already
    // resurrected would satisfy this predicate too and be reported as both
    // unchanged and needing assignment.
    const kept = await client.query(
      `WITH ${cte}
       UPDATE experience_locations el
       SET ordinal = i.ordinal, external_ref = i.external_ref,
           -- Behind the claim and behind the gate, like the object's own name.
           -- A held name fails the fast path's matched term on every run until
           -- a curator answers, so the object takes this path per run while it
           -- is held -- the cost ADR-0029 decision 5 already accepts for a claimed
           -- point, and the same re-proposal the object's own held field makes.
           name = ${claimed('name')} OR (${heldPoint} AND NOT ${namePasses('el.name')}) THEN el.name ELSE i.name END,
           source_membership = 'present',
           -- Listed here again: no longer the point that moved away (#1448).
           moved_to_location_id = NULL,
           -- The coordinate the source is offering, on the runs that reach this arm.
           -- The source's value is the more precise of the two by construction — it is
           -- what the rounding lost (ADR-0027 decision 4).
           --
           -- Worth knowing what this does *not* buy: an object whose only change is a
           -- rewritten coordinate now passes the fast path and returns before any arm
           -- runs, so its stored value stays as it was. That is the common case rather
           -- than the corner — 1235 of 1272 UNESCO rows take the fast path per run —
           -- so the catalogue keeps serving a coordinate the source retired, within
           -- ten metres of the one it now publishes. Accepted rather than hidden: a
           -- traveller cannot stand ten metres from a component and be in the wrong
           -- place, and paying a transaction per object to chase the last digits would
           -- rebuild the churn this writer exists to remove.
           location = ${claimed('location')} THEN el.location
                      ELSE ST_SetSRID(ST_MakePoint(i.lon, i.lat), 4326) END
       FROM paired_rows p JOIN incoming i ON i.ordinal = p.ordinal
       -- Scoped to the experience as well as to the pairing. The pairing holds this
       -- object's rows only, so this narrows nothing -- but with the pairing now a table
       -- rather than a CTE, it is the last mention of $1 in the statement, and without it
       -- Postgres cannot infer that parameter's type and refuses the whole query.
       WHERE ${ownPointSql('el')}
         AND el.id = p.location_id
         AND el.missing_since IS NULL
         AND p.adopted IS NOT TRUE
       -- The distance decides whether this row still holds the place it was assigned
       -- to. A traveller cannot be in the wrong place ten metres out, but a region
       -- polygon can: its edge is a line, so a rewrite of a centimetre across it is two
       -- different countries for a row that keeps the assignment of the one it left.
       -- Nothing revisits it either -- the fast path matches the new coordinate on every
       -- run afterwards -- so this is the one number that has to leave the statement.
       RETURNING el.id, p.metres,
                 p.old_name, p.old_lon, p.old_lat, p.old_curated_fields,
                 i.name AS new_name, i.lon AS new_lon, i.lat AS new_lat,
                 el.external_ref,
                 -- The guard's own expression, so the record cannot disagree
                 -- with the write about whether the name was written.
                 (${heldPoint} AND NOT ${namePasses('p.old_name')}) AS was_held,
                 CASE WHEN NOT ${heldPoint} THEN NULL
                      WHEN ${qualifierAdded('p.old_name')} THEN 'qualifier'
                      WHEN ${sameTypographySql('p.old_name', 'i.name')} THEN 'typography' END AS name_pass`,
      withSource,
    );

    // A point the source is offering again. Same row, same id, so the visit
    // record and any manual region assignment on it are still the right ones —
    // but its *auto* assignments were dropped while it was missing, so it goes
    // back for placement rather than being reported as unchanged.
    //
    // `source_membership` comes back with it, in the one direction, exactly as the
    // experience upsert does it (`experienceUpsert.ts`, ADR-0021): the source listing a
    // point is evidence about membership, and a curator's `former` was a claim about
    // the source's list that the source has just contradicted. Without this the row
    // returns visible while still recorded as delisted — and worse, it can never be
    // asked about again, because the queue's withdrawal kind reads the axes to mean
    // "nobody has answered": the next withdrawal of that point would raise no card
    // and the point would go quiet for ever. `existence` is untouched, because a
    // listing says nothing about whether the thing still stands, and a curator's
    // `lost` must outlive a source that keeps offering a demolished building.
    const returned = await client.query(
      `WITH ${cte}
       UPDATE experience_locations el
       SET ordinal = i.ordinal, external_ref = i.external_ref,
           name = ${claimed('name')} THEN el.name ELSE i.name END,
           missing_since = NULL,
           source_membership = 'present',
           moved_to_location_id = NULL,
           -- Adopted here too, for the keeping arm's reason: a point coming back within
           -- the tolerance is the same point written differently, and the row that
           -- carries the visit should carry the source's coordinate.
           location = ${claimed('location')} THEN el.location
                      ELSE ST_SetSRID(ST_MakePoint(i.lon, i.lat), 4326) END
       FROM paired_rows p JOIN incoming i ON i.ordinal = p.ordinal
       -- Scoped to the experience for the reason given on the arm above: the pairing
       -- already narrows it, and $1 has to appear or Postgres cannot type the parameter.
       WHERE ${ownPointSql('el')}
         AND el.id = p.location_id
         AND el.missing_since IS NOT NULL
       RETURNING el.id, el.name, el.external_ref`,
      params,
    );

    // **A folded point follows its source quietly** (#1662). The pairing holds
    // it where the source still offers the point a merge folded into another
    // place's: it takes the source's reference, position in the list, name and
    // coordinate. It stays folded, so no
    // reader sees it, and nothing here is reported, placed or held. The point
    // it was folded into is the one a reader sees, and that stays as its own
    // source writes it.
    await client.query(
      `WITH ${cte}
       UPDATE experience_locations el
       SET ordinal = i.ordinal, external_ref = i.external_ref,
           -- A curator's claim on the point stands while it is folded, so an
           -- undo of the merge brings back what the curator wrote.
           name = ${claimed('name')} THEN el.name ELSE i.name END,
           location = ${claimed('location')} THEN el.location
                      ELSE ST_SetSRID(ST_MakePoint(i.lon, i.lat), 4326) END
       FROM paired_rows p JOIN incoming i ON i.ordinal = p.ordinal
       WHERE el.id = p.location_id AND el.id = ANY(${folded})`,
      withSource,
    );

    // Deliberately no `missing_since` predicate in this NOT EXISTS: it asks
    // whether the row exists at all, and a point that just came back was
    // resurrected two statements ago. Restricting it to offered rows would let
    // that row be inserted a second time — two rows for one place, and the
    // visit record pointing at whichever of them the reader is not shown.
    const inserted = await client.query(
      `WITH ${cte},
       ins AS (
       INSERT INTO experience_locations (experience_id, name, external_ref, ordinal, location, curation_state)
       SELECT $1, i.name, i.external_ref, i.ordinal,
              ST_SetSRID(ST_MakePoint(i.lon, i.lat), 4326),
              -- A pending point is written, indexed and placed into regions like
              -- any other, and no reader-facing read may offer it (ADR-0025):
              -- keeping it off those reads is one predicate's job rather than a
              -- reason to withhold the row. Withholding it would leave a region
              -- curator nothing to review for an arrival.
              --
              -- The run's own source: a place two sources fill is gated per
              -- source (ADR-0084); one let in at a dated end brings them (ADR-0228).
              CASE WHEN ${contentArrivesHeldSql('$1', sourceParam, `$${withSource.length + 1}::int`)}
                   THEN 'pending' ELSE 'auto' END
       FROM incoming i
       -- Read from the same decided pairing the keeping arms use, not from the
       -- predicate again: a point that matches for keeping and does not match here
       -- inserts a second row beside the row it just updated, and one that matches
       -- here and loses the pairing above inserts a row for a place the run also
       -- kept. Both halves therefore ask the one relation (ADR-0027 decision 5).
       WHERE NOT EXISTS (SELECT 1 FROM paired_rows p WHERE p.ordinal = i.ordinal)
       RETURNING id, ordinal, curation_state, name, external_ref
       ),
       -- **The rows this just created join the pairing, in the same statement.**
       --
       -- Deciding the pairing once fixed the arms disagreeing about it; it also meant the
       -- table predates every row the insert writes, and the withdrawal arm's only test of
       -- whether a source still offers a row is membership of it. A new row would be
       -- inserted and marked missing by the next statement but one -- reported as added and
       -- withdrawn by the same run, hidden from every reader, and under a gate left
       -- pending *and* marked, which no publish can ever release.
       --
       -- At nought metres by construction: the row was written on the incoming point.
       -- Nothing reads the distance after the keeping arm, but a lie there would be a lie
       -- waiting for the next reader of this table.
       joined AS (
         INSERT INTO paired_rows (ordinal, location_id, metres)
         SELECT ordinal, id, 0 FROM ins
       )
       SELECT id, curation_state, name, external_ref FROM ins`,
      [...withSource, run.syncLogId],
    );

    // **The run places every point it paired or inserted** (ADR-0084): its
    // membership's placement on each, the point another source places beside
    // it included. The withdrawals below read it, so it is written first.
    await client.query(
      `WITH ${cte}
       INSERT INTO experience_location_placements (location_id, membership_id, adopted_ref)
       -- An adopted point records the reference the run offers it under, which
       -- is what lets the next run take it again and the fast path match it.
       SELECT p.location_id, ${runMembership}, CASE WHEN p.adopted THEN i.external_ref END
         FROM paired_rows p JOIN incoming i ON i.ordinal = p.ordinal
        WHERE ${runMembership} IS NOT NULL
          -- A folded point's placements moved onto the point it was folded into.
          AND p.location_id <> ALL(${folded})
       ON CONFLICT (location_id, membership_id) DO UPDATE SET adopted_ref = EXCLUDED.adopted_ref
        WHERE experience_location_placements.adopted_ref IS DISTINCT FROM EXCLUDED.adopted_ref`,
      withSource,
    );

    // Each arrival a reader cannot see yet names the point it replaces, so the
    // withdrawal below can wait for it. Asked only when there is such an arrival:
    // an ungated source writes every point `auto`, so this leaves the statement
    // list of an ungated run exactly as it was.
    //
    // The state comes back from the insert's own RETURNING rather than from a
    // second reading of `requires_curation`, so this cannot disagree with what
    // was written.
    const unreadArrivals = inserted.rows
      .filter(r => r.curation_state === 'pending')
      .map(r => r.id as number);
    let shortMoves: ShortMove[] = [];
    if (unreadArrivals.length > 0) {
      await client.query(
        `WITH ${cte},
              -- Only points a reader can actually see. An unread one costs a
              -- reader nothing when it goes, so it is withdrawn at once rather
              -- than held — and letting it compete to *be* the held point builds a
              -- chain that nothing can take apart.
              --
              -- Traced end to end: a gated site shows P(r1); a run renumbers and
              -- moves it, so A1(r2) holds P; before anyone publishes, the next run
              -- moves it again, and A2(r2) matches A1 by reference while P is left
              -- over with no arrival — surviving only because A1 still names it.
              -- Publishing A2 withdraws A1 but leaves A1's own pairing standing,
              -- and A1 can never be published (the publish statement carries
              -- \`missing_since IS NULL\`), never revisited by the statements below
              -- (they take offered rows only), and never deleted (nothing in this
              -- backend deletes a location, so the foreign key's ON DELETE SET NULL
              -- never fires). P stays visible for ever beside A2: two pins on a
              -- one-point site, one of them a coordinate the source retired two
              -- runs ago, recoverable only by hand-written SQL.
              --
              -- With the curation_state term the chain cannot form: the arrival
              -- pairs with the visible row, and the invisible intermediate is withdrawn
              -- in the same run. That holds only while the visible row stays *available*
              -- to be paired with, which is why the held-row term below is narrowed to
              -- arrivals the run keeps rather than written as the mark has it.
              --
              -- Membership of the pairing, not nearness: under a tolerance the two are
              -- different sets, and membership is what makes the count above a
              -- derivation instead of a hope, since this CTE is exactly the set the
              -- mark would mark. Nearness is the broader
              -- question by one row -- the pairing's loser, which *is* near an incoming
              -- point -- so asking it here would leave that row out of the deferral
              -- while the mark marks it anyway: a visible pin withdrawn with a pending,
              -- invisible arrival beside it, which is the one thing the deferral exists
              -- to prevent. Every other row the run touched is in the pairing by now,
              -- kept, resurrected or inserted, so none of them can reach this.
              withdrawn AS (
                SELECT el.id, el.external_ref, el.name
                FROM experience_locations el
                WHERE ${ownPointSql('el')}
                  -- Rows a reader can *see*, which is what a deferral slot is scarce for:
                  -- one per arrival, and spending one on a row nobody is looking at leaves
                  -- a visible pin unheld. So all three terms of that, not one:
                  -- offeredLocationSql, and the gate on unread rows on top of it.
                  --
                  -- The existence term is not decoration. A curator answers "no longer
                  -- exists" on a withdrawn point; the source offers it again, so the
                  -- resurrection arm clears missing_since and deliberately leaves
                  -- existence alone; a later run drops it again. That row is invisible,
                  -- unpaired and not pending -- and without this it would take the slot
                  -- from a point a reader really can see.
                  AND ${offeredLocationSql('el')}
                  AND ${publishedContentSql('el')}
                  -- A point this run answers for: another source's is not this
                  -- run's to withdraw, and so not its to hold either.
                  AND ${runsPoint('el')}
                  AND NOT EXISTS (
                    SELECT 1 FROM paired_rows p WHERE p.location_id = el.id
                  )
                  -- Held by an arrival **this run keeps** -- which is the mark's term
                  -- narrowed, and both halves of the narrowing are load-bearing.
                  --
                  -- The term at all, because covering the *visible* rows the mark will mark
                  -- is the promise and membership alone is one term short of it: a row held by
                  -- an earlier run stays unpaired for ever, so without this it comes
                  -- back as a candidate on every later run and takes a deferral slot
                  -- from a withdrawal the run really is performing -- leaving a row the
                  -- source did drop unheld and marked at once, a reader's pin gone with
                  -- only an invisible arrival to replace it.
                  --
                  -- And only for a surviving arrival, or a point moved twice before
                  -- anyone publishes loses its handle: the first arrival is itself
                  -- unoffered now, so this statement marks it and clears its pointer,
                  -- and the visible row it was holding would end up with no pointer on
                  -- it at all -- two pins on a one-point site until the next run, which
                  -- is exactly the chain the note above says cannot form.
                  AND NOT EXISTS (
                    SELECT 1 FROM experience_locations waiting
                    WHERE ${shownBySql('waiting', 'ARRAY[$1::int]')}
                      AND waiting.withdrawal_deferred_for_location_id = el.id
                      AND EXISTS (
                        SELECT 1 FROM paired_rows p WHERE p.location_id = waiting.id
                      )
                  )
              ),
              arrived AS (
                SELECT el.id, el.external_ref, el.name
                FROM experience_locations el
                WHERE el.id = ANY($${withSource.length + 1}::int[])
                  -- The rule, in the one place the database enforces it: only a
                  -- point a reader cannot see yet is worth waiting for. An
                  -- arrival a reader can already see replaces the old pin the
                  -- moment it lands, so holding the withdrawal would put the same
                  -- place on the map twice. And only a point a reader will see
                  -- *at all*: a point a curator turned down (ADR-0053) is still
                  -- pending, but nothing publishes it and no card offers it, so
                  -- a withdrawal newly held on it would hide a departure nobody
                  -- was asked about. A pairing a refused point already holds is
                  -- different: that refusal was the curator's no to the move, and
                  -- the pin it keeps is the answer (#1233).
                  AND el.curation_state = 'pending'
                  AND el.refused_at IS NULL
              ),
              ${heldByNameSql(run.components === true)}
              -- Numbered within the reference and matched by position, because
              -- nine (experience_id, external_ref) pairs are duplicated across
              -- nine objects. Without the numbers both withdrawn rows would pair
              -- to both arrivals, and each arrival can name only one point — so
              -- one of the two withdrawals would be applied on the strength of a
              -- row another arrival had already claimed.
              by_reference AS (
                SELECT w.id AS old_id, a.id AS new_id
                FROM (SELECT id, external_ref,
                             row_number() OVER (PARTITION BY external_ref ORDER BY id) AS rn
                        FROM withdrawn WHERE id NOT IN (SELECT old_id FROM by_name)) w
                JOIN (SELECT id, external_ref,
                             row_number() OVER (PARTITION BY external_ref ORDER BY id) AS rn
                        FROM arrived WHERE id NOT IN (SELECT new_id FROM by_name)) a
                  ON a.external_ref IS NOT DISTINCT FROM w.external_ref AND a.rn = w.rn
              ),
              -- Whatever the references could not pair, matched by position
              -- alone. This is where "hold rather than apply" is decided, and it
              -- is not a nicety: a source that renumbers a component and moves it
              -- writes a withdrawal and an insert whose references do not line up
              -- (one renumbered at its point keeps its row, ADR-0090), and 787 of
              -- the 788 single-point UNESCO sites carry a component reference.
              -- Under a gate, applying that withdrawal takes the site's only pin
              -- off the map while its replacement is invisible.
              --
              -- What this buys is stated as a count, because that is the promise:
              -- exactly min(withdrawals, arrivals) withdrawals are held, so the
              -- points a reader sees after a run are min(what they saw before, what
              -- the source now offers) — never zero while the source still offers a
              -- point. Not "never below the source's list": an arrival is gated, so
              -- a run that adds more than it drops leaves the visible count below
              -- the new list on purpose. It costs holding a point the source really
              -- did drop until an unrelated arrival is published, which is the
              -- visible mistake rather than the invisible one.
              left_over AS (
                SELECT w.id AS old_id, a.id AS new_id
                FROM (SELECT id, row_number() OVER (ORDER BY id) AS rn FROM withdrawn
                       WHERE id NOT IN (SELECT old_id FROM by_name UNION ALL SELECT old_id FROM by_reference)) w
                JOIN (SELECT id, row_number() OVER (ORDER BY id) AS rn FROM arrived
                       WHERE id NOT IN (SELECT new_id FROM by_name UNION ALL SELECT new_id FROM by_reference)) a
                  ON a.rn = w.rn
              )
         UPDATE experience_locations n
         SET withdrawal_deferred_for_location_id = m.old_id
         FROM (SELECT old_id, new_id FROM by_name
               UNION ALL
               SELECT old_id, new_id FROM by_reference
               UNION ALL
               SELECT old_id, new_id FROM left_over) m
         WHERE n.id = m.new_id`,
        [...withSource, unreadArrivals],
      );
      // A short move of a verified point takes the new spot at once (ADR-0140):
      // its arrival is published and its hold ends, so the withdrawal below
      // marks the old point as for any point the source no longer lists.
      shortMoves = await settleShortMoves(client, experienceId, unreadArrivals);
    }

    // A point the source is offering again is not being withdrawn, so nothing is
    // waiting for anything. Reachable where one reference covers two points — a
    // component listed once per country — and the source lists the replaced point
    // beside its replacement: `kept` above gives it its place back, no withdrawal
    // is left to hold, and a pairing standing from an earlier run would otherwise
    // hide a point the source offers the moment the arrival is published.
    await client.query(
      `WITH ${cte}
       UPDATE experience_locations n
       SET withdrawal_deferred_for_location_id = NULL
       FROM experience_locations old
       WHERE ${ownPointSql('n')}
         AND ${ownPointSql('old')}
         AND n.withdrawal_deferred_for_location_id = old.id
         AND EXISTS (
           SELECT 1 FROM paired_rows p WHERE p.location_id = old.id
         )`,
      params,
    );

    // Rows the source no longer offers. Marked, not deleted: the row is what a
    // person's visit record points at. `missing_since IS NULL` restricts this
    // to points going missing *now* — a row unoffered for the fifth run running
    // was first observed missing once, and rewriting it every run would churn
    // the table to say nothing new.
    //
    // Passed over where an arrival is waiting on it. That is the half which makes
    // the pairing mean anything: without it the row would be paired and withdrawn
    // in the same transaction.
    //
    // The pairing on a row this *does* withdraw goes with it. Such a row was an
    // arrival in an earlier run, and the source has now dropped it before anyone
    // published it — so it can never be published (the publish statement carries
    // `missing_since IS NULL`) and a pairing left standing on it would hold the
    // point it named visible for ever, with nothing able to release it.
    //
    // **Only a point this run answers for, and only its own placement goes**
    // (ADR-0084): the point is marked once no other membership places it, so a
    // point another source still offers stays on the map with its ordinal.
    // The statement's snapshot still holds the placements its CTE deleted, so
    // "no placement left" excludes them by name.
    const marked = await client.query(
      `WITH ${cte},
       gone AS (
         SELECT el.id FROM experience_locations el
          WHERE ${ownPointSql('el')}
            AND el.missing_since IS NULL
            AND ${runsPoint('el')}
            AND NOT ${lineWithdrawnOnItsRecord('el')}
            AND NOT EXISTS (
              SELECT 1 FROM paired_rows p WHERE p.location_id = el.id
            )
            AND NOT ${standsForFolded('el', 'EXISTS (SELECT 1 FROM paired_rows p WHERE p.location_id = twin.id)')}
            AND NOT EXISTS (
              SELECT 1 FROM experience_locations waiting
              WHERE ${shownBySql('waiting', 'ARRAY[$1::int]')}
              AND waiting.withdrawal_deferred_for_location_id = el.id
            )
       ),
       unplaced AS (
         DELETE FROM experience_location_placements pl
          USING gone
          WHERE pl.location_id = gone.id AND pl.membership_id = ${runMembership}
         RETURNING pl.location_id, pl.membership_id
       )
       UPDATE experience_locations el
       SET ordinal = NULL, missing_since = NOW(),
           withdrawal_deferred_for_location_id = NULL
       WHERE el.id IN (SELECT id FROM gone)
         AND NOT EXISTS (
           SELECT 1 FROM experience_location_placements other
            WHERE other.location_id = el.id
              AND (other.location_id, other.membership_id) NOT IN (SELECT location_id, membership_id FROM unplaced)
         )
       RETURNING el.id, el.name, el.external_ref`,
      withSource,
    );

    // The other half of a held withdrawal: the point keeps its `missing_since`
    // NULL, so every reader still sees it, and loses its place in a list it is no
    // longer in.
    //
    // NULL is what the column means for a row the source no longer lists, and a
    // held row left at its old position would sit in the list beside its own
    // replacement until a curator answers.
    //
    // `el.ordinal IS NOT NULL` because a held row keeps failing the fast path
    // until it is answered, so every run reaches this statement; without the guard
    // each one would rewrite the row to the value it already holds.
    await client.query(
      `WITH ${cte}
       UPDATE experience_locations el
       SET ordinal = NULL
       WHERE ${ownPointSql('el')}
         AND el.missing_since IS NULL
         AND el.ordinal IS NOT NULL
         AND ${runsPoint('el')}
         AND NOT EXISTS (
           SELECT 1 FROM paired_rows p WHERE p.location_id = el.id
         )
         AND (EXISTS (
                SELECT 1 FROM experience_locations waiting
                WHERE ${shownBySql('waiting', 'ARRAY[$1::int]')}
                AND waiting.withdrawal_deferred_for_location_id = el.id
              )
              -- A line withdrawn on its record stands too, and is in no list
              -- either: its record reads the null as the list not giving it.
              OR ${lineWithdrawnOnItsRecord('el')})`,
      withSource,
    );

    // A point the curator has never seen is content their pass did not cover,
    // so the venue stops claiming to have been passed. In the same transaction
    // as the insert that caused it: the two are one fact about the object.
    if (inserted.rows.length > 0) await retirePassAfterNewContent(client, experienceId);

    // What the run rewrote about points it kept, or was refused. Computed from the
    // values the pairing carried in, since the arm above has already replaced
    // them: a point that moved 1.2 km and one whose name gained an en dash both
    // reach here, and only the first survives `contentsChangeSet`'s normalisation.
    //
    // A held name is a proposal a curator has to be able to find, and the card
    // finds it through the object's pointer (ADR-0037). In the same transaction
    // as the hold, so no run can land between the two: a hold recorded with no
    // pointer is a proposal no screen can reach.
    const changed = await proposeHeldParts(
      client, experienceId, run, [...keptChanges(kept.rows), ...shortMoves.map(shortMoveChange)],
    );

    if (run.components) {
      // How precisely the list placed each component (#1853, `APPROXIMATE_REASONS`).
      await client.query(
        `UPDATE experience_locations el SET approximate = r.reason
           FROM ${APPROXIMATE_REASONS} AS r
          WHERE el.id = r.point_id AND ${APPROXIMATE_DRIFTS}`,
        approximateParams(experienceId, incoming, run.sourceId),
      );
      await client.query(
        `SELECT part_site_components($1, (SELECT id FROM ${MEMBERSHIPS} WHERE experience_id = $1 AND source_id = $2))`,
        [experienceId, run.sourceId],
      );
    }
    if (locked) await writeParts(client, locked.lock, run, cte, params, incoming);

    await client.query('COMMIT');

    // The keeping arm splits on whether the coordinate actually moved, which is what
    // makes `unchanged`'s promise below true again now that the arm adopts geometry.
    // Any non-zero distance counts: a region boundary is a line, so there is no
    // distance small enough to be safe near one, and the row's `experience_location_regions`
    // rows are the thing being answered for — not what a reader can see.
    //
    // A claimed row is the exception, and it is the reason this predicate cannot be
    // `metres` alone any more. `metres` is the *pairing* distance — how far the
    // source's point is from the stored one — and for a claimed row the arm above
    // deliberately wrote nothing, so 2000 metres there means "the source is still
    // offering somewhere else", not "this point moved". Placed on it, the run would
    // delete and reinsert that experience's `auto` region rows on every run for as
    // long as the correction stands: nothing lost, since a manual assignment is
    // never touched, but exactly the churn this writer's fast path exists to remove,
    // growing with how much curation has happened.
    const moved = (r: { metres?: number; old_curated_fields?: string[] | null }) =>
      Number(r.metres) > 0 && !(r.old_curated_fields ?? []).includes('location');
    const keptMoved = kept.rows.filter(moved);
    const keptStill = kept.rows.filter(r => !moved(r));

    return {
      unchanged: keptStill.map(r => r.id as number),
      needsAssignment: [
        ...inserted.rows.map(r => r.id as number),
        ...returned.rows.map(r => r.id as number),
        ...keptMoved.map(r => r.id as number),
      ],
      // A held point is not counted: `unoffered` answers "how many stored points
      // this run was the first to find missing", and this run wrote nothing of
      // the kind about it. The callers turn that number into "place this
      // experience again", which the arrival beside it asks for anyway.
      unoffered: marked.rowCount ?? 0,
      // Read off the same statements, which is what keeps the delta and the
      // write from disagreeing: `withdrawn` is what the mark actually marked, so
      // a held withdrawal is absent here for the same reason it is absent from
      // `unoffered` — the point is still on the map.
      delta: {
        added: named(inserted.rows),
        withdrawn: named(marked.rows),
        returned: named(returned.rows),
        changed,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** A component's reference and the Wikidata item it resolved to. */
export interface ComponentItem {
  ref: string;
  item: string;
}

/**
 * Record each component point's Wikidata item (#1269), every run: the item
 * whose World Heritage Site ID equals the point's reference. A reference that
 * resolved to no item is never passed (`resolvedComponents`): the run does not
 * know the item, and the record keeps the one it holds. A point is matched by
 * its reference, case folded, among the points this run answers for, and
 * written on the record of
 * the point's list line in World Heritage components (ADR-0156 decision 2,
 * ADR-0200): a part's in its site, or the site's record of its own line. A
 * point no record stands for keeps no item. A curator's claim on the item,
 * which the component-items card's confirmation writes and its take-back
 * clears (#1317), is never overridden. Answers how many points changed.
 */
export async function recordComponentItems(
  experienceId: number,
  items: readonly ComponentItem[],
  sourceId: number,
): Promise<number> {
  if (items.length === 0) return 0;
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    if (!locked) {
      await client.query('ROLLBACK');
      return 0;
    }
    // The points this run answers for, matched by reference, whose item is
    // not a curator's and differs. The item is on the record of the point's
    // list line (ADR-0156 decision 2, ADR-0200): a part's in its site, a site's
    // own line's in the site itself.
    const answered = `unnest($2::text[], $3::text[]) AS r(ref, item)
        WHERE ${ownPointSql('el')}
          AND lower(el.external_ref) = lower(r.ref)
          AND NOT ${pointItemClaimedSql('el')}
          AND ${pointItemSql('el')} IS DISTINCT FROM r.item
          AND (EXISTS (SELECT 1 FROM experience_location_placements mine
                         JOIN ${MEMBERSHIPS} m ON m.id = mine.membership_id
                        WHERE mine.location_id = el.id AND m.experience_id = $1 AND m.source_id = $4)
               OR NOT EXISTS (SELECT 1 FROM experience_location_placements any_placement
                               WHERE any_placement.location_id = el.id))`;
    const params = [experienceId, items.map(one => one.ref), items.map(one => one.item), sourceId];
    // A part holds a record in each of its wholes (ADR-0198): only a point
    // under one of its records' references writes, and it writes the record
    // under its own reference (writePartItems), so each site's run writes its
    // own record. A point no record stands for keeps no item.
    const ofLines = await client.query<{ id: number; item: string }>(
      `SELECT el.id, r.item FROM experience_locations el, ${answered}
          AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} rec
                       WHERE rec.experience_id = el.experience_id AND ${componentRecordSql('rec')}
                         AND lower(rec.external_id) = lower(r.ref))`, params,
    );
    const written = await writePartItems(client, locked.lock, ofLines.rows.map(row => ({ pointId: row.id, item: row.item })));
    await client.query('COMMIT');
    return written.length;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
