/**
 * What an experience's lifecycle means to the people looking at it.
 *
 * Four columns can take a row off a reader's screen, and each answers a
 * question none of the others do (ADR-0025's Negative consequences say so
 * explicitly: merging any two into one predicate is forbidden, because
 * collapsing two questions into one column would make it impossible to ask
 * about either separately again):
 *
 * | column | question | who answers it |
 * |---|---|---|
 * | `stands_today`, from the place's periods | does it still stand? | the world, and a curator's *lost* |
 * | the membership's `admission` | does a kind accept it? | the kind's rule (ADR-0024) |
 * | `experience_locations.missing_since` | does its source still offer this point? | the source |
 * | the membership's `curation_state` | has anyone looked at it? | a curator (ADR-0025) |
 *
 * Two of the four live on the place's membership in a kind since #822
 * (ADR-0045 decision 4), and the fragments below ask them of the place
 * through `db/membership.ts`.
 *
 * **Every reader predicate is spelled here or in `membership.ts`, and composed
 * everywhere else** (#791). They live in `db/` rather than beside a controller
 * so the sync writers, which gate what they overwrite on the same questions,
 * import them too; a literal `curation_state <> 'pending'`, `stands_today`
 * or a read of a stood period (`says = 'stood'`) anywhere else fails the
 * backend lint.
 *
 * A place's standing is its periods (`place_periods`, ADR-0217 decision 5):
 * a run writes the ones its source reports through the gate, and a curator's
 * *lost* closes the last one (`placePeriodsWriter.ts`). Whether its source
 * still lists it is each membership's listing periods (`record_listings`,
 * ADR-0217 decision 4), from which the schema derives `source_membership`.
 * Today's lists, the map and the counts hold what stands and is listed
 * (decision 6). What no longer stands, and what a list kept outside the
 * catalogue no longer names, is in its kind's section at the end of the list
 * (decision 7, `noLongerSql`), and search finds it marked; a membership the
 * catalogue's own rule ended is in no section (ADR-0224 decision 1). Neither
 * leaves a visit: someone who saw Palmyra before 2015 saw it, and a record of
 * that cannot depend on the thing still standing.
 *
 * An object carrying only `missing_since` — flagged by a run, not yet judged —
 * looks completely ordinary here. That is the point of leaving both verdicts to
 * a curator: a source outage must not change what anyone sees.
 *
 * One of an experience's *locations* is filtered on `missing_since` even so —
 * `offeredLocationSql` below says why the two are not the same question.
 *
 * `curation_state` is the fourth, and `publishedContentSql` below says why a
 * gated source's unread rows get their own predicate rather than reusing one
 * of the first three.
 */

import {
  MEMBERSHIPS, partRecordListedSql, partRecordSql, placeOfferedSql, rowKindJoinSql,
} from './membership.js';
import { pointsShownSql, wholeFocusSql } from './placePoints.js';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';

/**
 * Hides a place that does not stand today (`stands_today`, derived from
 * `place_periods`, ADR-0217 decision 5): one that is gone (`experiences.gone`,
 * derived by `refresh_standing` in `db/init/05-time.sql`: standing periods,
 * none open), whether its run read it so (Nelson's Pillar, blown up in 1966)
 * or a curator judged it lost (the Kakhovka Dam), and one whose opening day is
 * still ahead (the Jeddah Tower, which is not gone).
 * `alias` is the `experiences` alias in the query. A membership whose own
 * standing ended, while the place stands, is the membership's own (`stands_today` on
 * a record, asked through `db/membership.ts`).
 *
 * Written as a fragment rather than a boolean because it has to go into a
 * dozen queries that already build their WHERE by concatenation, and the one
 * that forgets it is the one that offers a demolished building as a
 * destination. Returned bare, without a leading `AND`: some callers push it
 * into a conditions array and some append it to a WHERE, and a fragment that
 * suits one reads wrong in the other.
 */
export function hideLostSql(alias = 'e'): string {
  return `${alias}.stands_today`;
}

/**
 * A period that says the place, or its membership in a kind, stood (ADR-0217
 * decision 5): the only periods a place's end is read from, and what a card's
 * dates line says it was built and rebuilt by. `alias` is the `place_periods`
 * alias.
 */
export function stoodPeriodSql(alias: string): string {
  return `${alias}.says = 'stood'`;
}

/**
 * Hides a point a curator judged `lost` (ADR-0026). `alias` is the
 * `experience_locations` alias. A point has no periods of its own: whether
 * the place stands is the place's (`hideLostSql`).
 */
export function pointNotLostSql(alias = 'el'): string {
  return `${alias}.existence <> 'lost'`;
}

/**
 * Hides a point the source has stopped offering. `alias` is the
 * `experience_locations` alias.
 *
 * A location's `missing_since` is read here where an experience's is not. A
 * withdrawn point is marked rather than deleted, because deleting it would take
 * the visit record with it through the cascade, and this fragment is what keeps
 * a marked row off every list and every map as if the run had removed it.
 * Nothing here is a verdict on the place; that question is still a curator's,
 * and the row is waiting for it.
 *
 * The line is not "visits are exempt", which would be the obvious reading and
 * is wrong. It runs between two kinds of statement:
 *
 * - **removing** what a reader asked to remove is unfiltered, because a record
 *   on a point they can no longer see could otherwise never be cleared. The
 *   lookup that resolves which experience a visit belonged to goes with it.
 * - **recording** a visit was unfiltered too, on the reasoning that a reader is
 *   acting on what they were just shown. ADR-0025 ended that: an id can be
 *   guessed, and under a gate the thing being hidden is the row's *existence*,
 *   so "they were shown it" stopped being an assumption the server may make and
 *   became one it has to check. A write that verifies nothing hands back a name
 *   and manufactures a record for a row nobody was offered — measured on this
 *   branch, `mark-all` then made a badge read *visited* while hiding a point the
 *   reader could see and had not been to. So the rule is now: **adding a claim
 *   requires the row to have been showable; removing one never does.**
 *   `offeredToReaderSql` and `linkedForReaderSql` are what "showable" means, in
 *   one place, because the writers that create these rows were each fixed once
 *   and each came back carrying a different subset of the predicates.
 *
 *   The class, not a list: **any statement that records a claim about a row and
 *   answers with something about that row** belongs here — a visit, a viewed
 *   work, a seen chip, and `markNewBadgesSeen`, which returns the ids it
 *   accepted and so confirms a row exists. A list of the writers invites the
 *   one it misses, which is why the rule is stated by shape.
 * - **what the system decides on their behalf** carries the filter: every read
 *   that puts a point on screen, the per-user visited status included, and
 *   equally the count that infers from what remains whether the
 *   experience-level record should go. Both unmark handlers therefore hold an
 *   unfiltered DELETE and a filtered count, which is not an inconsistency but
 *   this line drawn through one handler.
 *
 * The per-user visited status is the case that shows why: a component the source
 * moved is a withdrawal plus an insert — a coordinate merely rewritten inside ten
 * metres is not, since ADR-0027 — so leaving withdrawn rows in would put the same
 * place on screen twice and disagree with every other count of it.
 *
 * **`existence` joins it with the verdicts (ADR-0026).** A point a curator has
 * declared gone from the world must stay off the map even when the source starts
 * offering it again — and the source doing so is not hypothetical, it is the
 * flapping case of #543. Without this term the run's `returned` arm would clear
 * `missing_since`, and a demolished component would come back. It is the same pair
 * an experience already carries — `hideLostSql` beside the one-direction membership
 * restore — so the two layers answer the two questions the same way: a listing is
 * evidence about the source's list, never about whether the thing still stands.
 *
 * `source_membership` is deliberately *not* here, exactly as it is not in an
 * experience's reads: `former` says the source stopped listing it, and hiding on
 * that would let a curator's reading of a list remove a place that is still there.
 * What keeps a `former` point off the map is its `missing_since`, which the verdict
 * leaves standing.
 *
 * A point folded into another place's point by a merge (`merged_into_id`, ADR-0086)
 * is that point now, and is offered once, as it.
 */
export function offeredLocationSql(alias = 'el'): string {
  return `${alias}.missing_since IS NULL AND ${pointNotLostSql(alias)} AND ${alias}.merged_into_id IS NULL`;
}

/**
 * Whether the record `e` is shown by its parts (ADR-0218 decision 2): a record
 * of shape `none` that has parts, a serial World Heritage site, which has no
 * pin of its own and is framed, counted and drawn as its parts. Asked of the
 * shape alone, a column of the row a read already holds: the one record of
 * shape `none` there is today is one its parts gave that shape
 * (`default_shape()`, `db/init/08-ground.sql`). The parts test joins it here,
 * in one place, with the first record of shape `none` that has none.
 *
 * **Spelled here and composed everywhere else**: a test of `shape`, or of a
 * missing coordinate read as one, fails the backend lint in any other module.
 */
export function shownByPartsSql(e = 'e'): string {
  return `${e}.shape = 'none'`;
}

/**
 * Whether the record `e` has a pin (ADR-0218 decisions 5 and 11): a point a
 * marker, a distance or a fly-to can stand on. Every shape but `none` has one,
 * derived by `place_ground()` (`db/init/08-ground.sql`): the coordinate, else a
 * point on the place's own outline or line, as the Øresund Bridge, which holds
 * its line and no coordinate, is pinned on its deck. The other half of the
 * question a missing coordinate used to answer, spelled here alone.
 */
export function hasPinSql(e = 'e'): string {
  return `${e}.pin IS NOT NULL`;
}

/**
 * What the pin of the record `e` stands on when it holds no coordinate: 'outline'
 * or 'line', as `ground_drawn()` (`db/init/08-ground.sql`) picks by the shape,
 * so the Forth Bridge, a line that also holds its World Heritage outline, is
 * pinned on its deck and says so; NULL where the pin is its coordinate or it has
 * none (ADR-0218 decisions 5 and 6). Such a point is no source's coordinate, so
 * a surface that shows it credits OpenStreetMap's contributors (ADR-0235).
 */
export function pinGroundSql(e = 'e'): string {
  return `CASE WHEN ${e}.location IS NULL THEN CASE ${e}.shape WHEN 'area' THEN 'outline' WHEN 'line' THEN 'line' END END`;
}

/**
 * Whether the record `e` stands on its own outline or line in place of a
 * coordinate (ADR-0218 decision 5): an area or a line drawn as itself from
 * `shape_min_zoom`, and a pin below it. `place_ground()` sets `extent`
 * exactly there, so Naqsh-e Jahan Square and the Øresund Bridge answer true,
 * and Palace Square, holding its coordinate until its outline arrives, false.
 */
export function standsOnGroundSql(e = 'e'): string {
  return `${e}.extent IS NOT NULL`;
}

/**
 * Whether a map draws the record `e` as its ground from a zoom: a place that
 * stands on its own outline or line (`standsOnGroundSql`), and a serial object
 * whose outline is drawn under its parts' pins (ADR-0239), the Berlin
 * Modernism Housing Estates, which holds no `extent` and no pin.
 * `place_ground()` sets `shape_min_zoom` exactly there.
 */
export function drawsItsGroundSql(e = 'e'): string {
  return `${e}.shape_min_zoom IS NOT NULL`;
}

/**
 * A point the place `e` stands at, as a geometry expression: its pin. A
 * record shown by its parts has none (ADR-0218), and stands at the point it
 * would take back were it to hold a coordinate again (`place_reference_point()`,
 * `db/init/08-ground.sql`: a curator's claimed point, else its kind records'
 * reported point, the World Heritage list's most central component first),
 * else at a point it shows; NULL where it has none of them. Where a tick on
 * the place is (`db/visits.ts`), and the point a membership separated from it
 * takes where the membership's own view gives none (`insertSeparatedExperience`).
 */
export function placeStandsAtSql(e: string): string {
  return `COALESCE(${e}.pin,
    place_reference_point(${e}.id, ${e}.claimed_location),
    (SELECT stands_el.location FROM ${pointsShownSql(`${e}.id`, 'stands_el')}
      WHERE ${offeredLocationSql('stands_el')} ORDER BY stands_el.id LIMIT 1))`;
}

/**
 * Where a reader is told a place is, as three select-list columns:
 * `longitude`, `latitude` and `focus` (#2122).
 *
 * **A record shown by its parts has no coordinate** (ADR-0205, ADR-0218;
 * `shownByPartsSql`): a serial World Heritage site, which is its places. Seville's site is the cathedral, the Alcázar and the Archivo de
 * Indias, and no point of it stands for the other two. Its row answers null on
 * both axes, and as `focus` the frame of the places this caller is shown of it
 * (`wholeFocusSql`), which a map frames it by while it holds none of them. A
 * whole that shows no place answers null in all three and frames nothing.
 *
 * **Any other place is at the point of it nearest its pin** (ADR-0028
 * decision 2; `hasPinSql`), an area with parts included, which a traveller
 * stands inside: its own coordinate where that is one of its points, which is
 * nearly every place, and otherwise the nearest of them, as for a work cast in
 * several editions. Nearest rather than "the coordinate where it matches a
 * point within ten metres": that rule is discontinuous, and a coordinate a few
 * hundred metres off a point sent a reader to another point. A place with no
 * point a reader may see stays at its pin.
 *
 * **Nearest in metres, on `geography`, never in degrees.** `<->` on
 * `geometry(Point,4326)` is planar: a degree of longitude counts as a degree
 * of latitude, which far from the equator picks a point further away. The
 * cast also keeps two points either side of 180° from measuring 358° apart.
 * It is the rule `locationIncoming`'s `metresBetween` and the medoid in
 * `medoidOf` (`sync/anchorPoint.ts`) follow too.
 *
 * **`el.id` breaks ties, because the nearest point is two evaluations.** The
 * subquery is interpolated once per axis, each its own SubPlan, so without a
 * total order two points equidistant from the coordinate could give the
 * longitude of one and the latitude of the other: a coordinate at neither.
 *
 * The points considered are the ones this caller may see, which is why the
 * gate on unread rows is a parameter: the caller names the placeholder its own
 * query binds `maySeeUnread` to, as `experienceLocationController` gates this
 * same table for this same reader. `getExperience` relaxes `curation_state`
 * for a curator whose scope reaches the row (ADR-0025), who is deciding where
 * publishing will put the pin, or how far a whole's places reach. A point its
 * source stopped offering, or one a curator recorded as gone, stays excluded
 * for everyone.
 *
 * Scalar subqueries rather than a lateral join, so the fragment drops into a
 * select list without touching a caller's FROM or GROUP BY.
 */
export function readerPositionSql(alias = 'e', maySeeUnreadParam?: string): string {
  const shown = (point: string) => `${offeredLocationSql(point)} AND ${maySeeUnreadParam
    ? `(${maySeeUnreadParam}::boolean OR ${publishedContentSql(point)})`
    : publishedContentSql(point)}`;
  const place = `${alias}.id`;
  const nearestPlace = `(SELECT el.location FROM ${pointsShownSql(place, 'el')}
      WHERE ${shown('el')}
      ORDER BY el.location::geography <-> ${alias}.pin::geography, el.id
      LIMIT 1)`;
  return `CASE WHEN ${hasPinSql(alias)} THEN ST_X(COALESCE(${nearestPlace}, ${alias}.pin)) END as longitude,
      CASE WHEN ${hasPinSql(alias)} THEN ST_Y(COALESCE(${nearestPlace}, ${alias}.pin)) END as latitude,
      CASE WHEN ${shownByPartsSql(alias)} THEN ${wholeFocusSql(place, shown)} END as focus`;
}

/**
 * Columns a card needs to label what it is showing.
 *
 * `gone` (`experiences.gone`) travels even where a place that is gone is filtered
 * out: the same select feeds visit history, where it is not. `missing_since` travels for a
 * different reason — a curator correcting a verdict has to send the row as they
 * saw it, flag included, and inferring it from the verdict would be an
 * assumption where the truth is one column away.
 */
export function lifecycleSelectSql(alias = 'e'): string {
  return `${alias}.source_membership, ${alias}.gone, ${alias}.missing_since`;
}

/**
 * The by-id reads' gate. A curator or admin whose scope reaches the place
 * (`maySeeExpr`, a boolean parameter) is served it whatever its memberships say:
 * unread (ADR-0025) or refused (ADR-0222), since the Curate dialog of an arrival
 * turned away is where a curator checks the call. The place has to hold a
 * membership of any admission, or be a part of a whole that does, so the card
 * has a kind to name; a place a merge folded into another holds none, and its
 * id answers with the survivor. Everyone else is
 * served a place only where a membership offers it, as the lists do
 * (`placeOfferedSql`, #1275), so a reader following a list to a
 * card and a reader opening a card by its id get the same answer, and a refused
 * place answers a reader 404 (ADR-0024).
 *
 * A part of a serial site holds no membership of its own (ADR-0100 decision
 * 2) and is served to a reader where its whole is (`partOfferedSql`).
 */
export function readableByIdSql(maySeeExpr: string, alias = 'e'): string {
  const held = `(EXISTS (SELECT 1 FROM ${MEMBERSHIPS} hm WHERE hm.experience_id = ${alias}.id AND hm.kind_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM experience_parts hp JOIN ${MEMBERSHIPS} hwm ON hwm.experience_id = hp.whole_id AND hwm.kind_id IS NOT NULL
                WHERE hp.part_id = ${alias}.id))`;
  return `((${maySeeExpr} AND ${held}) OR ${placeOrPartOfferedSql(alias)})`;
}

/** A point a reader is shown: offered, and read or published unread. */
export const shownPointSql = (el: string): string => `${offeredLocationSql(el)} AND ${publishedContentSql(el)}`;

/**
 * A part of a serial site a reader may be sent to (ADR-0100 decision 2): it
 * carries no membership for its whole's kind, so it is offered where its whole
 * is offered and its own point is one a reader may be shown — the Temple of
 * Karnak while Ancient Thebes is offered and UNESCO still lists the temple.
 *
 * Composed into the by-id reads and the claims a reader records about one
 * place, never into a set: a part is reached through its whole, and no list,
 * count, search or map offers it as a place of its own until it holds a kind
 * of its own (Google's rule for a sub-destination, ADR-0100 decision 2).
 *
 * A part is shown while a point of its own is one a reader is shown, and a
 * serial site's part only while its record in the site shows it too
 * (`partRecordListedSql`, ADR-0213): read, not turned down and not judged
 * former, since a line the list stopped giving shows its part until a curator
 * answers (ADR-0216). The point stays asked while the record follows the points: a
 * curator's *lost* on a line point, and a merge folding every line point, are
 * written on the point, which the record does not follow. A part no source
 * records in a whole, one a curator's word or a Wikidata statement made, is
 * shown by its point alone.
 */
export function partOfferedSql(alias = 'e'): string {
  return `EXISTS (SELECT 1 FROM experience_parts po
        JOIN experiences pw ON pw.id = po.whole_id
       WHERE po.part_id = ${alias}.id AND ${placeOfferedSql('pw')}
         AND EXISTS (SELECT 1 FROM experience_locations pel
                      WHERE pel.experience_id = po.part_id AND ${shownPointSql('pel')})
         AND COALESCE(
           (SELECT ${partRecordListedSql('po_rec')} FROM ${MEMBERSHIPS} po_rec
             WHERE po_rec.experience_id = po.part_id AND po_rec.whole_id = po.whole_id AND ${partRecordSql('po_rec')}
             LIMIT 1),
           TRUE))`;
}

/**
 * A part a reader may be shown, by its record in its whole (ADR-0213): read
 * or published unread, not turned down, not judged former
 * (`partRecordListedSql`), and the part still in the world. `rec` is a part's
 * record (`partRecordSql`), `part` the part's `experiences` alias.
 */
export function partRecordShownSql(rec: string, part: string): string {
  return `${partRecordListedSql(rec)} AND ${hideLostSql(part)}`;
}

/**
 * Offered in a kind of its own, or as a part of a place that is: a place a
 * reader is shown, a serial site's part through its site (ADR-0100), and the
 * place a reader may record a claim about — a visit — by its id. A visit to the
 * Temple of Karnak is the traveller's own record of the part (ADR-0100
 * decision 5).
 */
export function placeOrPartOfferedSql(alias = 'e'): string {
  return `(${placeOfferedSql(alias)} OR ${partOfferedSql(alias)})`;
}

/**
 * Has anyone looked at this row? — asked of a content row — a location, a
 * treasure link, a treasure — rather than of the experience that holds it,
 * whose unread half `placeOfferedSql` asks through its
 * memberships (ADR-0025).
 *
 * A separate fragment from the place's rather than a shared one taking
 * any alias, because a call site should read as what it gates: a content
 * row's state is its own, and ADR-0025's split is load-bearing precisely
 * because of this — a published museum may hold newly-written, unread
 * paintings, and gating only the museum's row would publish them the moment
 * a run wrote them, through the one table the gate never reached.
 */
export function publishedContentSql(alias: string): string {
  return `${alias}.curation_state <> 'pending'`;
}

/**
 * Everything that must be true of a location before a reader may claim a visit
 * to it: the catalogue accepts its experience, a curator has passed that
 * experience, the source still offers the point, and a curator has passed the
 * point.
 *
 * Composed rather than left to each call site, and the reason is a measurement
 * rather than taste: the four writers that create these rows were each fixed
 * once during ADR-0025's review, and three of them came back carrying three of
 * the four predicates — a different one missing each time. Four separate calls
 * invite three. One call cannot be partly written.
 *
 * The **experience's** standing is deliberately absent, matching the by-id reads:
 * a place that no longer stands is still somewhere a traveller went, and the record
 * of having been there is the one thing that outlives it.
 *
 * A **point's** own `existence` does appear, since ADR-0026, because it arrives
 * inside `offeredLocationSql` — and the two are not the same claim. The exemption
 * above is about the object a visit is remembered against; this is about whether a
 * component is somewhere a reader may be sent, and a curator who has said a
 * component is demolished has answered that. The visit is untouched either way:
 * removing one runs unfiltered, as the note on that fragment sets out.
 */
export function offeredToReaderSql(experienceAlias = 'e', locationAlias = 'el'): string {
  return [
    placeOfferedSql(experienceAlias),
    offeredLocationSql(locationAlias),
    publishedContentSql(locationAlias),
  ].join(' AND ');
}

/**
 * `offeredToReaderSql` for a traveller's own claim about one place: the place
 * may also be a part of a serial site, offered where its whole is
 * (`placeOrPartOfferedSql`, ADR-0100), so a tick on the Temple of Karnak's point
 * is answered under the temple as well as under Ancient Thebes.
 */
export function claimableToReaderSql(experienceAlias = 'e', locationAlias = 'el'): string {
  return [
    placeOrPartOfferedSql(experienceAlias),
    offeredLocationSql(locationAlias),
    publishedContentSql(locationAlias),
  ].join(' AND ');
}

/**
 * Membership a reader can see: a point of the place that this reader may be
 * shown lies in this region, or a curator put the place here by hand.
 * `membershipAlias` is the `experience_regions` alias.
 *
 * The row says so itself (`listing`, ADR-0197). Placement writes a place's rows
 * from every offered point it shows, unread ones included, on purpose: ADR-0025
 * decision 5 holds contents by writing them invisible rather than by withholding
 * them, and a `pending` point that went unplaced would leave the region curator
 * who has to answer for it with an empty queue. `refresh_place_regions()` marks
 * each row with whether a point a reader may be shown is what put it there
 * (`offered`), the same pair every reader-facing read of a point carries
 * (`offeredLocationSql`, `publishedContentSql`), so a region's read asks the
 * row rather than walking the place's points into the point rows for each.
 *
 * Malta's Ċentrali is the shape of it. The Megalithic Temples are six temples
 * across four of Malta's five regions, and Ċentrali is the one they are not in.
 * Let a gated run add a seventh component there: placement gives the site a row
 * in Ċentrali, marked `scope` while the component is unread, so the region's
 * list leaves the site out until a curator publishes the temple, and the
 * publish turns the row `offered` (the trigger on the point's state). A list
 * entry with no pin never forms. A place none of whose points a reader may see
 * is `fallback` everywhere, listed for curators only.
 *
 * A **manual** row is always `offered` (a check on the table): a curator adding
 * a place to a region is saying it belongs here, which is how a place whose only
 * point falls just outside the boundary (#469) or lies offshore (#470) reaches a
 * region's list at all. The remedy for such a claim that should not stand is
 * `removeExperienceFromRegion`, which deletes a row of either type.
 *
 * The curator's side reads every row: the queue's own scope reads
 * (`experienceScope.ts`, `reviewQueueContext.ts`, `publishWaitingController.ts`)
 * read the place's rows whatever they say, which is what puts the unread point
 * in front of the curator who is being asked about it.
 */
export function readerRegionMembershipSql(membershipAlias = 'er'): string {
  return `${membershipAlias}.listing = 'offered'`;
}

/**
 * The place `experienceAlias` is in one of the regions `regionsSql` selects
 * (`SELECT id FROM descendant_regions`), by `readerRegionMembershipSql`: the
 * membership asked of the place, once, for a read that counts or groups places
 * rather than listing region rows.
 *
 * Why the place and not the row: placement writes a place into every ancestor
 * of the region that holds its point, and the places waiting for a curator
 * too (ADR-0025 decision 5), so a large region holds several rows per place,
 * most of them for places no reader sees. Joined, the conditions on the place
 * itself (offered, crowded out, rejected) are asked once per row; asked of the
 * place, once per place (#2283).
 */
export function placedInReaderRegionsSql(regionsSql: string, experienceAlias = 'e'): string {
  const place = `${experienceAlias}.id`;
  return `EXISTS (SELECT 1 FROM experience_regions er
                   WHERE er.experience_id = ${place} AND er.region_id IN (${regionsSql})
                     AND ${readerRegionMembershipSql('er')})`;
}

/**
 * A link the source still places here, today or as a work that left on a
 * stated day (#2622): what a curator answers, corrects and publishes, since a
 * museum's "No longer here" shows such a link once it is passed. Readers of
 * what hangs today ask `offeredLinkSql`. `alias` is the `experience_treasures`
 * alias.
 */
export function placedLinkSql(alias = 'et'): string {
  return `${alias}.missing_since IS NULL`;
}

/**
 * Hides a link the source has stopped placing here, and a work that is not
 * here today (`here_today`, derived from the link's periods, #2622): The
 * Concert, stolen from the Gardner in 1990, is in the museum's "No longer
 * here", never among its works. `alias` is the `experience_treasures` alias.
 *
 * The treasures half of `offeredLocationSql` (ADR-0044): a run that saw enough
 * of the works its museums hold marks the link of a work it now places elsewhere
 * or nowhere, and every reader-facing read of a museum's works carries this so
 * the work leaves the wall the run says it left. One term rather than a point's
 * two, because nobody declares a work gone from the world through its link —
 * the work is global and the link only says "here". A curator's widening of
 * the gate does not widen this: the mark is not an unread row waiting on a
 * verdict, it is the source's own list.
 *
 * Deliberately not read by the two lookups that merely *locate* a global work
 * through any link it has — `recordedTreasureSql` and the credit-waiting
 * assertion — since a held proposal about the work's own fields stays
 * publishable wherever the work now hangs.
 */
export function offeredLinkSql(alias = 'et'): string {
  return `${placedLinkSql(alias)} AND ${alias}.here_today`;
}

/**
 * Whether the link stood on `day`, a day index in the count `periodOf`
 * (`@tyr/shared/lifetime`) and the schema's `date_first` order days by
 * (ADR-0217 decision 4): a link with no period stands at every date, one with
 * a period that may meet the day stands then. The Gardner held *The Concert*
 * and *The Storm on the Sea of Galilee* in 1985 and neither in 2000. A link
 * the source no longer places is out at every date. Read as of a date; no
 * screen picks one yet (#2008).
 */
export function linkStoodOnSql(alias: string, day: string): string {
  return `(${placedLinkSql(alias)}
          AND (NOT EXISTS (SELECT 1 FROM experience_treasure_periods lp WHERE lp.link_id = ${alias}.id)
               OR EXISTS (SELECT 1 FROM experience_treasure_periods lp
                           WHERE lp.link_id = ${alias}.id
                             AND period_meets(lp.from_first, lp.ended, lp.until_last, ${day}, ${day}))))`;
}

/**
 * How many museums hang this work.
 *
 * A work is one row shared by every venue that holds it (ADR-0025 decision 2),
 * so the row a correction changes is the row all of them carry — *The Great
 * Wave off Kanagawa* is one row and eleven museums, each holding an impression
 * of the same print. The screen that corrects a work has to say that before the
 * curator presses Save, not report it afterwards, which is why the count is
 * carried on the reads that list works rather than answered by the edit.
 *
 * **This counts where the work hangs, not who can see it today**, and the
 * difference is a decision rather than an omission. Only links the source still
 * places are counted (ADR-0044): a run that says the work is no longer on that
 * wall is saying it does not hang there, which is a fact about the world. The
 * reader-facing predicates the call sites apply beside this one — a refused
 * museum (ADR-0024), an unread arrival, an unread link or work — are not
 * applied, because none of them is about the work hanging anywhere: they are
 * about whether this catalogue is currently showing that museum. A print in a
 * museum a curator has refused still hangs there, and a correction to the row is
 * what that museum carries the moment it is shown again.
 *
 * So the number is stable under curation and true of the world, which is what
 * makes it checkable by the person reading it — and the screen says "hangs in
 * eleven museums… they share one row", never "eleven museums will show it",
 * since the second would be a claim about visibility that this does not measure.
 *
 * One question, one fragment, so the object screen, the map's card and the
 * review page cannot come to different numbers for the same work.
 *
 * `alias` is the `treasures` alias whose row is being counted for.
 */
export function venueCountSql(alias = 't'): string {
  return `(SELECT COUNT(*)::int FROM experience_treasures venues
            WHERE venues.treasure_id = ${alias}.id AND ${offeredLinkSql('venues')})`;
}

/**
 * Which museums hang this work — the rows `venueCountSql` counts, named.
 *
 * A count says how far a correction reaches and names nothing a curator can
 * check: "this work hangs in 2 museums" above a form is a claim about two rows
 * the screen does not show. So the curator's reads carry each one — its id,
 * its name, the kind it is listed under, the source's own id for the place,
 * and whether readers are shown the work there today.
 *
 * `externalId` is what lets a screen tell two museums from one place listed
 * twice: until a place several kinds admit is one row (#755), the Capitoline
 * Museums stand as an Art Museums row and an Archaeology row with one
 * Wikidata item between them, and a work linked to both hangs in one museum.
 *
 * `onShow` is the reader's question — the venue is offered, the link has been
 * passed and the work itself has — which the count deliberately does not ask.
 * It is what tells an unread link to a work nobody has seen from an unread
 * link to a work readers already see in another list.
 *
 * **For a curator's read only.** The list names venues whatever their state —
 * a refused museum, an arrival nobody has passed — which is right on a screen
 * that corrects the row all of them carry and a leak on one a reader is
 * served. A reader-facing read carries the count, or this behind the boolean
 * that widens its gate.
 *
 * `alias` is the `treasures` alias whose row is being asked about.
 */
export function venuesSql(alias = 't'): string {
  return `(SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'id', venue.id,
                    'name', venue.name,
                    'kind', venue_kind.name,
                    'externalId', venue.external_id,
                    'onShow', ${linkedForReaderSql('venue', 'venues')} AND ${publishedContentSql(alias)}
                  ) ORDER BY venue.name, venue.id), '[]'::jsonb)
             FROM experience_treasures venues
             JOIN experiences venue ON venue.id = venues.experience_id
             ${rowKindJoinSql('venue', 'venue_membership', 'venue_kind')}
            WHERE venues.treasure_id = ${alias}.id AND ${offeredLinkSql('venues')})`;
}

/**
 * The same question for a work: may a reader claim to have looked at this one,
 * in this experience? `experience_treasures` is the row that says the work is on
 * show here, so it carries its own state beside the container's — a published
 * museum can hold a link nobody has passed — and, since ADR-0044, the source's
 * own word on whether the work is still here.
 *
 * `treasures.curation_state` is not here: it belongs to the work globally rather
 * than to its being shown in this venue, so a call site that needs it says so
 * with `publishedContentSql('t')` beside this — which the treasure lookup does.
 */
export function linkedForReaderSql(experienceAlias = 'e', linkAlias = 'et'): string {
  return [
    placeOfferedSql(experienceAlias),
    publishedContentSql(linkAlias),
    offeredLinkSql(linkAlias),
  ].join(' AND ');
}

/**
 * Whether a reader may record having seen the work at the place: what
 * `linkedForReaderSql` asks, or, for a work in the place's "No longer here"
 * (#2622), that it was there on a day since 1900 (`FIRST_VISIT_YEAR`, ADR-0225
 * decision 44). A traveller who saw *The Concert* at the Gardner in 1985 ticks
 * it there; nobody ticks a work that left the National Gallery in 1897.
 */
export function linkSeenOnVisitSql(experienceAlias = 'e', linkAlias = 'et'): string {
  return `${placeOfferedSql(experienceAlias)} AND ${publishedContentSql(linkAlias)} AND ${placedLinkSql(linkAlias)}
          AND (${linkAlias}.here_today OR EXISTS (
                 SELECT 1 FROM experience_treasure_periods lp
                  WHERE lp.link_id = ${linkAlias}.id
                    AND (lp.until_last IS NULL OR lp.until_last >= date_first(${FIRST_VISIT_YEAR}, NULL, NULL, NULL))))`;
}
