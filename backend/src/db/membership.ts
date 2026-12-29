/**
 * A place's membership in a kind, as every read asks about it (ADR-0045
 * decision 4; #822).
 *
 * A row of `experiences` is the place; a row of `source_records`
 * is what one kind says about it — the source that brought it, whether the
 * kind's rule admitted or refused it (ADR-0024), whether a curator has passed
 * its arrival (ADR-0025). Two of the four questions a reader-facing read has
 * to ask of a row therefore live on the membership, and this module is the
 * one spelling of them:
 *
 * | question | membership-level | place-level |
 * |---|---|---|
 * | does this kind accept it? | `membershipAdmittedSql` | `placeAdmittedSql` |
 * | has anyone looked at it? | `membershipVisibleSql` | `placeVisibleSql` |
 * | both, of the same membership | `membershipOfferedSql` | `placeOfferedSql` |
 * | accepted in a kind, looked at or not | `membershipAdmittedInKindSql` | |
 * | refused here, accepted in another kind | `refusedKeepsGroundSql` | |
 *
 * The place-level forms ask "some membership of this place" with an `EXISTS`,
 * so a query written `FROM experiences e` reads exactly as it did when the
 * columns were the row's own. A merged place holds a membership per kind
 * (#1247), and there the composition matters: a place with
 * one membership admitted and another passed is not offered by either alone,
 * which is why `placeOfferedSql` asks both of *one* membership and is what
 * every write that records a reader's claim composes
 * (`placeOfferedSql`). #819 then switches each reader to the
 * membership row it means.
 *
 * In `db/` for the reason `db/locks.ts` gives: the sync services ask the same
 * questions of the same rows, and a service may not import a controller
 * module. `readerPredicates.ts` beside it composes these into the reader
 * predicates, and a service imports either.
 *
 * `km` is the alias the `EXISTS` forms give the membership. Its own name, so
 * that a query which already joins the table as `m` — the review queue, the
 * waiting counts — can carry a place-level fragment beside it without the
 * inner alias shadowing the outer.
 */

import { HERITAGE_FIELDS } from '@tyr/shared/heritage';
import { ADMISSION_ANSWER_ACTIONS } from '@tyr/shared/curationLog';
import { claimedSql } from './claims.js';
import {
  TODAY, delistedBeforeSql, goneSql, listKeptOutsideSql, listedSql, placeStandsSql, standsSql, type ReadDays,
} from './readDays.js';

/** The two tables, named once. */
export const MEMBERSHIPS = 'source_records';
export const KINDS = 'experience_kinds';
/** The memberships crowded out of what a reader is shown (ADR-0172). */
export const CROWDING = 'membership_crowding';
/**
 * How well known each membership's place is, wherever the record names an item (ADR-0172, #3759). The crowding
 * reads it for a kind that declares the crowding rule alone; a region's order and the search read it for every kind.
 */
export const FAME = 'membership_fame';
/**
 * How well known a place is, for a list that opens on the best known: its readers, guide editions and
 * Wikipedia editions multiplied. `score` is a percentile within a type, which is what crowding compares
 * (ADR-0172), so in a list of a whole kind it would put the first of every type at the top: a television
 * mast beside the Eiffel Tower.
 */
export const knownSql = (fame: string): string =>
  `((1 + COALESCE(${fame}.readers, 0))::float8 * (1 + COALESCE(${fame}.guide_editions, 0)) * (1 + COALESCE(${fame}.wikipedia_editions, 0)))`;
/** The World Heritage Sites kind. */
export const WORLD_HERITAGE_KIND_ID = 1;
/**
 * What standing on the World Heritage List adds (2026-12-28). It moves none of the well known, which stand at hundreds of
 * millions, and keeps the little known third of the List from the end of a country: without it the walled town of Cuenca
 * stands 618th of Spain's 656 places, with it about the hundredth (2026-12-29).
 */
const WORLD_HERITAGE_FAME = 5_700_000;
/**
 * `knownSql` of a membership as a region's list is ordered by it, null where nobody has measured the place.
 *
 * A whole takes the best of each signal from its own reading and those of its parts in the region, which the list
 * folds under it: in France the Great Spa Towns of Europe are Vichy. `region` is the region's id. Whose readers a World
 * Heritage Site is counted by is the run's to find (`services/sync/heritageFame.ts`).
 */
export const listFameSql = (membership: string, region: string): string => `(COALESCE(
           (SELECT ${knownSql('best')} FROM (
              SELECT MAX(f.readers) AS readers, MAX(f.guide_editions) AS guide_editions, MAX(f.wikipedia_editions) AS wikipedia_editions
                FROM (SELECT ${membership}.id AS id
                      UNION ALL
                      SELECT lm.id FROM whole_leaves wl
                        JOIN ${MEMBERSHIPS} lm ON lm.experience_id = wl.leaf_id
                       WHERE wl.whole_id = ${membership}.experience_id AND wl.offered
                         AND EXISTS (SELECT 1 FROM experience_regions there WHERE there.experience_id = wl.leaf_id AND there.region_id = ${region})) of
                JOIN ${FAME} f ON f.membership_id = of.id
              HAVING COUNT(*) > 0) best),
           CASE WHEN ${membership}.kind_id = ${WORLD_HERITAGE_KIND_ID} THEN 0 END)
         + CASE WHEN ${membership}.kind_id = ${WORLD_HERITAGE_KIND_ID} THEN ${WORLD_HERITAGE_FAME} ELSE 0 END)`;

/**
 * World Heritage components, the source of a serial site's part's record in
 * its whole (ADR-0198): seeded under this id by migration 181, which the
 * schema's triggers name too.
 */
export const COMPONENT_SOURCE_ID = 10;

/** The World Heritage list, the source whose membership of a site its components' records answer to. */
export const WORLD_HERITAGE_SOURCE_ID = 1;

/**
 * Curators, the source of a curator's own word that a place is a part of a
 * whole or is kept out of it (#2118): seeded under this id by migration 246.
 * Its record decides the pair alone (`refresh_part_relation`, ADR-0198
 * decision 5).
 */
export const CURATOR_SOURCE_ID = 11;

/**
 * The source of Wikidata part-of statements (#2125, ADR-0225 decision 20): a
 * record in a whole keyed by the statement that names the part, written as
 * the near-places pass answers a pair part of from Wikidata. It fills no kind.
 */
export const STATEMENT_SOURCE_ID = 12;

const INNER = 'km';

/**
 * This kind accepts the place (ADR-0024). `alias` is the membership alias.
 *
 * Not a claim about the world: the British Museum stands open and Wikidata
 * still lists it; what changed is which of our kinds claims the building.
 */
export function membershipAdmittedSql(alias = 'm'): string {
  return `${alias}.admission <> 'refused'`;
}

/**
 * A curator has passed this membership's arrival, or it was published unread
 * (ADR-0025). `alias` is the membership alias.
 */
export function membershipVisibleSql(alias = 'm'): string {
  return `${alias}.curation_state <> 'pending'`;
}

/**
 * The record places its place in a kind, not in a whole (ADR-0198): a serial
 * site's part's record of World Heritage components says how the World
 * Heritage list knows the part and offers nothing. `alias` is the record
 * alias, or a source's, which names its kind the same way: a source whose
 * records are in a whole fills no kind. Composed into every predicate here
 * that offers a place or names the kind it is shown under, and never into
 * `membershipAdmittedSql` or `membershipVisibleSql`, which a reader negates to
 * find a refused or an unread membership: a record in a whole is neither. A
 * read that joins the record's kind needs nothing more, since a record in a
 * whole has none to join.
 */
export function kindRecordSql(alias = 'm'): string {
  return `${alias}.kind_id IS NOT NULL`;
}

/**
 * The record `alias` is a record of World Heritage components, one per line of
 * a site's list (ADR-0198, ADR-0200): a part's in its whole, one per relation,
 * or the site's own line's in the site itself; under the line's reference,
 * with its item and the list's view of the line.
 */
export function componentRecordSql(alias = 'rec'): string {
  return `${alias}.source_id = ${COMPONENT_SOURCE_ID} AND ${alias}.whole_id IS NOT NULL`;
}

/**
 * The record `alias` holds a curator's choice of its part's item, in a site
 * the part is still a part of (#1944): the part's picture, subtitle and
 * article are that item's, and no run writes them while one stands. A record
 * of a site the part was taken out of gives the part nothing, so its choice
 * holds nothing either.
 */
export function partChoiceSql(alias: string): string {
  return `${componentRecordSql(alias)} AND ${alias}.whole_id <> ${alias}.experience_id AND ${claimedSql(alias, 'wikidata_items')}
     AND EXISTS (SELECT 1 FROM experience_parts ${alias}_poc
                  WHERE ${alias}_poc.part_id = ${alias}.experience_id AND ${alias}_poc.whole_id = ${alias}.whole_id)`;
}

/**
 * The record `alias` is a site's record of its own list line, in itself
 * (ADR-0200): World Heritage components' record whose whole is its place. It
 * is in no kind and no whole another place is; a read of a place's records
 * that means its memberships asks `kindRecordSql`, and one that keeps a part's
 * records in a whole and leaves this one out asks its negation, which is never
 * NULL.
 */
export function siteLineRecordSql(alias = 'rec'): string {
  return `(${componentRecordSql(alias)} AND ${alias}.whole_id = ${alias}.experience_id)`;
}

/**
 * The record `alias` is a part's record of World Heritage components in a
 * whole other than itself (ADR-0198): a site's record of its own list line, in
 * itself (ADR-0200), is no part's and makes no part.
 */
export function partRecordSql(alias = 'rec'): string {
  return `${componentRecordSql(alias)} AND ${alias}.whole_id <> ${alias}.experience_id`;
}

/**
 * A part's record that shows the part (ADR-0213): read or published unread,
 * not turned down, and not judged former. A line the list stopped giving
 * shows its part until a curator answers (ADR-0216), as a membership its
 * source stopped listing keeps its place shown (#1251). Whether the part is
 * still in the world is the part's own (`partRecordShownSql` asks both); a
 * by-id read asks this half alone, as it asks no place whether it still stands.
 */
export function partRecordListedSql(rec = 'rec'): string {
  return `${membershipAdmittedSql(rec)} AND ${membershipVisibleSql(rec)} AND ${rec}.source_membership = 'present'`;
}

/**
 * A part nobody has read, by its record (ADR-0213): its record in its whole is
 * pending, not turned down, and its line is still listed. `rec` is a part's
 * record (`partRecordSql`). Whether the part is still in the world is the
 * part's own (`placeStandsSql` on its row), which a caller asks beside this.
 */
export function partRecordUnreadSql(rec = 'rec'): string {
  return `${rec}.curation_state = 'pending' AND ${membershipAdmittedSql(rec)} AND ${rec}.missing_since IS NULL`;
}

/**
 * A part whose line the list withdrew, still to be judged, by its record
 * (ADR-0213): a part a reader was shown, missing from its source's list, and
 * not yet judged former. An arrival the list withdrew before anyone read it
 * asks nothing.
 */
export function partRecordWithdrawnSql(rec = 'rec'): string {
  return `${rec}.missing_since IS NOT NULL AND ${rec}.source_membership = 'present' AND ${membershipVisibleSql(rec)}`;
}

/**
 * The World Heritage membership `membership` of the site a part is a component
 * of, as a join condition over `wholeOf`, an alias with the site's `whole_id`
 * (a part's record or its relation, ADR-0198): the membership the part's
 * reference and view answer to.
 */
export function siteMembershipSql(membership: string, wholeOf: string): string {
  return `${membership}.experience_id = ${wholeOf}.whole_id AND ${membership}.source_id = ${WORLD_HERITAGE_SOURCE_ID}`;
}

/**
 * The place holds a membership of a kind: a kind of its own, the test that
 * tells a serial site's part that a merge made another kind's place from one
 * shown only through its site (ADR-0100 decision 2, ADR-0156). `place` is an
 * SQL expression naming the place's id.
 */
export function placeHoldsKindSql(place: string): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} held_kind
                   WHERE held_kind.experience_id = ${place} AND ${kindRecordSql('held_kind')})`;
}

/**
 * The place a curator answers a question about the component record `rec`
 * under (`componentRecordSql`): its site, the whole the record is in, whose
 * card asks it, whose scope admits the curator and whose lock the answer
 * takes; or the part itself where it holds a kind of its own (ADR-0100
 * decision 2), a place in its own right that answers for its own records: the
 * Karnak Temple Complex, merged with the Temple of Karnak, answers for its line
 * in Ancient Thebes (#1250). A site's record of its own line is its own either
 * way. Each record answers under one place, so the queue's key, the card and
 * the answer name the same one, a part of two sites answering under each.
 */
export function recordAnswererSql(rec: string): string {
  const part = `${rec}.experience_id`;
  return `CASE WHEN ${rec}.whole_id = ${part} OR NOT ${placeHoldsKindSql(part)}
               THEN ${rec}.whole_id ELSE ${part} END`;
}

/**
 * The component records the place `place` answers for (`recordAnswererSql`),
 * as a FROM item binding `alias` to every column of `source_records`: the
 * records in it of its own line and of its parts with no kind of their own,
 * and, for a part that holds a kind of its own, its records in the wholes it
 * is a part of. Each arm an index probe on `place`.
 */
export function recordsAnsweredUnderSql(place: string, alias: string): string {
  const inIt = `${alias}_in`;
  const own = `${alias}_own`;
  return `(SELECT ${inIt}.* FROM ${MEMBERSHIPS} ${inIt}
            WHERE ${inIt}.whole_id = ${place} AND ${componentRecordSql(inIt)}
              AND (${inIt}.experience_id = ${place} OR NOT ${placeHoldsKindSql(`${inIt}.experience_id`)})
          UNION ALL
          SELECT ${own}.* FROM ${MEMBERSHIPS} ${own}
           WHERE ${own}.experience_id = ${place} AND ${own}.whole_id <> ${place} AND ${componentRecordSql(own)}
             AND ${placeHoldsKindSql(place)}) AS ${alias}`;
}

/**
 * A membership the crowding rule counts among (ADR-0172): admitted, and
 * standing today in its kind (ADR-0217 decision 5) — its place stands, and the
 * kind's own standing periods say the same, so the place's own standing is not
 * asked beside it. Frick Madison's Art Museums membership ended on 3 March 2024
 * while the building stands, so it is not among Art Museums today. Derived
 * from `place_periods` into `source_records.stands_today`; a record in a whole
 * always stands, its part answering for itself. The set `crowding_above()` and
 * `recount_crowding()` read. `alias` is the membership alias.
 *
 * What a list, the map and a count hold asks the standing too, through
 * `shownSql` and `placeShownSql`; `membershipOfferedSql` does not: a
 * reader's claim about the place, its card and search keep it, as they keep a
 * place crowded out.
 */
export function membershipCandidateSql(alias = 'm'): string {
  return `${membershipAdmittedSql(alias)} AND ${standsSql(alias, TODAY)}`;
}

/** Both of the above, of the same membership, in a kind. */
export function membershipOfferedSql(alias = 'm'): string {
  return `${membershipAdmittedSql(alias)} AND ${membershipVisibleSql(alias)} AND ${kindRecordSql(alias)}`;
}

/**
 * The membership is in a kind and the kind accepts it, whether or not a
 * curator has passed its arrival yet: what a reader is offered once it is
 * passed, and what a curator judges until then. The records the
 * OpenStreetMap layer reads an outline or a line for (ADR-0235), so the
 * curator sees a square's surface and a bridge's line on the card that asks
 * about it. A refused membership is not among them, by a rule or by a
 * curator's no. Never a reader's predicate: a visitor's read asks
 * `membershipOfferedSql` or the place-level forms. `alias` is the membership
 * alias.
 */
export function membershipAdmittedInKindSql(alias = 'm'): string {
  return `${membershipAdmittedSql(alias)} AND ${kindRecordSql(alias)}`;
}

/**
 * The record is in a kind that refuses it, and another kind admits its place,
 * passed by a curator or still waiting for one (`membershipAdmittedInKindSql`).
 * Such a record keeps the outline or line already read for it (ADR-0236): an
 * outline is a claim about the ground, not about admission, and the Temple of
 * Peace in Rome, refused by Archaeology and shown in Places of worship, is the
 * same area either way. Once no other kind admits the place, the record holds
 * none (ADR-0235 decision 2). Parenthesised, so `NOT` before it negates the
 * whole. `alias` is the record alias.
 */
export function refusedKeepsGroundSql(alias = 'm'): string {
  return `(${kindRecordSql(alias)} AND NOT ${membershipAdmittedSql(alias)}
           AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} elsewhere
                        WHERE elsewhere.experience_id = ${alias}.experience_id AND elsewhere.id <> ${alias}.id
                          AND ${membershipAdmittedInKindSql('elsewhere')}))`;
}

/**
 * Ten better-known places of the membership's kind and type, holding no work a
 * reader is shown, lie within 10 km of its place, or a curator keeps it in
 * the shadow (ADR-0180), so it is in the tail of a crowded city (ADR-0172,
 * #2201); a place holding such a work never is (ADR-0173).
 * The schema keeps the answer (`membership_crowding`, recounted by
 * `recount_crowding()` over the candidates `membershipCandidateSql` names);
 * absent means shown. `alias` is the membership alias.
 */
export function membershipCrowdedSql(alias = 'm'): string {
  return `EXISTS (SELECT 1 FROM ${CROWDING} crowded WHERE crowded.membership_id = ${alias}.id)`;
}

/**
 * Offered, standing in its kind on the days, listed then and not crowded out:
 * a membership a list, the map and a count hold, today's or as of a past date
 * (ADR-0217 decision 6: stands and is listed). A crowded-out one is still
 * offered, so search finds it and its card opens, but it is never counted (the
 * maintainer, 2026-11-01); one whose standing in the kind ended, or that is no
 * longer listed, is in its kind's section (`noLongerSql`) or in none.
 *
 * Admission, the gate and the crowding are not dated: the first two are the
 * catalogue's own curation, which is not history, and the crowding (ADR-0172)
 * says how a screen is drawn, not what stood. Machu Picchu is not shown in
 * World Heritage Sites as of 1980 (inscribed in 1983), Liverpool is as of 2015,
 * and Nelson's Pillar is in Dublin's Monuments & memorials as of 1960.
 */
export function shownSql(alias: string, days: ReadDays): string {
  return `${membershipOfferedSql(alias)} AND ${standsSql(alias, days)} AND ${listedSql(alias, days)}`
    + ` AND NOT ${membershipCrowdedSql(alias)}`;
}

/**
 * The membership is in its kind's section of what is no longer there or no
 * longer listed on the days (ADR-0217 decision 7, relative to the date):
 * offered, and either gone in the kind — its place is gone (Nelson's Pillar),
 * or its own standing in the kind ended (the Rodin Gallery as an art museum,
 * 31 August 2016) — or no longer listed on a list kept outside the catalogue
 * (Liverpool on the World Heritage List). A membership whose listing the
 * catalogue ended by its kind's own rule is in no section (ADR-0224 decision
 * 1): it is neither listed nor on a list kept outside. A refused one is not
 * offered, and is in none either (Burgess Shale). `alias` is the membership
 * alias.
 *
 * As of a past date Nelson's Pillar is in Dublin's section in 2015 and in its
 * list in 1960, and Liverpool is in the United Kingdom's section in 2023 and in
 * its list in 2015. A place not listed yet is in the section of its own
 * (`notYetListedSql`), so a past read asks that a listing had ended; and it
 * leaves out what a crowded city crowds out today, as the list does, since the
 * region's pins hold no crowded place.
 */
export function noLongerSql(alias: string, days: ReadDays): string {
  if (days === TODAY) {
    return `${membershipOfferedSql(alias)}
      AND (${goneSql(alias, TODAY)} OR NOT ${listedSql(alias, TODAY)})
      AND (${listedSql(alias, TODAY)} OR ${listKeptOutsideSql(alias)})`;
  }
  return `${membershipOfferedSql(alias)} AND NOT ${membershipCrowdedSql(alias)}
      AND ((${goneSql(alias, days)} AND (${listKeptOutsideSql(alias)} OR ${listedSql(alias, days)}))
           OR (${listKeptOutsideSql(alias)} AND ${standsSql(alias, days)}
               AND NOT ${listedSql(alias, days)} AND ${delistedBeforeSql(alias, days)}))`;
}

function someMembershipSql(experienceAlias: string, predicate: (alias: string) => string): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ${INNER}
        WHERE ${INNER}.experience_id = ${experienceAlias}.id AND ${predicate(INNER)} AND ${kindRecordSql(INNER)})`;
}

/** Some kind accepts the place. `alias` is the `experiences` alias. */
export function placeAdmittedSql(alias = 'e'): string {
  return someMembershipSql(alias, membershipAdmittedSql);
}

/** Some membership of the place has been passed. `alias` is the `experiences` alias. */
export function placeVisibleSql(alias = 'e'): string {
  return someMembershipSql(alias, membershipVisibleSql);
}

/**
 * Some membership of the place is both admitted and passed — the one predicate
 * a read that offers the place, or records a reader's claim about it, asks:
 * everything that must be true of a place before a reader may claim anything
 * about it, and the set rule every reader-facing list, count, feed and search
 * composes (#1275): the region list, the search, the map feed, a traveller's
 * ticks, the progress denominators and the review queue's guards on a place
 * readers see.
 *
 * One `EXISTS` over the memberships rather than `placeAdmittedSql` and
 * `placeVisibleSql` joined with `AND`, and the difference is the day a place
 * has two memberships (#755): one admitted and another passed satisfies each
 * fragment on its own and offers a place no single kind offers. The Capitoline
 * Museums, with an Archaeology membership admitted but unread and an Art
 * Museums one passed but refused, is in no list, on no map and in no kind. A
 * hand-spelled subset of it is a hole: a writer carrying the unread half alone
 * answers 200 to a guessed id for a refused row, and writes a visit that
 * outlives the catalogue's verdict on purpose (ADR-0022). The by-id reads
 * compose `readableByIdSql`, which serves a curator in scope a place unread or
 * refused (ADR-0222).
 */
export function placeOfferedSql(alias = 'e'): string {
  return someMembershipSql(alias, inner => `${membershipAdmittedSql(inner)} AND ${membershipVisibleSql(inner)}`);
}

/**
 * The place `alias` may be joined with another place claiming one Wikidata
 * item (`joinPlacesClaimingOneItem`): never a serial object, whose item names
 * the site, one of its parts or their ensemble (ADR-0203, ADR-0218 decision
 * 13). Asked by the join and by a site's line read from Wikidata, which
 * arrives read only where it will join such a place (`componentLineWriter.ts`).
 */
export function placeJoinsByItemSql(alias = 'e'): string {
  return `NOT place_is_whole(${alias}.id)`;
}

/**
 * Some membership of the place is shown on the days (`shownSql`): the place is
 * in a region's list, on the map and in the counts: `placeOfferedSql` less the
 * tail of a crowded city (ADR-0172, #2201) and less what does not stand or is
 * not listed then, so a count is of what is shown and a parent's count stays
 * the sum of its children's. A church crowded out of Rome's places of worship
 * and offered as a tower is shown as a tower. Search, the card and a
 * traveller's claims keep `placeOfferedSql`: a crowded-out place is found and
 * can be marked visited, and is never counted (the maintainer, 2026-11-01).
 *
 * A membership stands only where its place does, so the place's own standing
 * restates what the memberships say. Today it is asked on the place's column
 * all the same (`refresh_standing()` keeps it): a region's list then starts
 * from the region's rows and drops a gone place before it asks its
 * memberships, where a predicate held only inside the subquery left the
 * planner to scan every place. A past date has no such column.
 * Parenthesised, so `NOT` before it negates the whole. `alias` is the
 * `experiences` alias.
 */
export function placeShownSql(alias: string, days: ReadDays): string {
  if (days !== TODAY) {
    return `(EXISTS (SELECT 1 FROM ${MEMBERSHIPS} dm WHERE dm.experience_id = ${alias}.id AND ${shownSql('dm', days)}))`;
  }
  const memberships = someMembershipSql(alias, inner =>
    `${membershipAdmittedSql(inner)} AND ${membershipVisibleSql(inner)} AND ${standsSql(inner, TODAY)}`
    + ` AND ${listedSql(inner, TODAY)} AND NOT ${membershipCrowdedSql(inner)}`);
  return `(${placeStandsSql(alias, TODAY)} AND ${memberships})`;
}

/** Some membership of the place is in its kind's section on the days (`noLongerSql`). `alias` is the `experiences` alias. */
export function placeNoLongerSql(alias: string, days: ReadDays): string {
  return someMembershipSql(alias, inner => noLongerSql(inner, days));
}

/**
 * Some membership of the place is offered, stands in its kind and is listed,
 * crowded out or not: the place is on today's catalogue. Search finds such a
 * place, and a place in a kind's section (`placeNoLongerSql`), which it marks;
 * a place whose every membership the catalogue's own rule stopped listing it
 * does not find, as no list holds it (ADR-0224 decision 1). `alias` is the
 * `experiences` alias.
 */
export function placeListedTodaySql(alias = 'e'): string {
  return someMembershipSql(alias, inner =>
    `${membershipAdmittedSql(inner)} AND ${membershipVisibleSql(inner)} AND ${standsSql(inner, TODAY)} AND ${listedSql(inner, TODAY)}`);
}

/**
 * A source's own places: each of its memberships joined to the place it hangs
 * on, for `FROM` (ADR-0084 decision 2). A membership is a record in a kind
 * (`kindRecordSql`): a source's record of a part in its whole, as Public art's
 * of *Maman*'s cast in Bilbao (ADR-0232 decision 4), is no place of its list,
 * so no sweep of the list admits, refuses or misses it.
 *
 * A run reaches its places only through this — `WHERE sm.source_id = $1`,
 * matched by `sm.external_id`, the id the source knows the place by — and
 * never through the place's own `source_id` / `external_id`, which say only
 * which source first brought the row. On a place two sources fill, the
 * place's pair is the other source's, and a run matching it would refuse,
 * mark or miss a place it still lists.
 *
 * `experience` and `membership` are the aliases the two tables take.
 */
export function sourcePlacesSql(experience = 'e', membership = 'sm'): string {
  return `${MEMBERSHIPS} ${membership} JOIN experiences ${experience}
    ON ${experience}.id = ${membership}.experience_id AND ${kindRecordSql(membership)}`;
}

/**
 * The claims a curator holds on a membership rather than on the place, each
 * of which a proposal through that membership meets: the type within the kind
 * (ADR-0084) and what UNESCO's list says of a World Heritage Site (#2648,
 * `@tyr/shared/heritage`): Seville's criteria, corrected to (i)(ii)(iii)(vi).
 */
export const MEMBERSHIP_CLAIMS: readonly string[] = ['type', ...Object.values(HERITAGE_FIELDS)];

/**
 * The claims a source's proposal about a place meets, as an array: the
 * place's own `curated_fields`, and the claims the membership of the proposing
 * source holds of `MEMBERSHIP_CLAIMS` — the type within a kind is the
 * membership's (ADR-0084), and so is a curator's pin on it, as a corrected World
 * Heritage fact is. `source` is an SQL expression naming the proposing source,
 * such as the run log's `source_id`.
 */
export function claimsFacingSql(experience: string, source: string): string {
  const held = MEMBERSHIP_CLAIMS.map((claim) => `'${claim}'`).join(', ');
  return `(${experience}.curated_fields || COALESCE((
          SELECT array_agg(c.claim)
            FROM ${MEMBERSHIPS} cm
            CROSS JOIN LATERAL unnest(cm.curated_fields) c(claim)
           WHERE cm.experience_id = ${experience}.id AND cm.source_id = ${source}
             AND c.claim IN (${held})), '{}'::varchar[]))`;
}

/**
 * Whether a point, a work or a link a run inserts at a place arrives held for
 * a curator (`pending`): its source is gated (ADR-0025), and the place's
 * membership of that source did not pass the gate on arriving in this run
 * (ADR-0228). What an arrival brings follows its answer, as a curator's yes to
 * an arrival publishes its contents with it: the I-35W Mississippi River
 * bridge, let in at its dated end, arrives with its pin offered, while a point
 * a later run adds to a place already published is still asked. Under a gated
 * source a membership is `auto` from its first run only by ADR-0228, since the
 * gate writes every other arrival `pending` and no move leads from there to
 * `auto`. A museum's first works pass beside it, and a version of a series on
 * show there (`treasureWriter.ts`, ADR-0230, ADR-0340). `experience`, `source` and `run` are SQL expressions; a run with
 * no log (`run` null) passes nothing.
 */
export function contentArrivesHeldSql(experience: string, source: string, run: string): string {
  return `((SELECT requires_curation FROM experience_sources WHERE id = ${source})
           AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} am
                            WHERE am.experience_id = ${experience} AND am.source_id = ${source}
                              AND am.first_seen_sync_log_id = ${run} AND am.curation_state = 'auto'))`;
}

/**
 * The claims of `MEMBERSHIP_CLAIMS` one membership holds, as an array
 * of strings: `membership` is the alias of a `source_records` row in the
 * statement. A publish reads its membership's this way, so a held proposal
 * meets a corrected World Heritage fact as the run's next reading does.
 */
export function membershipClaimsSql(membership: string): string {
  const held = MEMBERSHIP_CLAIMS.map((claim) => `'${claim}'`).join(', ');
  return `COALESCE((
          SELECT array_agg(c.claim)
            FROM unnest(${membership}.curated_fields) c(claim)
           WHERE c.claim IN (${held})), '{}'::varchar[])`;
}

/**
 * The same claims in TypeScript, where a caller has read them: the place's own,
 * and `type` where the membership a proposal comes through claims it.
 */
export function withTypeClaim(placeClaims: string[] | null | undefined, typeClaimed: unknown): string[] {
  return [...(placeClaims ?? []), ...(typeClaimed ? ['type'] : [])];
}

/**
 * The membership a curator's click on `/:id/…` answers, as a scalar subquery
 * over the place's id.
 *
 * A curator's endpoints are keyed on the place — `/:id/publish`,
 * `/:id/decline-held`, `/:id/admission` — and the row they act on is the
 * membership, of which a merged place holds one per kind (#1247). Unnamed, the
 * order says which: for a publish or a decline, the one *waiting* — unread
 * first, then one holding a proposal; for an admission verdict, the *refused*
 * one. Then the kind's order, then the id, so the answer is total.
 *
 * `namedExpr` is the membership the caller's card named (#1264), bound as an
 * `int` parameter or NULL: named, it is the answer when it belongs to the place
 * and there is none when it does not, which every caller already refuses as a
 * question no longer open.
 */
export function membershipToAnswerSql(
  experienceIdExpr: string,
  prefer: 'waiting' | 'refused',
  namedExpr = 'NULL::int',
): string {
  const first = prefer === 'refused'
    ? `(${INNER}.admission = 'refused') DESC`
    : `(${INNER}.curation_state = 'pending') DESC, (${INNER}.pending_change_sync_log_id IS NOT NULL) DESC`;
  return `(SELECT ${INNER}.id FROM ${MEMBERSHIPS} ${INNER}
        JOIN ${KINDS} k ON k.id = ${INNER}.kind_id
        WHERE ${INNER}.experience_id = ${experienceIdExpr}
          AND (${namedExpr} IS NULL OR ${INNER}.id = ${namedExpr})
        ORDER BY ${first}, k.display_priority, ${INNER}.id
        LIMIT 1)`;
}

/**
 * Why a membership stands as it does, as one `{ code, evidence }` value
 * (`AdmissionWhy`, `@tyr/shared/admission`, #2650): `which` names the pair of
 * columns, the membership's own (`admission`), the view its pin answered
 * (`admission_pin`) or the one a run asks about (`admission_question`). Null
 * where the pair holds no code.
 */
export function admissionWhySql(alias: string, which: 'admission' | 'admission_pin' | 'admission_question'): string {
  const code = `${alias}.${which}_code`;
  return `CASE WHEN ${code} IS NULL THEN NULL
              ELSE jsonb_build_object('code', ${code}, 'evidence', COALESCE(${alias}.${which}_evidence, '{}'::jsonb)) END`;
}

/**
 * A curator's pin on the admission axis: the answer a confirmation or an
 * override leaves behind, which every run's admission write honours.
 * `alias` is the membership alias.
 *
 * No `COALESCE`, unlike the place's pins: the membership's `curated_fields`
 * is `NOT NULL DEFAULT '{}'`, so the test answers false rather than NULL on a
 * row nobody has curated.
 */
export function admissionPinnedSql(alias = 'm'): string {
  return claimedSql(alias, 'admission');
}

/** The acts that answer a refusal, and the run's that asks it again, as an SQL list of constants. */
const ANSWER_OR_CHANGE = [...ADMISSION_ANSWER_ACTIONS, 'admission_changed'].map((action) => `'${action}'`).join(', ');

/**
 * Whether the curation-log act `log` is about the membership `alias`, on the
 * place `place`: an act that names the record, wherever the record now stands
 * (a merge or a separation moves it), or one logged before the log named its
 * record, read off the place. Such an act names no kind, or the membership's
 * own: migration 275 read an act's kind off its details where the record it
 * named was gone or never named (#2650), and that act still answered this
 * membership's kind of the place.
 */
export function actOnMembershipSql(log: string, alias: string, place = `${alias}.experience_id`): string {
  return `(${log}.record_id = ${alias}.id
           OR (${log}.experience_id = ${place} AND ${log}.record_id IS NULL
               AND (${log}.kind_id IS NULL OR ${log}.kind_id = ${alias}.kind_id)))`;
}

/**
 * Whether the newest act on the membership's admission is a curator's answer
 * (ADR-0067, #2650): a confirmation, a put-back, a pin released, kept or handed
 * back, an arrival refused, a place kept out (`ADMISSION_ANSWER_ACTIONS`),
 * rather than a run's refusal of the membership it had admitted
 * (`admission_changed`), which asks again. Only a refusal is answered: an
 * admitted membership has no question, and the run that refuses it again logs
 * the change. The membership's acts are found by the record wherever it now
 * stands, so a merge or a separation that moves it keeps its answer; an answer
 * logged before the log named its membership is read off the place
 * (`actOnMembershipSql`). `alias` is the membership alias.
 */
export function admissionAnswerLoggedSql(alias = 'm'): string {
  return `${alias}.admission = 'refused' AND COALESCE((SELECT answer.action <> 'admission_changed'
              FROM experience_curation_log answer
             WHERE ${actOnMembershipSql('answer', alias)}
               AND answer.action IN (${ANSWER_OR_CHANGE})
             ORDER BY answer.id DESC LIMIT 1), false)`;
}

/**
 * Whether the curation-log act `act` keeps a place out of a kind and still
 * stands (#3084, #958): a curator's keep-out of a published place, of an
 * arrival or of a place its source stopped listing, on a membership refused to
 * this day with no answer about its
 * admission after it — a put-back, a confirmation, a pin's answer, or a run's
 * refusal that asked again. Asked of the whole log, whoever may read the acts
 * after it: the history offers its take-back by this, and the take-back asks
 * it again under the place's lock. The membership must still be the act's
 * place's: a kind separated from the place onto a place of its own took its
 * membership along, and is put back from that place, not from this one.
 * A confirmation of the rule's refusal is none of these: putting its place back
 * goes against the rule, which asks for a reason (ADR-0067).
 */
export function keepOutStandsSql(act: string): string {
  return `((${act}.action IN ('kept_out', 'arrival_refused')
            OR (${act}.action = 'marked_former' AND ${act}.details->>'takenOutOfKind' = 'true'))
           AND ${act}.record_id IS NOT NULL
           AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} kept
                        WHERE kept.id = ${act}.record_id AND kept.experience_id = ${act}.experience_id
                          AND kept.admission = 'refused')
           AND NOT EXISTS (SELECT 1 FROM experience_curation_log later
                            WHERE later.record_id = ${act}.record_id AND later.id > ${act}.id
                              AND later.action IN (${ANSWER_OR_CHANGE})))`;
}

/**
 * A refusal a person has answered (ADR-0067): pinned by a card's answer, or
 * answered without a pin, by a batch's confirmation or a pin let go, which the
 * curation log holds (`admissionAnswerLoggedSql`). The review queue's open
 * refusal is its negation; the kept-out list is the answered ones. `alias` is
 * the membership alias.
 */
export function admissionAnsweredSql(alias = 'm'): string {
  return `(${admissionPinnedSql(alias)} OR ${admissionAnswerLoggedSql(alias)})`;
}

/**
 * The membership a place is shown under where the reader names no kind: its
 * group and the chip beside its name (ADR-0143 decision 6, #1893).
 * The first of the place's kinds in the kinds' display order, a shown one
 * before one crowded out of a crowded city (ADR-0172) and an offered one before
 * one a reader is not shown, then the kind's id, so the answer is total.
 * On which days it is shown is the read's (`days`). The Ajanta Caves, offered as
 * a World Heritage Site and a place of worship,
 * are shown as a World Heritage Site because that kind comes first, not because
 * UNESCO brought them first: a place holds no source of its own (ADR-0084).
 * A reader that names a kind joins
 * that kind's membership instead (`kindMembershipJoinSql`).
 *
 * `experienceExpr` is an SQL expression naming the place's id. A scalar
 * subquery, so a caller compares a membership id with it.
 */
export function shownMembershipSql(experienceExpr: string, days: ReadDays): string {
  return `(SELECT shown.id FROM ${MEMBERSHIPS} shown
             JOIN ${KINDS} shown_kind ON shown_kind.id = shown.kind_id
            WHERE shown.experience_id = ${experienceExpr}
            ORDER BY ${shownOrderSql(days)}
            LIMIT 1)`;
}

/**
 * The order `shownMembershipSql` takes a place's memberships in, over `shown`
 * and its kind `shown_kind`: one shown on the days first.
 */
function shownOrderSql(days: ReadDays): string {
  return `(${shownSql('shown', days)}) DESC, (${membershipOfferedSql('shown')}) DESC, shown_kind.display_priority, shown.kind_id`;
}

/**
 * The sources of a place's memberships, as an `int[]` in id order: who a
 * question about the place as a whole belongs to, for the review queue's
 * source chip and filter (ADR-0143 decision 6). `experience` is the
 * `experiences` alias.
 */
export function placeSourceIdsSql(experience = 'e'): string {
  return `ARRAY(SELECT DISTINCT ps.source_id FROM ${MEMBERSHIPS} ps
                 WHERE ps.experience_id = ${experience}.id AND ${kindRecordSql('ps')} ORDER BY 1)`;
}

/**
 * The kind a row is shown under, joined: the membership `shownMembershipSql`
 * names, as `membership`, and its kind, as `kind`. Read per row (a lateral
 * join), for a read of some places: a region's list, a card, a queue page.
 * A read over the whole catalogue that keeps only shown places takes
 * `catalogueKindJoinSql`, which reads that order once for every place and
 * picks among shown memberships only.
 *
 * A LEFT JOIN, deliberately. The kind is a column the row is shown with, not
 * a predicate that decides whether it is shown: the four questions that
 * decide that are asked of the place (`placeOfferedSql` and its parts), and
 * a count, a page of keys and the rows under them must agree. A place with no
 * membership at all, the state the catalogue check `place-without-membership`
 * reports, comes back with a null kind rather than dropping from a list but
 * not from its count.
 *
 * `experience` is the `experiences` alias; `membership` and `kind` the
 * aliases the two joined tables take, so a query that already joins the
 * membership as `m` can name another and a CTE called `m` can stay called
 * `m`. `days` are the read's: the kind that shows the place then comes first.
 */
export function rowKindJoinSql(experience: string, membership: string, kind: string, days: ReadDays): string {
  return `LEFT JOIN LATERAL (SELECT shown.* FROM ${MEMBERSHIPS} shown
             JOIN ${KINDS} shown_kind ON shown_kind.id = shown.kind_id
            WHERE shown.experience_id = ${experience}.id
            ORDER BY ${shownOrderSql(days)}
            LIMIT 1) ${membership} ON true
      LEFT JOIN ${KINDS} ${kind} ON ${kind}.id = ${membership}.kind_id`;
}

/**
 * `rowKindJoinSql` for a read over the whole catalogue, the world map's first
 * screen: every place's shown membership picked in one pass over the
 * memberships (`DISTINCT ON`), which is cheaper than one lateral read per point
 * once nearly every place is read, and dearer when only some are. Measured on
 * the development catalogue on 2026-10-23: the world points overview took
 * 38 ms with the lateral form and 20 ms with the first-source join it replaces.
 *
 * The pass reads shown memberships only (`shownSql`), so it grows
 * with what a reader is shown rather than with the arrivals that wait for a
 * curator (#2283). The pick is the same for every place a caller keeps: a
 * read over the whole catalogue keeps a place only while it is shown
 * (`placeShownSql`), and such a place's first membership in this order is a
 * shown one. A place with none comes back with a null kind.
 */
export function catalogueKindJoinSql(experience: string, membership: string, kind: string, days: ReadDays): string {
  return `LEFT JOIN (SELECT DISTINCT ON (shown.experience_id) shown.* FROM ${MEMBERSHIPS} shown
             JOIN ${KINDS} shown_kind ON shown_kind.id = shown.kind_id
            WHERE ${shownSql('shown', days)}
            ORDER BY shown.experience_id, ${shownOrderSql(days)}) ${membership} ON ${membership}.experience_id = ${experience}.id
      LEFT JOIN ${KINDS} ${kind} ON ${kind}.id = ${membership}.kind_id`;
}

/**
 * The three columns a reader-facing row carries for its kind: `kind_id`,
 * `kind_name` and `kind_priority` (the kind's display order — what the list
 * groups and orders by). Over the aliases `rowKindJoinSql` introduced.
 */
export function rowKindSelectSql(membership = 'm', kind = 'k'): string {
  return `${membership}.kind_id, ${kind}.name AS kind_name, ${kind}.display_priority AS kind_priority`;
}

/**
 * Every kind the place is offered in, as a `json` array of `{ kind_id,
 * kind_name, kind_priority, type, source_id, external_id, source_membership }`
 * in the kinds' display order (ADR-0084, #1245). `source_membership` is the
 * kind's own listing (#1289): a World Heritage Site UNESCO delisted is former
 * in that kind while another kind still lists the place.
 *
 * A place belongs to no kind; kinds are properties hung on it, and none is the
 * primary one. So a reader that shows the place shows it in each of these: the
 * Capitoline Museums in Art Museums and in Archaeology, each with its own type
 * and the id its own source knows it by. Only offered memberships — admitted
 * and passed — since a kind that refused the place or has not shown it yet is
 * not one a reader finds it in.
 *
 * The card and search name every kind the place is offered in, and so does a
 * row of a kind's section, whose place may be shown in no kind. A list or a map
 * that groups by kind names those that show it (`placeShownKindsSql`).
 *
 * `fameIn`, a region's id, adds each kind's `fame`, how well known the place is there
 * (`listFameSql`), null where the place has not been measured yet: what a
 * region's list is ordered by, across the kinds. Only the
 * list asks for it, so the world's points carry no bytes they do not read.
 *
 * `json` rather than `jsonb`: nothing compares or indexes the array, and on the
 * region list of Europe (661 places) building it as `jsonb` cost 9 ms more.
 */
export function placeKindsSql(experience = 'e', fameIn?: string): string {
  return kindsWhereSql(experience, membershipOfferedSql('pk'), fameIn);
}

/**
 * `placeKindsSql`'s array of the kinds that show the place on the days
 * (`shownSql`): the church crowded out of Rome's places of worship (ADR-0172)
 * and offered as a tower is in the towers' group alone.
 */
export function placeShownKindsSql(experience: string, days: ReadDays, fameIn?: string): string {
  return kindsWhereSql(experience, shownSql('pk', days), fameIn);
}

function kindsWhereSql(experience: string, which: string, fameIn: string | undefined): string {
  return `(SELECT COALESCE(${kindsAggregateSql(fameIn)}, '[]'::json)
         FROM ${MEMBERSHIPS} pk JOIN ${KINDS} pkk ON pkk.id = pk.kind_id
        WHERE pk.experience_id = ${experience}.id
          AND ${which})`;
}

/** A place's kinds as `placeKindsSql` aggregates them over `pk` and `pkk`: one entry per membership, in the kinds' order. */
function kindsAggregateSql(fameIn?: string): string {
  const fame = fameIn
    ? `, 'fame', ${listFameSql('pk', fameIn)}`
    : '';
  return `json_agg(json_build_object(
             'kind_id', pk.kind_id, 'kind_name', pkk.name, 'kind_priority', pkk.display_priority,
             'type', pk.type, 'source_id', pk.source_id, 'external_id', pk.external_id,
             'source_membership', pk.source_membership${fame})
           ORDER BY pkk.display_priority, pk.kind_id)`;
}

/**
 * `placeShownKindsSql` for many places at once, as a derived table of
 * `(experience_id, kinds)` for a `LEFT JOIN` on the place, over the places
 * `places` names (a `SELECT` of ids): a place with no shown kind has no row,
 * which the reader reads as `'[]'`. For a read whose rows repeat a place, so
 * the kinds are read once a place rather than once a row: the world map's
 * markers show a serial site once for each of its parts' points (#2301).
 */
export function shownKindsByPlaceSql(places: string, days: ReadDays): string {
  return `(SELECT pk.experience_id, ${kindsAggregateSql()} AS kinds
         FROM ${MEMBERSHIPS} pk JOIN ${KINDS} pkk ON pkk.id = pk.kind_id
        WHERE pk.experience_id IN (${places})
          AND ${shownSql('pk', days)}
        GROUP BY pk.experience_id)`;
}

/** The source whose run alone writes a place's description: UNESCO (ADR-0149). */
export const DESCRIPTION_SOURCE_ID = 1;

/**
 * The source whose text a place's description is, as `@tyr/shared/textCredits`
 * names it, or NULL (ADR-0149). `'unesco'` where the UNESCO source holds the
 * place, standing or not, and its description is UNESCO's text: unclaimed,
 * since a description is written by the UNESCO run or by a curator and by no
 * other source (`fieldFamilies.ts`), or claimed by a curator who said it is an
 * edit of UNESCO's (`metadata.descriptionAdaptedFrom`). A curator's own text,
 * as Aksum's is, carries none. Read off the membership and the claim rather
 * than the run's mark (`metadata.unesco`), which a row has only once a run has
 * stamped it.
 */
export function descriptionSourceSql(experience = 'e'): string {
  return `CASE WHEN ${experience}.description IS NOT NULL
                 AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ds
                              WHERE ds.experience_id = ${experience}.id AND ds.source_id = ${DESCRIPTION_SOURCE_ID})
                 AND (NOT ${descriptionClaimedSql(experience)}
                      OR ${experience}.metadata->>'descriptionAdaptedFrom' = 'unesco')
               THEN 'unesco' END`;
}

/**
 * Whether the description is a curator's edit of its source's text, which the
 * credit calls an adaptation (ADR-0149): claimed, and said to be an edit.
 * False wherever `descriptionSourceSql` is NULL.
 */
export function descriptionAdaptedSql(experience = 'e'): string {
  return `(${descriptionClaimedSql(experience)}
           AND COALESCE(${experience}.metadata->>'descriptionAdaptedFrom' = 'unesco', FALSE)
           AND ${descriptionSourceSql(experience)} IS NOT NULL)`;
}

function descriptionClaimedSql(experience: string): string {
  return claimedSql(experience, 'description');
}

/**
 * The kinds that hold a work a place shows, by the memberships that place its
 * link (`experience_treasure_placements`, #1252), in the kinds' display order
 * (#1263): of the Capitoline Museums' finds, the Capitoline Wolf is held by Art
 * Museums and Archaeology both. Only offered memberships, as `placeKindsSql`
 * reads them. A link no offered membership places reads as none, and the card
 * shows it whichever kind is chosen. `link` is the `experience_treasures` alias.
 */
export function linkKindsSql(link: string): string {
  return `(SELECT COALESCE(array_agg(lm.kind_id ORDER BY lk.display_priority, lm.kind_id), '{}')
         FROM experience_treasure_placements lp
         JOIN ${MEMBERSHIPS} lm ON lm.id = lp.membership_id
         JOIN ${KINDS} lk ON lk.id = lm.kind_id
        WHERE lp.link_id = ${link}.id AND ${membershipOfferedSql('lm')})`;
}

/**
 * The place's shown membership in one kind (`shownSql`), joined as
 * `membership` with its kind as `kind`: the place in that kind, or no row at
 * all (ADR-0084, #1245). A place crowded out of that kind is not in its filter
 * (ADR-0172).
 *
 * What a kind filter is: a place is in a kind by any of its memberships, not by
 * the one its first source brought, and the row it answers with carries that
 * kind's type and colour. `(experience_id, kind_id)` is unique, so the join
 * adds no rows.
 */
export function kindMembershipJoinSql(
  experience: string, membership: string, kind: string, kindExpr: string, days: ReadDays,
): string {
  return `JOIN ${MEMBERSHIPS} ${membership} ON ${membership}.experience_id = ${experience}.id
                                          AND ${membership}.kind_id = ${kindExpr}
                                          AND ${shownSql(membership, days)}
      JOIN ${KINDS} ${kind} ON ${kind}.id = ${membership}.kind_id`;
}

/**
 * The place has a membership in this kind, offered or not. For a person's own
 * record — the places they visited — which stays theirs whatever a kind's rule
 * or the gate later says (ADR-0024); a reader-facing set asks
 * `kindMembershipJoinSql` instead.
 */
export function placeHasKindSql(experience: string, kindExpr: string): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ${INNER}
        WHERE ${INNER}.experience_id = ${experience}.id AND ${INNER}.kind_id = ${kindExpr}
          AND ${kindRecordSql(INNER)})`;
}

/**
 * The place is shown in this kind: the kinds a region list's row carries
 * (`placeShownKindsSql`), asked of one of them, so a list read in one kind holds
 * exactly the rows the whole list shows under it.
 */
export function placeShownInKindSql(experience: string, kindExpr: string, days: ReadDays): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ${INNER}
        WHERE ${INNER}.experience_id = ${experience}.id AND ${INNER}.kind_id = ${kindExpr}
          AND ${shownSql(INNER, days)})`;
}
