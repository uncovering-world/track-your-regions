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
 * | the membership's `missing_since` | does its source still list it? | the source |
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
 * `curation_state` is the fourth, and `publishedContentSql` below says why a
 * gated source's unread rows get their own predicate rather than reusing one
 * of the first three.
 */

import {
  CURATOR_SOURCE_ID, MEMBERSHIPS, listKeptOutsideSql, membershipCrowdedSql, membershipListedSql, membershipOfferedSql,
  partRecordListedSql, partRecordSql, placeOfferedSql, rowKindJoinSql,
} from './membership.js';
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
 * Whether the record `e` is a confirmed series (ADR-0250 decision 1): a
 * curator pinned its shape `none`, from the series card's *A group of places*
 * or the shape menu's *Shown by its parts*, and it holds no class item. The
 * Catacombs of Rome, with or without a part yet. Or the World Heritage list
 * answered its series question *A group of places*, which pins nothing
 * (ADR-0260): Hadrian's Wall, of its 182 listed stretches.
 */
export function confirmedSeriesSql(e = 'e'): string {
  return `((${e}.shape_pinned_by IS NOT NULL AND ${shownByPartsSql(e)}
            OR EXISTS (SELECT 1 FROM experience_series_proposals listed
                        WHERE listed.experience_id = ${e}.id AND listed.answer = 'series' AND listed.answered_by_catalogue))
           AND ${e}.class_item IS NULL)`;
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

/**
 * A part of a serial site a reader may be sent to (ADR-0100 decision 2): it
 * carries no membership for its whole's kind, so it is offered where its whole
 * is offered and it has a pin a reader may be shown — the Temple of Karnak
 * while Ancient Thebes is offered and UNESCO still lists the temple.
 *
 * Composed into the by-id reads and the claims a reader records about one
 * place, never into a set: a part is reached through its whole, and no list,
 * count, search or map offers it as a place of its own until it holds a kind
 * of its own (Google's rule for a sub-destination, ADR-0100 decision 2).
 *
 * A part is shown while it has a pin and stands (ADR-0218 decision 5,
 * `hideLostSql`), and a part a record places in its whole only while that
 * record shows it too (`partRecordListedSql`, ADR-0213): read, not turned
 * down and not judged former, since a line the list stopped giving shows its
 * part until a curator answers (ADR-0216). A part no record places in its
 * whole, one a Wikidata statement made, is shown by its pin alone. And a part
 * no source has a read record of is not shown (`partReadSql`): an arrival a
 * curator named a part before anyone passed it waits.
 */
export function partOfferedSql(alias = 'e'): string {
  return `EXISTS (SELECT 1 FROM experience_parts po
        JOIN experiences pw ON pw.id = po.whole_id
       WHERE po.part_id = ${alias}.id AND ${placeOfferedSql('pw')}
         AND ${hasPinSql(alias)} AND ${hideLostSql(alias)} AND ${partReadSql(alias)}
         AND COALESCE(
           (SELECT ${partRecordListedSql('po_rec')} FROM ${MEMBERSHIPS} po_rec
             WHERE po_rec.experience_id = po.part_id AND po_rec.whole_id = po.whole_id AND ${partRecordSql('po_rec')}
             LIMIT 1),
           TRUE))`;
}

/**
 * Whether some source's record of the part is read (#2652): one not waiting
 * for a curator, of any source but the curators', whose word that it is a
 * part says nothing of whether it was read. A part with records all waiting,
 * an arrival nobody passed, is not shown; one with none, a part of no source,
 * is. `whole_leaves_expected()` asks the same, for a whole's leaves.
 */
function partReadSql(part: string): string {
  return `COALESCE((SELECT bool_or(read_rec.curation_state <> 'pending') FROM ${MEMBERSHIPS} read_rec
     WHERE read_rec.experience_id = ${part}.id AND read_rec.source_id <> ${CURATOR_SOURCE_ID}), TRUE)`;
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
 * A component a curator is asked about by its record: which item it is,
 * where it stands. One a reader is shown (`partRecordShownSql`), a site's own
 * line or a part, `place` the record's place; and one whose line the list
 * still gives, since a withdrawn line asks the withdrawn card's question
 * first, and an unread or refused part asks nothing about its identity.
 */
export function componentRecordAskedSql(rec: string, place: string): string {
  return `${partRecordShownSql(rec, place)} AND ${rec}.missing_since IS NULL`;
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
 * A leaf a whole a reader is shown draws as one of its places, at any depth
 * (`whole_leaves.offered`, ADR-0206): an Oshino Hakkai pond on Fujisan's card
 * once Oshino Hakkai is a whole of its own that no kind holds, where
 * `partOfferedSql`, which asks the pond's own whole, finds none offered. The
 * whole is asked as *Mark all* asks the object (`placeOrPartOfferedSql`), and
 * the leaf as the card draws it, by its pin: a leaf with none is on no card.
 */
export function leafOfferedSql(alias = 'e'): string {
  return `EXISTS (SELECT 1 FROM whole_leaves lo_wl JOIN experiences lo_w ON lo_w.id = lo_wl.whole_id
       WHERE lo_wl.leaf_id = ${alias}.id AND lo_wl.offered AND ${hasPinSql(alias)} AND ${placeOrPartOfferedSql('lo_w')})`;
}

/**
 * The place a traveller may record a claim about by its id — a tick, its
 * untick, a trip, the Undo of an untick: one a reader is shown, on its own or
 * as a part (`placeOrPartOfferedSql`), or a leaf a card they are shown lists
 * among its places (`leafOfferedSql`). Every pin a card's list ticks one by
 * one is one *Mark all* marks with the rest.
 */
export function placeClaimableSql(alias = 'e'): string {
  return `(${placeOrPartOfferedSql(alias)} OR ${leafOfferedSql(alias)})`;
}

/**
 * Has anyone looked at this row? — asked of a content row — a treasure link,
 * a treasure — rather than of the experience that holds it,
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
 * Membership a reader can see: something of the place that this reader may
 * be shown lies in this region, or a curator put the place here by hand.
 * `membershipAlias` is the `experience_regions` alias.
 *
 * The row says so itself (`listing`, ADR-0197). Placement writes a place's rows
 * from all its ground, a serial site's unread parts included, on purpose:
 * ADR-0025 decision 5 holds contents by writing them invisible rather than by
 * withholding them, and an unread part that went unplaced would leave the
 * region curator who has to answer for it with an empty queue.
 * `refresh_place_regions()` (`db/init/09-placement.sql`) marks each row with
 * whether a holder a reader may be shown is what put it there (`offered`), so
 * a region's read asks the row rather than walking the place's parts.
 *
 * Malta's Ċentrali is the shape of it. The Megalithic Temples are six temples
 * across four of Malta's five regions, and Ċentrali is the one they are not in.
 * Let a gated run add a seventh component there: placement gives the site a row
 * in Ċentrali, marked `scope` while the component is unread, so the region's
 * list leaves the site out until a curator publishes the temple, and the
 * publish turns the row `offered`. A place nothing of which a reader may see
 * is `fallback` everywhere, listed for curators only.
 *
 * A **manual** row is always `offered` (a check on the table): a curator adding
 * a place to a region is saying it belongs here, which is how a place whose
 * pin falls just outside the boundary (#469) or lies offshore (#470) reaches a
 * region's list at all. The remedy for such a claim that should not stand is
 * `removeExperienceFromRegion`, which deletes a row of either type.
 *
 * The curator's side reads every row: the queue's own scope reads
 * (`experienceScope.ts`, `reviewQueueContext.ts`, `publishWaitingController.ts`)
 * read the place's rows whatever they say, which is what puts the unread part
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
 * of the region that holds its ground, and the places waiting for a curator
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
 * Whether the region `r` is on its world view's counting layer (ADR-0219
 * decision 3, #2653): the one layer a traveller's visits to regions are
 * counted on. Until a canon marks its own (#587), that layer is the leaves of
 * the view on screen, so a tick on Toscana counts and a tick on France, which
 * has regions under it, is "somewhere in France". The canon changes this one
 * body when it brings its mark. `r` is the `regions` alias.
 */
export function countedRegionSql(r = 'r'): string {
  return `${r}.is_leaf`;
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
 * A link the source's own list still gives (ADR-0044): a run that saw enough
 * of the works its museums hold marks the link of a work it now places elsewhere
 * or nowhere, and every reader-facing read of a museum's works carries this so
 * the work leaves the wall the run says it left. One term, because nobody
 * declares a work gone from the world through its link —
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
 * The days a read as of a past date asks about (ADR-0217 decision 6, #2653):
 * two int expressions, the first and the last day the date may be, in the
 * count `date_first` and `date_last` order days by. A traveller's year is
 * every day of it (`yearDaysSql`). Today is no `ReadDays`: a read of today
 * passes none and asks the derived columns (`membershipShownSql`).
 */
export interface ReadDays {
  first: string;
  last: string;
}

/**
 * Every day of the year bound as `param`, a placeholder such as `$5`: 1
 * January to 31 December. A trip's year is the traveller's own data, so it is
 * always a bound parameter and never text of a statement.
 */
export function yearDaysSql(param: string): ReadDays {
  return { first: `day_index(${param}::int, 1, 1)`, last: `day_index(${param}::int, 12, 31)` };
}

/**
 * The stood periods of membership `alias`'s place at one level, as the FROM
 * item `p` (`sp` unless named): those that name no kind (`place`), or those of the membership's
 * own kind (`kind`), as the Rodin Gallery's as an art museum, which ended on
 * 31 August 2016.
 */
function stoodAtSql(alias: string, level: 'place' | 'kind', p = 'sp'): string {
  const ofLevel = level === 'place' ? `${p}.kind_id IS NULL` : `${p}.kind_id = ${alias}.kind_id`;
  return `place_periods ${p} WHERE ${p}.experience_id = ${alias}.experience_id AND ${ofLevel} AND ${stoodPeriodSql(p)}`;
}

/**
 * No stood period of membership `alias`'s place at `level`, or one that may
 * meet the days by its outer days: its place, or its standing in its kind,
 * may have stood on one of them.
 */
export const stoodAtLevelOnDaysSql = (alias: string, level: 'place' | 'kind', days: ReadDays) =>
  `(NOT EXISTS (SELECT 1 FROM ${stoodAtSql(alias, level)})
    OR EXISTS (SELECT 1 FROM ${stoodAtSql(alias, level)}
                 AND period_meets(sp.from_first, sp.ended, sp.until_last, ${days.first}, ${days.last})))`;

/**
 * The place of membership `alias` may have stood on one of the days, and stood
 * in the membership's kind: the twin of the membership's `stands_today` for a
 * past date. Each level is its stood periods, compared by their outer days, so
 * a date that does not settle the question offers the place (ADR-0217
 * decision 6), and a level with no stood period stood at every date. The
 * place's level is the rule a dated trip is held to, `place_stood_within()`
 * (`db/init/12-visits.sql`), spelled here as two `EXISTS` rather than called:
 * a function whose body holds a subquery is never inlined, and called, it was
 * asked of every place in the catalogue (the United Kingdom's list as of 2015
 * took 245 ms, against 54 ms spelled out). `pastLists.db.test.ts` holds the
 * two to one answer.
 */
export function standsOnDaysSql(alias: string, days: ReadDays): string {
  return `(${stoodAtLevelOnDaysSql(alias, 'place', days)} AND ${stoodAtLevelOnDaysSql(alias, 'kind', days)})`;
}

/** A stood period of membership `alias`'s place at `level` ended before the days. */
function endedAtLevelBeforeSql(alias: string, level: 'place' | 'kind', days: ReadDays): string {
  return `EXISTS (SELECT 1 FROM ${stoodAtSql(alias, level, 'gp')} AND gp.ended AND gp.until_last < ${days.first})`;
}

/**
 * No stood period of membership `alias`'s place at `level`, or one that may
 * have begun by the last of the days: a start not known counts as begun.
 */
function begunAtLevelSql(alias: string, level: 'place' | 'kind', days: ReadDays): string {
  return `(NOT EXISTS (SELECT 1 FROM ${stoodAtSql(alias, level, 'bp')})
           OR EXISTS (SELECT 1 FROM ${stoodAtSql(alias, level, 'bp')}
                        AND (bp.from_first IS NULL OR bp.from_first <= ${days.last})))`;
}

/**
 * The place of membership `alias`, or its standing in the kind, had ended
 * before the days and did not stand on them, each level by its own periods,
 * while both levels had begun: the Cathedral of Christ the Saviour read as of
 * 1980, destroyed in 1931 and rebuilt in 2000. What puts a membership in the
 * section of what is no longer there, as of a past date, and the same levels
 * its mark reads (`noLongerMarkSql`). A level whose every standing begins
 * after the days was not there yet, so the membership is on no screen: the
 * Sydney Opera House as of 1960, and the Royal Castle in Warsaw as an art
 * museum, which it is from 1984, both as of 1950, after the castle was
 * destroyed in 1944, and as of 1980, once it was rebuilt. No art museum was
 * lost in 1944.
 */
function goneBeforeDaysSql(alias: string, days: ReadDays): string {
  return `(${begunAtLevelSql(alias, 'place', days)} AND ${begunAtLevelSql(alias, 'kind', days)}
          AND ((NOT ${stoodAtLevelOnDaysSql(alias, 'place', days)} AND ${endedAtLevelBeforeSql(alias, 'place', days)})
               OR (NOT ${stoodAtLevelOnDaysSql(alias, 'kind', days)} AND ${endedAtLevelBeforeSql(alias, 'kind', days)})))`;
}

/** The listing periods of record `alias`, as the FROM item `rl`. */
const listingsOfSql = (alias: string) => `record_listings rl WHERE rl.record_id = ${alias}.id`;

/**
 * Membership `alias` was listed on the days (ADR-0217 decision 6). On a list
 * kept outside the catalogue (World Heritage) that is its listing periods by
 * their outer days, a record with none listed at every date: Liverpool –
 * Maritime Mercantile City is listed in 2015 and in 2021 and not in 2022. On a
 * kind the catalogue fills by its own rule it is today's listing, since the
 * catalogue's own curation is not history (ADR-0224 decision 1): an art museum
 * a run no longer finds was not on a list in 1980 either.
 */
export function listedOnDaysSql(alias: string, days: ReadDays): string {
  return `((${listKeptOutsideSql(alias)}
           AND (NOT EXISTS (SELECT 1 FROM ${listingsOfSql(alias)})
                OR EXISTS (SELECT 1 FROM ${listingsOfSql(alias)}
                             AND period_meets(rl.from_first, rl.ended, rl.until_last, ${days.first}, ${days.last}))))
          OR (NOT ${listKeptOutsideSql(alias)} AND ${membershipListedSql(alias)}))`;
}

/** A listing of record `alias` had ended before the days: Liverpool's, read as of 2023. */
function delistedBeforeDaysSql(alias: string, days: ReadDays): string {
  return `EXISTS (SELECT 1 FROM ${listingsOfSql(alias)} AND rl.ended AND rl.until_last < ${days.first})`;
}

/**
 * Membership `alias` is offered on the days (ADR-0217 decision 6): admitted,
 * passed and a record in a kind, its place standing then in the kind, and
 * listed then. **The one body a past date's list, its counts and its kinds'
 * sections read**, as today's read `membershipShownSql` and `noLongerSql`;
 * admission and the gate are not dated, since the catalogue's own curation is
 * not history. Machu Picchu is not offered in World Heritage Sites as of 1980
 * (inscribed in 1983), Liverpool is as of 2015, and Nelson's Pillar is in
 * Dublin's Monuments & memorials as of 1960.
 */
export function offeredOnDaySql(alias: string, days: ReadDays): string {
  return `${membershipOfferedSql(alias)} AND ${standsOnDaysSql(alias, days)} AND ${listedOnDaysSql(alias, days)}`;
}

/**
 * Offered on the days and not crowded out of a crowded city: what a past
 * date's list, map and counts hold, the twin of `membershipShownSql`. The
 * crowding is today's (ADR-0172): it says how a screen is drawn, not what
 * stood, and the tail it puts a place in is read as today's.
 */
export function shownOnDaySql(alias: string, days: ReadDays): string {
  return `${offeredOnDaySql(alias, days)} AND NOT ${membershipCrowdedSql(alias)}`;
}

/**
 * Some membership of the place `e` is shown on the days (`shownOnDaySql`):
 * the place is in a past date's list, the twin of `placeShownSql`. The
 * place's own standing is asked inside, of each membership: a place has no
 * column that says it stood on a past day, as `stands_today` says today.
 */
export function placeShownOnDaySql(e: string, days: ReadDays): string {
  return `(EXISTS (SELECT 1 FROM ${MEMBERSHIPS} dm WHERE dm.experience_id = ${e}.id AND ${shownOnDaySql('dm', days)}))`;
}

/**
 * Membership `alias` is in its kind's section of what is no longer there or
 * no longer listed as of the days (ADR-0217 decision 7, relative to the date):
 * offered, and either gone before them in the kind, on a list kept outside
 * the catalogue or on one that listed it then (the twin of `noLongerSql`), or
 * standing and struck off a list kept outside before them. Nelson's Pillar is
 * in Dublin's section as of 2015 and in its list as of 1960; Liverpool is in
 * the United Kingdom's section as of 2023 and in its list as of 2015. Not
 * crowded out of a crowded city today, as the list is not (`shownOnDaySql`):
 * the tail a crowded place is in is read as today's, and the region's pins
 * hold no crowded place.
 */
export function noLongerOnDaySql(alias: string, days: ReadDays): string {
  return `${membershipOfferedSql(alias)} AND NOT ${membershipCrowdedSql(alias)}
      AND ((${goneBeforeDaysSql(alias, days)} AND (${listKeptOutsideSql(alias)} OR ${listedOnDaysSql(alias, days)}))
           OR (${listKeptOutsideSql(alias)} AND ${standsOnDaysSql(alias, days)}
               AND NOT ${listedOnDaysSql(alias, days)} AND ${delistedBeforeDaysSql(alias, days)}))`;
}

/**
 * Membership `alias` is in its kind's section of what is not yet listed as of
 * the days (ADR-0217 decision 7, the maintainer's ruling on #2578): offered,
 * on a list kept outside the catalogue, standing then, and listed only after
 * them. Machu Picchu, inscribed in 1983, read as of 1980; the Sydney Opera
 * House, opened in 1973 and inscribed in 2007, read as of 1980 and not as of
 * 1960, when it did not stand. A place struck off before the days is in the
 * section of what is no longer listed instead. Today has no such section: what
 * a list will name after today is not known. Not crowded out today, as the
 * list and the other section are not.
 */
export function notYetListedSql(alias: string, days: ReadDays): string {
  return `${membershipOfferedSql(alias)} AND NOT ${membershipCrowdedSql(alias)} AND ${listKeptOutsideSql(alias)}
      AND ${standsOnDaysSql(alias, days)} AND NOT ${listedOnDaysSql(alias, days)}
      AND NOT ${delistedBeforeDaysSql(alias, days)}
      AND EXISTS (SELECT 1 FROM ${listingsOfSql(alias)} AND rl.from_first > ${days.last})`;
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
                    'externalId', venue_membership.external_id,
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
 * The first day a visit can be recorded on, as a day index: 1 January
 * `FIRST_VISIT_YEAR` (ADR-0225 decision 44). The floor a place's tick and a
 * work's are both held to.
 */
export const FIRST_VISIT_DAY_SQL = `date_first(${FIRST_VISIT_YEAR}, NULL, NULL, NULL)`;

/**
 * Whether the link `linkAlias` held its work on a day a visit can be recorded
 * on: here today, or in a period that had not ended before 1900. A traveller
 * who saw *The Concert* at the Gardner in 1985 ticks it there; nobody ticks a
 * work that left the National Gallery in 1897. The one statement of a work's
 * floor, read by the tick's gate and by the works list's `tickable`.
 */
export function linkHeldSinceFirstVisitDaySql(linkAlias = 'et'): string {
  return `(${linkAlias}.here_today OR EXISTS (
             SELECT 1 FROM experience_treasure_periods held
              WHERE held.link_id = ${linkAlias}.id
                AND (held.until_last IS NULL OR held.until_last >= ${FIRST_VISIT_DAY_SQL})))`;
}

/**
 * Whether a reader may record having seen the work at the place: what
 * `linkedForReaderSql` asks, or, for a work in the place's "No longer here"
 * (#2622), that it was there on a day a visit can be recorded on
 * (`linkHeldSinceFirstVisitDaySql`).
 */
export function linkSeenOnVisitSql(experienceAlias = 'e', linkAlias = 'et'): string {
  return `${placeOfferedSql(experienceAlias)} AND ${publishedContentSql(linkAlias)} AND ${placedLinkSql(linkAlias)}
          AND ${linkHeldSinceFirstVisitDaySql(linkAlias)}`;
}
