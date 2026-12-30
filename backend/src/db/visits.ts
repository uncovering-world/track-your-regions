/**
 * A traveller's visits, read one way everywhere (#2120): the list's ticks, the
 * page's button, a place's progress and a curator's
 * question whether anyone had been there.
 *
 * A visit is one row of `user_visits` (#2653, ADR-0219 decision 1): on a
 * place, a work or a region, written by `db/visitWriter.ts` alone. A visit on
 * a place is on the place the traveller ticked: a part, a cast of a work, a
 * place of one point, or a whole ticked as a whole. Nothing is written for a whole when one of its parts is ticked:
 * the whole is visited once a place below it is, at any depth, and its count
 * is read from the places its list names (`whole_counted_places`, ADR-0206,
 * ADR-0259 decision 5). A place a ticked
 * place lies within is visited too, read and never stored (#2125, ADR-0219
 * decision 9): Palace Square after a visit to the Alexander Column. A point
 * counts as visited when its own place is. A visit on a place a merge folded
 * is kept for the merge's undo and never read. A place and a work that are
 * one object are one tick, read and never written twice (ADR-0225 decision
 * 28, #3092, `placeWorkTiesSql`): the Temple of Dendur seen at the Met is the
 * place visited, and the place ticked is the work seen.
 */

import { periodOf, type LinkEnding, type PlaceEnding } from '@tyr/shared/lifetime';
import type { VisitReferent } from '@tyr/shared/visits';
import {
  FIRST_VISIT_DAY_SQL, hasPinSql, linkSeenOnVisitSql, placeClaimableSql, placeClosedSql, publishedContentSql,
} from './readerPredicates.js';
import { joinedLaterSql } from './partsOnDays.js';
import { TODAY, stoodPeriodSql, type ReadDays } from './readDays.js';
import { placeStandsAtSql } from './placePins.js';

/** A trip's date as the traveller gave it: a year, a month within it and a day within that, each optional. */
export interface TripDate {
  year: number | null;
  month: number | null;
  day: number | null;
}

/**
 * The outer days of a trip's date, written beside it (`user_visit_trips.first_day`
 * and `last_day`): the first and the last day the date may be, as `periodOf`
 * (`@tyr/shared/lifetime`) counts them, so a trip compares with a place's
 * periods by one order of dates (#2008). March 2022 is 1 to 31 March, 2022 the
 * whole year, and a trip with no date has none. The schema holds the columns
 * to the date (`user_visit_trips_outer_days`), so every writer of a trip's
 * date writes them from here.
 */
export function tripDaysOf(date: TripDate): { first_day: number | null; last_day: number | null } {
  if (date.year === null) return { first_day: null, last_day: null };
  const days = periodOf({ year: date.year, month: date.month, day: date.day, span: null, circa: false });
  return { first_day: days.first, last_day: days.last };
}

/**
 * Whether the leaf of the `whole_leaves` row `wl` is one a card lists among its
 * whole's places: offered, and with a pin (`pinsShownSql`). A leaf a curator
 * made shape `none` keeps an offered point and shows no pin, so neither *Mark
 * all* nor a tick reaches it, and a "k of N" counting it never completes.
 */
function leafListedSql(wl: string): string {
  const leaf = `${wl}_leaf`;
  return `${wl}.offered AND EXISTS (SELECT 1 FROM experiences ${leaf} WHERE ${leaf}.id = ${wl}.leaf_id AND ${hasPinSql(leaf)})`;
}

/**
 * Whether the place `place` is a whole a reader is shown by its parts: one of
 * its offered leaves with a pin (`whole_leaves`, ADR-0206, `leafListedSql`),
 * the places at the bottom of its parts at any depth, has a point a reader is
 * shown. Such a place is
 * ticked by its places, so its row shows its state and ticks nothing (#2120).
 * A leaf whose points are all unread or withdrawn does not count, so a reader
 * never learns from the row that unread parts exist. Read over the leaves, as
 * the card lists a whole's places (`pinsShownSql`, ADR-0211): a whole whose
 * parts are wholes with no point of their own is shown by the places inside
 * them, and its row has no checkbox whose tick would land on no place.
 */
export function showsPartsSql(place: string): string {
  return `EXISTS (SELECT 1 FROM whole_leaves sp_wl WHERE sp_wl.whole_id = ${place} AND ${leafListedSql('sp_wl')})`;
}

/**
 * The counted row `row` (`countedRowsSql`) was not its whole's on the days of
 * the statement's `laterLeavesCte` (#3775): its leaf was not, or the counted
 * place itself was not, though a place held then stands with the same leaf.
 */
function countedLaterSql(row: string): string {
  const leaf = `${row}_wl`;
  return `(${joinedLaterSql(leaf)} OR ${joinedLaterSql(row, 'place_id')})`;
}

/**
 * The N of a whole's "k of N" (ADR-0206, ADR-0259 decision 5): how many of the
 * places its count counts a reader is shown at, read off the stored rows
 * (`countedRowsSql`). Null on a place with none, the one test of whether a
 * whole has a "k of N" (#3073): a place with no parts, a whole whose parts all
 * wait for a curator, as Wudang's 45 do, and a whole whose parts a Wikidata
 * statement or a curator only claims, as the Town Hall and Roland on the
 * Marketplace of Bremen holds the Roland (ADR-0246 decision 3). A work cast
 * more than once counts its casts, the "stands in 4 places" of *Maman*, never
 * a "k of N" (`castGroupSql`). In a list read as of past `days`, of the places
 * the whole held then: Works of Antoni Gaudí is 3 places as of 1995 and 7 today.
 */
export function leafCountSql(place: string, days: ReadDays = TODAY): string {
  const held = days === TODAY ? '' : ` AND NOT ${countedLaterSql('lc')}`;
  return `(SELECT NULLIF(count(DISTINCT lc.place_id), 0)::int FROM ${countedRowsSql(place, 'lc')}${held})`;
}

/**
 * The places today's count of the whole `place` counts that were not yet its on
 * the days of the statement's `laterLeavesCte` (#3775), by id, or NULL where
 * none is: what a traveller's "k", counted over today's, is less by. One counted
 * place may stand for several leaves (`countedRowsSql`): it joined later where
 * each of them did, or where it did itself (`countedLaterSql`), and is named once.
 */
export function laterCountedSql(place: string): string {
  return `(SELECT array_agg(later_counted.place_id ORDER BY later_counted.place_id)
             FROM (SELECT ln.place_id FROM ${countedRowsSql(place, 'ln')}
                    GROUP BY ln.place_id HAVING bool_and(${countedLaterSql('ln')})) later_counted)`;
}

/**
 * Whether the place `place` has a "k of N", the one test of it (#3073): a
 * count its list gives (`leafCountSql`) on a whole that is not a work cast
 * more than once (`castGroupSql`). A part's card names its whole's places on
 * this test, so the count and the line never disagree: Stonehenge, Avebury
 * and Associated Sites, whose two areas hold Stonehenge and Avebury by
 * Wikidata statements, reads "of 2", and each area's card reads "Part of
 * Stonehenge, Avebury and Associated Sites · 2 places".
 */
export function countedWholeSql(place: string): string {
  return `(${leafCountSql(place)} IS NOT NULL AND NOT ${castGroupSql(place)})`;
}

/**
 * The `whole_counted_places` rows of the whole `place`, as `alias`, whose
 * leaf a reader is shown at (`leafListedSql`): the places its count counts
 * (ADR-0259 decision 5), walked down the list's component parts and a cast
 * group's casts, through a part of shape none and stopping at a part with a
 * shape of its own, as `whole_counted_expected()` (db/init/09-placement.sql)
 * stores them. A part a Wikidata statement or a curator claims is never one:
 * Hagia Sophia leaves the Historic Areas of Istanbul at its four areas, and
 * the Old City of Dubrovnik counts its old town once whatever churches
 * statements put inside it. A place stands with each leaf of the whole below
 * it, so a component a curator made a group of three chapels is one place, a
 * visit to any of the three visits it (`visitStatesSql`), and a chapel under
 * two of the list's places stands for both. Hadrian's Wall, a part of the
 * Frontiers of the Roman Empire by its P361, counts the Frontiers' stretches a
 * curator made its parts; the Old Town of Regensburg, holding the Danube
 * Limes' fortress there by a statement, counts none.
 */
function countedRowsSql(place: string, alias: string): string {
  const leaf = `${alias}_wl`;
  return `whole_counted_places ${alias}
            JOIN whole_leaves ${leaf} ON ${leaf}.whole_id = ${alias}.whole_id AND ${leaf}.leaf_id = ${alias}.leaf_id
           WHERE ${alias}.whole_id = ${place} AND ${leafListedSql(leaf)}`;
}

/**
 * Whether the place `place` is a work cast more than once: a whole whose parts
 * are its casts, parts of the reason `copy` (ADR-0225 decision 24, ADR-0232
 * decision 4). Every cast is the work, so a visit to any one is the work seen
 * and no "k of N" is shown (ADR-0206 decision 6): *Maman* in Bilbao is *Maman*
 * seen, never "1 of 4". The same test as the schema's `place_is_cast_group()`,
 * which the identifier registry asks (ADR-0253), spelled here because
 * PostgreSQL does not inline a SQL function whose body holds a subquery: called
 * per row it costs about twenty times the subquery, and the region list asks
 * this of every row.
 */
export function castGroupSql(place: string): string {
  return `EXISTS (SELECT 1 FROM experience_parts cg_p WHERE cg_p.whole_id = ${place} AND cg_p.reason = 'copy')`;
}

/**
 * Whether the place `place` has a pin of its own (ADR-0218 decision 5): on a
 * whole, an area its parts made, which a reader finds beside its parts. A
 * tick on that pin is a visit on the whole itself (#2120). A serial site,
 * shown by its parts, has none.
 */
export function showsOwnPinSql(place: string): string {
  return `EXISTS (SELECT 1 FROM experiences so_pin WHERE so_pin.id = ${place} AND ${hasPinSql('so_pin')})`;
}

/**
 * The traveller `user`'s visits that count, as a derived table of the visit
 * rows: on a place no merge folded. `user` is an int expression, a bound
 * parameter.
 */
export function liveVisitsSql(user: string): string {
  return `(SELECT lv.* FROM user_visits lv
             JOIN experiences lv_place ON lv_place.id = lv.experience_id
            WHERE lv.user_id = ${user} AND lv_place.merged_into_id IS NULL)`;
}

/**
 * A place and a work that are one object (ADR-0225 decision 28, #3092), as a
 * derived table of `place_id` and `work_id`: the place a Wikidata item
 * identifies in the registry (`place_identifiers`, ADR-0143 decision 2) and the
 * work known by the same item. The Temple of Dendur is a place and a work of
 * the Metropolitan Museum of Art, and the Strasbourg astronomical clock a place
 * and a work of the cathedral; a cast group claims its work's item (ADR-0253),
 * so The Burghers of Calais's cast group is tied to the work the Musée Rodin holds.
 * An item that only refers to a place ties nothing: Padua's fresco cycles, a
 * serial site, are no work of the Scrovegni Chapel. Read, never stored: the
 * registry is the derived state, and the tie follows it.
 */
export function placeWorkTiesSql(): string {
  return `(SELECT pw_item.experience_id AS place_id, pw_work.id AS work_id
             FROM place_identifiers pw_item JOIN treasures pw_work ON pw_work.external_id = pw_item.value
            WHERE pw_item.scheme = 'wikidata' AND pw_item.identifies)`;
}

/**
 * The places one object with a work the traveller `user` has seen
 * (`placeWorkTiesSql`), with whether each is a work cast more than once
 * (`castGroupSql`): the rows `visitedPlacesCtesSql` reads a seen work through.
 */
function seenWorkPlacesSql(user: string): string {
  return `SELECT sw_tie.place_id, ${castGroupSql('sw_tie.place_id')} AS cast_group
            FROM user_visits sw JOIN ${placeWorkTiesSql()} sw_tie ON sw_tie.work_id = sw.treasure_id
           WHERE sw.user_id = ${user}`;
}

/**
 * The works one object with the place `place` (an int expression) that a
 * tick on the place is (`placeWorkTiesSql`), so its untick takes back the
 * work's visit with the place's own: the Temple of Dendur unticked is the work
 * unseen. A work cast more than once is none: the work seen at a museum is one
 * of its casts, never the group's own tick.
 */
export function placeTickWorksSql(place: string): string {
  return `SELECT pt_tie.work_id FROM ${placeWorkTiesSql()} pt_tie
           WHERE pt_tie.place_id = ${place} AND NOT ${castGroupSql('pt_tie.place_id')}`;
}

/**
 * The places one object with the work `work` (an int expression), whose own
 * visit a work's untick takes back with the work's: the place ticked is the
 * work seen (`placeWorkTiesSql`). Read as a place untick reads its place
 * (`placeAtWriteSql`): under a share lock, so a merge folding it commits
 * first, and only a place a reader may be shown (`placeClaimableSql`), since
 * the Undo puts back nothing else (`visitTargetSql`): a place a curator
 * refused since keeps its visit and its trips when the work is unseen.
 */
export function workTickPlacesSql(work: string): string {
  return `SELECT e.id FROM experiences e
           WHERE e.id IN (SELECT wt_tie.place_id FROM ${placeWorkTiesSql()} wt_tie WHERE wt_tie.work_id = ${work})
             AND e.merged_into_id IS NULL AND ${placeClaimableSql()}
           FOR SHARE OF e`;
}

/**
 * The works the traveller `user` has seen (ADR-0225 decision 28, #3092), as
 * a derived table of `treasure_id`: a work with a visit of its own, and a
 * work one object with a place they ticked, the Temple of Dendur ticked. The
 * one read of a work seen. A place ticked sees its work only while a reader
 * may be shown it (`placeClaimableSql`), as only then can the work's untick
 * take that tick back (`workTickPlacesSql`): the Temple of Dendur refused since
 * leaves the Met's row as its own visit has it. A cast ticked sees no museum's cast: every cast is
 * an object of its own, and the cast in Calais is not the one the Musée Rodin
 * holds, whose row stays unseen.
 */
export function seenWorksSql(user: string): string {
  return `(SELECT ws_own.treasure_id FROM user_visits ws_own
            WHERE ws_own.user_id = ${user} AND ws_own.treasure_id IS NOT NULL
           UNION
           SELECT ws_tie.work_id FROM ${liveVisitsSql(user)} ws_place
             JOIN ${placeWorkTiesSql()} ws_tie ON ws_tie.place_id = ws_place.experience_id
             JOIN experiences ws_e ON ws_e.id = ws_tie.place_id
            WHERE ${placeClaimableSql('ws_e')})`;
}

/**
 * The places the traveller `user` has visited, as four CTEs for a `WITH`
 * (ADR-0206 decision 1): `work_places`, the places one object with a work
 * they have seen (`seenWorkPlacesSql`); `ticked`, the places with a visit of
 * their own and those one object with a work seen, one tick (ADR-0225
 * decision 28): the Temple of Dendur seen at the Met; `seen`, those, every
 * place one of them lies within (`experience_lies_within`, #2125), the
 * Alexander Column's Palace Square, and a work cast more than once whose work
 * was seen, which counts the sighting as one of its casts and not as its own
 * tick (#3092): The Burghers of Calais seen at the Musée Rodin; and `touched`,
 * those and every whole above one at any depth (`place_ancestors()`), each of
 * them visited. A visit on a place since withdrawn counts: the traveller was
 * there. The one statement of what a traveller has visited, for the visit
 * read and a place's own read alike.
 *
 * The walk up is called in FROM on an aggregated array, not on an `ARRAY(...)`
 * subquery: an argument holding a subquery keeps Postgres from inlining the
 * function, and a call it cannot inline is planned as a thousand rows, which
 * turned the caller's per-row EXISTS into hashes over every offered leaf and
 * every point (3.9 ms against 1.1 ms for a traveller of ten visits).
 */
function visitedPlacesCtesSql(user: string): string {
  return `work_places AS MATERIALIZED (${seenWorkPlacesSql(user)}),
        ticked AS MATERIALIZED (
          SELECT tv.experience_id FROM ${liveVisitsSql(user)} tv
          UNION
          SELECT wp.place_id FROM work_places wp WHERE NOT wp.cast_group),
        seen AS MATERIALIZED (
          SELECT ticked.experience_id FROM ticked
          UNION
          SELECT lw.outer_id FROM experience_lies_within lw JOIN ticked ON ticked.experience_id = lw.inner_id
          UNION
          SELECT wp.place_id FROM work_places wp WHERE wp.cast_group),
        touched AS (
          SELECT seen.experience_id AS place_id FROM seen
          UNION
          SELECT up.place_id FROM (SELECT array_agg(experience_id) AS ids FROM seen) tk
           CROSS JOIN LATERAL place_ancestors(tk.ids) AS up(place_id))`;
}

/**
 * Every place the traveller `user` has visited (`visitedPlacesCtesSql`), with
 * what its row needs: `place_id`, `ticked` (a visit on the place itself),
 * `has_parts` (`showsPartsSql`), `leaves` (the places its N counts,
 * `countedRowsSql`, none where no list names its places in full) and
 * `leaves_visited` (those of them in `touched`: the place, or a place under
 * it, visited by a visit of its own or to a place within it, so k never
 * counts a place N does not), which
 * `wholeProgress` turns into its count (`@tyr/shared/visits`, ADR-0206), and
 * `counted_from`, for a place visited only
 * because a ticked place lies within it, the name of one such place, first by
 * name: Palace Square "counted from your visit to the Alexander Column".
 *
 * The walk up is estimated at a few hundred rows, so `has_parts` is asked
 * inside the per-place subquery, where it is one probe per place, and not by
 * the caller over the result, where it was hashed over every point.
 */
export function visitStatesSql(user: string): string {
  return `(WITH ${visitedPlacesCtesSql(user)}
      SELECT touched.place_id,
             EXISTS (SELECT 1 FROM ticked WHERE ticked.experience_id = touched.place_id) AS ticked,
             leaves.has_parts, leaves.leaves, leaves.leaves_visited,
             CASE WHEN NOT EXISTS (SELECT 1 FROM ticked WHERE ticked.experience_id = touched.place_id) THEN
               (SELECT inner_place.name FROM experience_lies_within cf
                  JOIN ticked ON ticked.experience_id = cf.inner_id
                  JOIN experiences inner_place ON inner_place.id = cf.inner_id
                 WHERE cf.outer_id = touched.place_id
                 ORDER BY inner_place.name, inner_place.id LIMIT 1) END AS counted_from
        FROM touched
        CROSS JOIN LATERAL (
          SELECT count(DISTINCT cu.place_id)::int AS leaves,
                 count(DISTINCT cu.place_id) FILTER (WHERE cu.place_id IN (SELECT place_id FROM touched))::int AS leaves_visited,
                 ${showsPartsSql('touched.place_id')} AS has_parts
            FROM ${countedRowsSql('touched.place_id', 'cu')}) leaves)`;
}

/**
 * Whether any traveller has been at the point `point`: a visit on its own
 * place. What a curator's card about a point weighs, since a visit outlives
 * either answer (ADR-0022).
 */
export function someoneVisitedPointSql(point = 'el'): string {
  return `EXISTS (SELECT 1 FROM user_visits sv
                   JOIN experiences sv_place ON sv_place.id = sv.experience_id
                  WHERE sv.experience_id = ${point}.experience_id AND sv_place.merged_into_id IS NULL)`;
}

/**
 * The rows `columns` for the place `place` (an int expression), read as a
 * visit on it is written or taken back: under a share lock on the place, so a
 * merge folding it commits first and the place it folded is left out, and
 * only where `where` holds of it as well (`e` is the place). What a tick on a
 * place, its untick and the venue a seen work marks write from, inside their
 * statement (#2120, `db/visitWriter.ts`).
 */
export function placeAtWriteSql(place: string, columns: string, where = 'TRUE'): string {
  return `SELECT ${columns} FROM experiences e
     WHERE e.id = ${place} AND e.merged_into_id IS NULL AND ${where}
     FOR SHARE OF e`;
}

/**
 * Newest first, as a place's card lists its trips: by date, a trip whose date
 * is not known last, and among equal dates the one entered last first.
 * `trip` names the `user_visit_trips` alias.
 */
export function tripOrderSql(trip = 'tr'): string {
  return `${trip}.year DESC NULLS LAST, ${trip}.month DESC NULLS LAST, ${trip}.day DESC NULLS LAST,
          ${trip}.created_at DESC, ${trip}.id DESC`;
}

/** The column of `user_visits` a visit on each of the three names its referent by. */
export const VISIT_COLUMNS: Record<VisitReferent, 'experience_id' | 'treasure_id' | 'region_id'> = {
  place: 'experience_id',
  work: 'treasure_id',
  region: 'region_id',
};

/** What a visit is on, as an answer names it: `{ of: 'work', id: 42 }` for a work seen (#2653). */
export interface VisitOf { of: VisitReferent; id: number }

/** A visit row's referent, read off its three columns, exactly one of which is set. */
export function visitOfRow(row: { experience_id: number | null; treasure_id: number | null; region_id: number | null }): VisitOf {
  if (row.experience_id !== null) return { of: 'place', id: row.experience_id };
  if (row.treasure_id !== null) return { of: 'work', id: row.treasure_id };
  return { of: 'region', id: row.region_id as number };
}

/**
 * Whether the visit `v` is one that counts: on a work or a region, or on a
 * place no merge folded, which `vp` (a LEFT JOIN of `experiences` on the
 * visit's place) says. A visit on a folded place is kept for the merge's
 * undo and never read or written (#2120).
 */
export function liveVisitSql(v: string, vp: string): string {
  return `(${v}.experience_id IS NULL OR ${vp}.merged_into_id IS NULL)`;
}

/**
 * The trip `trip` (an int expression) of the traveller `user`, with `columns`
 * of it (`ot`) and of its visit (`ov`), read as it is changed or removed:
 * under a share lock on the visit, so an untick or a merge of that visit
 * commits first, and only on a visit that counts (`liveVisitSql`). Another
 * traveller's trip, or none, is no row: the caller answers 404 and says
 * nothing more (#2120).
 */
export function ownTripAtWriteSql(user: string, trip: string, columns: string): string {
  return `SELECT ${columns} FROM user_visit_trips ot
     JOIN user_visits ov ON ov.id = ot.visit_id
     LEFT JOIN experiences ov_place ON ov_place.id = ov.experience_id
    WHERE ot.id = ${trip} AND ov.user_id = ${user} AND ${liveVisitSql('ov', 'ov_place')}
    FOR SHARE OF ov`;
}

/**
 * The rows `columns` of the traveller `user`'s own visits on the referents
 * the derived table `wanted` names (`wanted.referent`, `wanted.id`), read as a trip
 * is written on them: under a share lock on the visit, so an untick
 * committing meanwhile is waited for and its visit left out, and only on a
 * visit that counts (#2120, #2653).
 */
export function ownVisitsAtWriteSql(user: string, wanted: string, columns: string): string {
  const on = (Object.entries(VISIT_COLUMNS) as [VisitReferent, string][])
    .map(([of, column]) => `(wanted.referent = '${of}' AND ov.${column} = wanted.id)`).join(' OR ');
  return `SELECT ${columns} FROM user_visits ov
     JOIN ${wanted} ON ${on}
     LEFT JOIN experiences ov_place ON ov_place.id = ov.experience_id
    WHERE ov.user_id = ${user} AND ${liveVisitSql('ov', 'ov_place')}
    FOR SHARE OF ov`;
}

/**
 * The referent a traveller names by `of` and the id `id` (an int expression),
 * as `id`, read as a visit on it is written: only one they may claim to have
 * met, under a lock that keeps it from going before the visit is written
 * (#2653). A place a reader may be shown, under the share lock every visit
 * write takes on it (`placeAtWriteSql`, `placeClaimableSql`); a work a read
 * could have shown (`publishedContentSql`); a region with ground to read a
 * tick from, a division or an outline (`region_placeable()`, ADR-0219
 * decision 3), of which 4,000 of the Wikivoyage view's 4,301 have neither.
 */
export function visitTargetSql(of: VisitReferent, id: string): string {
  if (of === 'place') return placeAtWriteSql(id, 'e.id', placeClaimableSql());
  if (of === 'work') {
    return `SELECT t.id FROM treasures t WHERE t.id = ${id} AND ${publishedContentSql('t')} FOR KEY SHARE OF t`;
  }
  return `SELECT r.id FROM regions r WHERE r.id = ${id} AND region_placeable(r.id) FOR KEY SHARE OF r`;
}

/**
 * The link of the venue `venue` (an int expression, or NULL) that holds the
 * work `work`, as a trip of the work seen there names it (`at_link_id`,
 * ADR-0225 decision 43): only a link a reader is shown on the venue's list,
 * where a visit could have seen it (`linkSeenOnVisitSql`). NULL for any
 * other trip, or a venue that holds no such link.
 */
export function seenAtLinkSql(work: string, venue: string): string {
  return `(SELECT sl.id FROM experience_treasures sl JOIN experiences sl_place ON sl_place.id = sl.experience_id
            WHERE sl.treasure_id = ${work} AND sl.experience_id = ${venue}
              AND ${linkSeenOnVisitSql('sl_place', 'sl')})`;
}

/**
 * What a tick gave a visit it did not have, as the answer's `Ticked`
 * (#2120, #2653): what the offer of a date after a tick reads. `visitOf` is
 * the referent (`of`, and `id`, an int expression), `name` its name and `at`
 * where the tick was, a point geometry; `venue` (an int expression) the
 * venue a work was seen at, whose list a trip on it names. NULL where the
 * tick stands nowhere: the visit is kept, and no date is offered for a tick
 * with no place to read a trip from.
 */
export function tickedJsonSql(visitOf: { of: VisitReferent; id: string }, name: string, at: string, venue = 'NULL'): string {
  return `(SELECT CASE WHEN ticked_at.at IS NOT NULL
                       THEN json_build_object('visitOf', json_build_object('of', '${visitOf.of}', 'id', ${visitOf.id}),
                                              'venueId', ${venue}, 'name', ${name},
                                              'longitude', ST_X(ticked_at.at), 'latitude', ST_Y(ticked_at.at),
                                              'stood', ${stoodJsonSql(visitOf, venue)}) END
             FROM (SELECT ${at} AS at) ticked_at)`;
}

/** A day index (`day_index()`) as its year: 372 days to a year, as the index counts them. */
const yearOfDaySql = (day: string): string => `floor(${day} / 372.0)::int`;

/**
 * When a trip on the ticked referent may be dated, as the answer's `stood`
 * (#3042): the years of each of its periods, the first and the last a trip
 * may fall in (null where the period gives no bound), and whether today is
 * one of its days, all as `trip_misfit()` reads them (`period_meets()`, a
 * period that ended on a day not known meeting every day after it began).
 * A place's and a work's venue's stood periods that name no kind
 * (`seen_within()`), a region's own period (`region_existed_within()`).
 * NULL where none is held, and a trip of any date fits. Nelson's Pillar,
 * 1809 to 1966: one span, not today.
 */
function stoodJsonSql(visitOf: { of: VisitReferent; id: string }, venue: string): string {
  const spans = (rows: string, p: string) => `(SELECT CASE WHEN count(*) > 0 THEN json_build_object(
       'spans', json_agg(json_build_object(
         'from', ${yearOfDaySql(`${p}.from_first`)},
         'until', CASE WHEN ${p}.ended THEN ${yearOfDaySql(`${p}.until_last`)} END) ORDER BY ${p}.from_first NULLS FIRST),
       'today', bool_or(period_meets(${p}.from_first, ${p}.ended, ${p}.until_last, current_day_index(), current_day_index()))) END
     FROM ${rows})`;
  if (visitOf.of === 'region') return spans(`regions stood_r WHERE stood_r.id = ${visitOf.id} AND (stood_r.from_first IS NOT NULL OR stood_r.ended)`, 'stood_r');
  const place = visitOf.of === 'work' ? venue : visitOf.id;
  return spans(`place_periods stood_p WHERE stood_p.experience_id = ${place} AND stood_p.kind_id IS NULL AND ${stoodPeriodSql('stood_p')}`, 'stood_p');
}

/**
 * The place `e` a tick gave a visit (`tickedJsonSql`). Where the tick was is
 * the point ticked, or the place's own for a tick on the place
 * (`placeStandsAtSql`), since a point of a place such as the Struve Geodetic
 * Arc can stand hundreds of kilometres from the place's own; nowhere for a
 * dispersed whole none of whose places is shown yet and whose record gives
 * no point (ADR-0210).
 */
export function tickedPlaceJsonSql(e: string, at = placeStandsAtSql(e)): string {
  return tickedJsonSql({ of: 'place', id: `${e}.id` }, `${e}.name`, at);
}

/**
 * Why a trip from the day `firstDay` to the day `lastDay` (int expressions,
 * the trip's outer days, `tripDaysOf`) does not fit what stood then
 * (#2653, #2891, ADR-0224 decision 6, ADR-0225 decisions 41 and 43), as a
 * text expression: `place` where the place `place`, or the venue of the link
 * `link`, did not stand on any of its days, `link` where the work was not at
 * the venue while it stood, `closed` where the venue was surely closed
 * whenever the work was there, `region` where the region `region` did not
 * exist on any of its days; NULL where it fits, or the trip has no date.
 * The rule is `trip_misfit()`'s (`db/init/12-visits.sql`), and read nowhere
 * else.
 */
export function tripMisfitSql(place: string, link: string, firstDay: string, lastDay: string, region = 'NULL'): string {
  return `trip_misfit(${place}, ${link}, ${region}, ${firstDay}, ${lastDay})`;
}

/** The days a tick is held to: from 1 January `FIRST_VISIT_YEAR` to today. */
const TICK_DAYS = { first: FIRST_VISIT_DAY_SQL, last: 'current_day_index()' } as const;

/**
 * Whether the place `place` (an int expression) takes a tick (ADR-0225
 * decision 44): it stood on a day from 1 January 1900 to today, as a trip
 * over those days would fit. Old St. Peter's Basilica, demolished in 1505,
 * takes none, and nor does the Jeddah Tower, which has not opened.
 */
export function tickableSql(place: string): string {
  return `${tripMisfitSql(place, 'NULL', TICK_DAYS.first, TICK_DAYS.last)} IS NULL`;
}

/**
 * Whether the region `region` (an int expression) takes a tick, as a place
 * does (`tickableSql`, ADR-0225 decisions 41 and 44): it existed on a day
 * from 1 January 1900 to today. A region of a historical view that ended in
 * 1861 takes none; Artsakh, which ended on 1 January 2024, takes one.
 */
export function regionTickableSql(region: string): string {
  return `${tripMisfitSql('NULL', 'NULL', TICK_DAYS.first, TICK_DAYS.last, region)} IS NULL`;
}

/** One end of a period as JSON, from the columns of `alias` whose names start with `end` (`from` or `until`). */
function periodEndJsonSql(alias: string, end: 'from' | 'until'): string {
  return `json_build_object('year', ${alias}.${end}_year, 'month', ${alias}.${end}_month, 'day', ${alias}.${end}_day,
                            'span', ${alias}.${end}_span, 'circa', ${alias}.${end}_circa)`;
}

/**
 * What a trip on the region `region` that does not fit is told by: the
 * region's name as `place`, and its end before the trip (`ended`) or its
 * beginning after it (`begins`), in the shape a place's facts carry them,
 * with no ending: a region's period says when and not how (#2891).
 */
function regionMisfitFactsSql(region: string, firstDay: string, lastDay: string): string {
  return `(SELECT json_build_object(
      'cause', 'region', 'place', mf_r.name, 'work', NULL, 'left', NULL, 'came', NULL, 'closure', NULL,
      'ended', CASE WHEN mf_r.ended AND mf_r.until_last < ${firstDay}
                    THEN json_build_object('until', ${periodEndJsonSql('mf_r', 'until')}, 'ending', NULL) END,
      'begins', CASE WHEN mf_r.from_first > ${lastDay}
                     THEN json_build_object('from', ${periodEndJsonSql('mf_r', 'from')},
                                            'ahead', mf_r.from_first > current_day_index()) END)
     FROM regions mf_r WHERE mf_r.id = ${region})`;
}

/**
 * What a trip that does not fit is told by (`tripMisfitSql`), as JSON, or
 * NULL where it fits: `cause`; the name of the place, or of the venue, as
 * `place`, and of the work as `work`; the place's standing that `ended`
 * before the trip and the one that `begins` after it, and whether that one
 * begins after today (`ahead`); the work's time at the venue that it `left`
 * before the trip and the one it `came` for after it; and the venue's
 * `closure` over the trip, never one of a part of it, with whether it lasts
 * past today (`ongoing`).
 * Each is the nearest to the trip, and absent where there is none. A trip on
 * the region `region` is told by the region's own facts
 * (`regionMisfitFactsSql`). Read
 * where a trip is refused and where one no longer fits (`TripsSection`),
 * which word it (`controllers/experience/tripMisfit.ts`).
 */
export function misfitFactsSql(place: string, link: string, firstDay: string, lastDay: string, region = 'NULL'): string {
  return `(SELECT CASE WHEN mf.cause = 'region' THEN ${regionMisfitFactsSql(region, firstDay, lastDay)} ELSE json_build_object(
      'cause', mf.cause,
      'place', (SELECT mf_at.name FROM experiences mf_at WHERE mf_at.id = mf.at),
      'work', (SELECT mf_work.name FROM experience_treasures mf_l JOIN treasures mf_work ON mf_work.id = mf_l.treasure_id
                WHERE mf_l.id = ${link}),
      'ended', (SELECT json_build_object('until', ${periodEndJsonSql('pe', 'until')}, 'ending', pe.ending)
                  FROM place_periods pe
                 WHERE pe.experience_id = mf.at AND pe.kind_id IS NULL AND ${stoodPeriodSql('pe')}
                   AND pe.ended AND pe.until_last < ${firstDay}
                 ORDER BY pe.until_last DESC LIMIT 1),
      'begins', (SELECT json_build_object('from', ${periodEndJsonSql('pb', 'from')}, 'property', pb.from_property,
                                          'founded', (SELECT ${periodEndJsonSql('pf', 'from')} FROM place_periods pf
                                                       WHERE pf.experience_id = mf.at AND pf.says = 'founded' AND pf.from_year IS NOT NULL LIMIT 1),
                                          'ahead', pb.from_first > current_day_index())
                   FROM place_periods pb
                  WHERE pb.experience_id = mf.at AND pb.kind_id IS NULL AND ${stoodPeriodSql('pb')}
                    AND pb.from_first > ${lastDay}
                  ORDER BY pb.from_first LIMIT 1),
      'left', (SELECT json_build_object('until', ${periodEndJsonSql('lp', 'until')}, 'ending', lp.ending)
                 FROM experience_treasure_periods lp
                WHERE lp.link_id = ${link} AND lp.ended AND lp.until_last < ${firstDay}
                ORDER BY lp.until_last DESC LIMIT 1),
      'came', (SELECT json_build_object('from', ${periodEndJsonSql('lc', 'from')})
                 FROM experience_treasure_periods lc
                WHERE lc.link_id = ${link} AND lc.from_first > ${lastDay}
                ORDER BY lc.from_first LIMIT 1),
      'closure', (SELECT json_build_object('from', ${periodEndJsonSql('pc', 'from')}, 'until', ${periodEndJsonSql('pc', 'until')},
                                           'ongoing', NOT pc.ended OR pc.until_last >= current_day_index(),
                                           'ahead', pc.from_first > current_day_index())
                    FROM place_periods pc
                   WHERE pc.experience_id = mf.at AND ${placeClosedSql('pc')} AND pc.from_year IS NOT NULL
                     AND period_meets(pc.from_first, pc.ended, pc.until_last, ${firstDay}, ${lastDay})
                     -- Named only where it is the one closure in the trip's days: of two, either may be the one that refused it.
                     AND NOT EXISTS (SELECT 1 FROM place_periods po
                                      WHERE po.experience_id = pc.experience_id AND ${placeClosedSql('po')} AND po.id <> pc.id
                                        AND po.from_year IS NOT NULL
                                        AND period_meets(po.from_first, po.ended, po.until_last, ${firstDay}, ${lastDay})))) END
    FROM (SELECT ${tripMisfitSql(place, link, firstDay, lastDay, region)} AS cause,
                 COALESCE(${place}, (SELECT mf_link.experience_id FROM experience_treasures mf_link WHERE mf_link.id = ${link})) AS at
         ) mf
   WHERE mf.cause IS NOT NULL)`;
}

/**
 * One end of a period, as the facts carry it. Every end they name is known,
 * since a trip is refused only by a date that settles it; only a closure's
 * end may have none.
 */
export interface EndDate {
  year: number;
  month: number | null;
  day: number | null;
  span: 'decade' | 'century' | 'millennium' | null;
  circa: boolean;
}

/** What a trip that does not fit is told by, as `misfitFactsSql` reads it. */
export interface MisfitFacts {
  cause: 'place' | 'link' | 'closed' | 'region';
  place: string;
  work: string | null;
  ended: { until: EndDate; ending: PlaceEnding | null } | null;
  /** `property` says whether a place opened then (`isOpening`), and `founded` when its institution was founded; a region's has neither. */
  begins: { from: EndDate; property?: string | null; founded?: EndDate | null; ahead: boolean } | null;
  left: { until: EndDate; ending: LinkEnding | null } | null;
  came: { from: EndDate } | null;
  closure: { from: EndDate; until: EndDate | { year: null }; ongoing: boolean; ahead: boolean } | null;
}

/** `misfitFactsSql` over the days a tick is held to (`tickableSql`): why the place takes no tick. */
export function tickMisfitFactsSql(place: string): string {
  return misfitFactsSql(place, 'NULL', TICK_DAYS.first, TICK_DAYS.last);
}

/** `misfitFactsSql` over the days a tick is held to (`regionTickableSql`): why the region takes no tick. */
export function regionTickMisfitFactsSql(region: string): string {
  return misfitFactsSql('NULL', 'NULL', TICK_DAYS.first, TICK_DAYS.last, region);
}
