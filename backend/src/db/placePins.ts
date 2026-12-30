/**
 * Where a reader finds a place: its pin, and the pins of its leaves, the
 * places at the bottom of its parts (ADR-0211, ADR-0232 decision 3). A place
 * with a pin is drawn at it once, whatever number of sources gave it a
 * coordinate: its pin is the one `place_ground()` derives
 * (`db/init/08-ground.sql`), the coordinate or a point on its own outline or
 * line (ADR-0218 decision 5). A whole shows its leaves' pins: Seville's site,
 * of shape `none`, is the cathedral, the Alcázar and the Archivo de Indias and
 * no pin of its own; *Maman* is its casts in Bilbao, Ottawa, Minato and
 * London. A whole that holds a pin, an area its parts made, shows its own pin
 * beside its leaves'.
 *
 * Every reader of "where a place is" composes this module, in the three
 * shapes a read takes:
 *
 * - `overPlacePins` writes a reader's query once per arm and unions the arms
 *   at the top of the statement, for a read over many places (the world layer,
 *   a region's pins). Each arm is planned on its own, as the point arms were
 *   (ADR-0211 has the measurement).
 * - `placePinsSql` is the same rule as a derived table of (place, pin's
 *   place), for a read about one place, where the place's id reaches both arms.
 * - `wholeFocusSql` frames a whole by its leaves' pins (#2122).
 *
 * A leaf is drawn while a reader is shown it (`whole_leaves.offered`, the
 * whole's "k of N"), and a place's own pin while the place is shown, which
 * the caller asks (`placeShownSql`, `placeOrPartOfferedSql`).
 */

import { claimedSql } from './claims.js';
import {
  MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID, componentRecordSql, kindRecordSql, membershipAdmittedSql,
} from './membership.js';
import { hasPinSql, shownByPartsSql } from './readerPredicates.js';
import { andHeldOnDaysSql } from './partsOnDays.js';
import { TODAY, placeStandsSql, type ReadDays } from './readDays.js';

/** One way a place shows a pin: the tables it is read from, the place it is shown by, and the place it is the pin of. */
export interface PlacePinArm {
  /** The FROM clause: binds `e` (the place that shows the pin) and `pin` (the place whose pin it is). */
  from: string;
  /** The id of the place that shows the pin, as a column expression. */
  placeId: string;
  /** The alias of the place whose pin the row is: `e` on the place's own arm. */
  pin: string;
  /** What the arm asks of the pin before a reader is shown it: it is one, and a leaf is offered. */
  where: string;
  /**
   * What the arm asks of the pin before a curator in scope is shown it: an
   * unread leaf too, never one its source withdrew or a curator judged lost.
   */
  pinned: string;
  /**
   * The places this arm shows pins for, as a `SELECT` of ids: wholes for the
   * leaves' arm, whose rows repeat their whole. Absent on the place's own arm,
   * which is how a read tells a place's own pin from a leaf's.
   */
  wholes?: string;
}

/**
 * Whether a curator in scope is shown the leaf `leaf`, unread or not: it has a
 * pin, it stands, and where a record places it in a whole, one such record is
 * still given and not refused, read or not (`whole_leaves_expected()` asks
 * the same and the gate besides). What the curator's list of a whole's places
 * shows and what their frame of it frames.
 */
function leafPinnedSql(leaf: string): string {
  const rec = `${leaf}_rec`;
  const inWhole = `${rec}.experience_id = ${leaf}.id AND ${rec}.whole_id <> ${rec}.experience_id`;
  return `${hasPinSql(leaf)} AND ${placeStandsSql(leaf, TODAY)}
      AND (NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ${rec} WHERE ${inWhole})
           OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ${rec}
                       WHERE ${inWhole} AND ${membershipAdmittedSql(rec)} AND ${rec}.source_membership = 'present'))`;
}

/**
 * The place's own pin, and its leaves' pins shown by the whole: a whole's
 * leaves are read from `whole_leaves`, at any depth, so a nested whole is
 * shown by the places its count counts.
 */
export const PLACE_PIN_ARMS: readonly PlacePinArm[] = [
  {
    from: 'experiences e',
    placeId: 'e.id',
    pin: 'e',
    where: hasPinSql('e'),
    pinned: hasPinSql('e'),
  },
  {
    from: `whole_leaves wl
           JOIN experiences lf ON lf.id = wl.leaf_id
           JOIN experiences e ON e.id = wl.whole_id`,
    placeId: 'wl.whole_id',
    pin: 'lf',
    where: `wl.offered AND ${hasPinSql('lf')}`,
    pinned: leafPinnedSql('lf'),
    wholes: 'SELECT whole_id FROM whole_leaves',
  },
];

/**
 * A query over the pins places show: `arm` writes one SELECT given an arm, and
 * the arms are joined by UNION ALL. An ORDER BY goes outside, over the union's
 * own column names.
 */
export function overPlacePins(arm: (source: PlacePinArm) => string): string {
  return PLACE_PIN_ARMS.map(source => `(${arm(source)})`).join('\nUNION ALL\n');
}

/**
 * The (place_id, pin_id) pairs of every pin a place shows, as a derived table:
 * `pin_id` is the place whose pin it is, the place itself or a leaf.
 */
export function placePinsSql(): string {
  const pairs = overPlacePins(({ from, placeId, pin, where }) =>
    `SELECT ${placeId} AS place_id, ${pin}.id AS pin_id FROM ${from} WHERE ${where}`);
  return `(${pairs})`;
}

/**
 * The places whose pins the place `place` shows, as a FROM item binding
 * `alias` to every column of `experiences`: the place where it has a pin, and
 * its offered leaves with one, each arm an index probe on `place`. `leaves`
 * says which leaves count: `offered` (a reader's), or `pinned`, the ones a
 * curator in scope is shown, a reader's and the unread ones too, never a
 * withdrawn one (`leafPinnedSql`): the leaves their list of the place shows
 * (`PlacePinArm.where` or `pinned`), so the frame covers every listed pin.
 * In a list read as of past `days`, the leaves the place held then.
 */
export function pinsShownSql(place: string, alias: string, leaves: 'offered' | 'pinned' = 'offered', days: ReadDays = TODAY): string {
  const own = `${alias}_own`;
  const link = `${alias}_wl`;
  const leaf = `${alias}_leaf`;
  const offered = `${link}.offered AND ${hasPinSql(leaf)}`;
  const shown = leaves === 'offered' ? offered : `(${offered} OR ${leafPinnedSql(leaf)})`;
  return `(SELECT ${own}.* FROM experiences ${own} WHERE ${own}.id = ${place} AND ${hasPinSql(own)}
        UNION ALL
        SELECT ${leaf}.* FROM whole_leaves ${link}
          JOIN experiences ${leaf} ON ${leaf}.id = ${link}.leaf_id
         WHERE ${link}.whole_id = ${place} AND ${shown}${andHeldOnDaysSql(link, days)}) AS ${alias}`;
}

/**
 * Where the whole `place` is (#2122), as a json object `{bbox, anchorPoint}`
 * over its leaves' pins, or NULL where it shows none. A whole has no
 * coordinate of its own: a reader is sent to its places, and a map frames it
 * by them.
 *
 * Measured by `geometry_focus()`, the one rule a region's frame is measured
 * by, so a whole whose places lie either side of the antimeridian is a
 * window across it (`west > east`, with the anchor in it) rather than the
 * world. Nothing in TypeScript decides it again
 * (`regionFocusAntimeridian.test.ts`). Its degrees are sent to six places,
 * about 11 cm.
 */
export function wholeFocusSql(place: string, leaves: 'offered' | 'pinned' = 'offered', days: ReadDays = TODAY): string {
  const degrees = (value: string) => `round(${value}::numeric, 6)`;
  return `(SELECT json_build_object(
             'bbox', json_build_array(${['west', 'south', 'east', 'north'].map(edge => degrees(`wf.${edge}`)).join(', ')}),
             'anchorPoint', json_build_array(${degrees('wf.center_lng')}, ${degrees('wf.center_lat')}))
           FROM geometry_focus((SELECT ST_Collect(wf_pin.pin) FROM ${pinsShownSql(place, 'wf_pin', leaves, days)})) wf
          WHERE wf.west IS NOT NULL)`;
}

/**
 * Whether the pin of `pin` is a part's, a place inside a whole: what a reader
 * shows for it is its own picture, line and article, never its whole's. The
 * Giralda, which a curator put into Seville's site, shows its own picture
 * (#2531). Whoever made it a part: UNESCO's list, a Wikidata statement or a
 * curator's word.
 */
export function pinOfPartSql(pin: string): string {
  return `EXISTS (SELECT 1 FROM experience_parts pop WHERE pop.part_id = ${pin}.id)`;
}

/**
 * The wholes a reader is shown the place `place` in, by id: those whose arm of
 * `PLACE_PIN_ARMS` draws its pin, so what a list says is a part of what is what
 * the map draws. NULL on a place in none. As of past days, the wholes that held
 * it then: none, for the Church of Colònia Güell as of 1995.
 */
export function wholesOfPinSql(place: string, days: ReadDays): string {
  return `(SELECT array_agg(wp.whole_id ORDER BY wp.whole_id) FROM whole_leaves wp
            WHERE wp.leaf_id = ${place}.id AND wp.offered AND ${hasPinSql(place)}${andHeldOnDaysSql('wp', days)})`;
}

/**
 * What a reader calls the pin of `pin`, shown for the place `e`: the place's
 * name, but null where it is a component of `e` that the list named nothing
 * and the part is named for its site with its reference
 * (`component_part_name()`): beside the site's other places it would repeat
 * the site's name, so the web labels it by the reference or the coordinate
 * (`locationLabel`): "1708-003" for a section of the Via Appia. Only that
 * name: one that merely starts with the site's is the part's own, a source's
 * "Via Appia (Northern section)", a curator's, or the country that tells
 * "Białowieża Forest (Poland)" from its Belarusian half
 * (`component_part_name_apart()`). The cheap prefix is asked first, so the
 * record is read only for a pin that may be so named.
 */
export function pinNameSql(pin: string, e: string): string {
  return `CASE WHEN ${pin}.id <> ${e}.id AND starts_with(${pin}.name, ${e}.name || ' (')
                AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} name_rec
                             WHERE name_rec.experience_id = ${pin}.id AND ${componentRecordSql('name_rec')}
                               AND ${pin}.name = ${e}.name || ' (' || name_rec.external_id || ')') THEN NULL
               WHEN names_nothing(${pin}.name) THEN NULL
               ELSE ${pin}.name END`;
}

/**
 * The reference the list gives the part `pin`, as a select-list column
 * `external_ref`: its record of World Heritage components, the earliest
 * whole's (`componentRecordSql`), such as `1708-003`. Null on a place no list
 * names a component.
 */
export function pinReferenceSql(pin: string): string {
  return `(SELECT ref_rec.external_id FROM ${MEMBERSHIPS} ref_rec
            WHERE ref_rec.experience_id = ${pin}.id AND ${componentRecordSql('ref_rec')}
            ORDER BY ref_rec.whole_id LIMIT 1)`;
}

/**
 * Another source places the place `place` (an id expression) precisely: a
 * membership of a kind other than World Heritage, not refused, whose view
 * holds a coordinate no rough reading marks. A rough list line never beats it:
 * a component that is also a church Places of worship places to the metre
 * stands where the church does, whatever minute the list wrote.
 */
export function placedPreciselyElsewhereSql(place: string): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} precise
                   WHERE precise.experience_id = ${place} AND ${kindRecordSql('precise')}
                     AND precise.source_id <> ${WORLD_HERITAGE_SOURCE_ID} AND ${membershipAdmittedSql('precise')}
                     AND precise.reported_location IS NOT NULL AND precise.reported_location_rough IS NULL)`;
}

/**
 * Why the record `rec` places its place `place` only roughly, `whole-minute`
 * or `shared`, or NULL where it places it well enough (#1853, ADR-0213
 * decision 5): the record's view is rough (`reported_location_rough`,
 * resolved by the site's run for the site's area, `partFieldsWriter.ts`), the
 * place still stands at the record's coordinate, to the sixth decimal as the
 * list is read, no curator has claimed the place's coordinate (one who placed
 * it, or kept the list's point, answered where it stands), and no other source
 * places it precisely (`placedPreciselyElsewhereSql`). The one rule of
 * "approximate": the ring a visitor's map draws (`pinRoughSql`) and the
 * *Where is it?* card (`roughRecordOpenSql`) both compose it.
 */
export function recordRoughSql(rec: string, place: string): string {
  const sixth = (axis: 'X' | 'Y', geom: string) => `round(ST_${axis}(${geom})::numeric, 6)`;
  return `CASE WHEN ${rec}.reported_location_rough IS NULL OR ${claimedSql(place, 'location')} THEN NULL
               WHEN ${sixth('X', `${place}.location`)} = ${sixth('X', `${rec}.reported_location`)}
                AND ${sixth('Y', `${place}.location`)} = ${sixth('Y', `${rec}.reported_location`)}
                AND NOT ${placedPreciselyElsewhereSql(`${place}.id`)}
               THEN ${rec}.reported_location_rough END`;
}

/**
 * Why the pin of `pin` stands only roughly where the place is, `whole-minute`
 * or `shared`, or NULL where it stands well enough: the reading of the first
 * of its records that reads it rough (`recordRoughSql`). A pin on an outline
 * or a line holds no coordinate a record could have given. Only a place
 * holding a rough record looks for it, an uncorrelated set hashed once per
 * statement, so a hot read pays next to nothing for every other pin.
 */
export function pinRoughSql(pin: string): string {
  return `CASE WHEN ${claimedSql(pin, 'location')} THEN NULL
               WHEN ${pin}.id IN (SELECT rough_place.experience_id FROM ${MEMBERSHIPS} rough_place
                                   WHERE rough_place.reported_location_rough IS NOT NULL)
               THEN (SELECT rough_read.reason
                       FROM (SELECT rough_rec.id, ${recordRoughSql('rough_rec', pin)} AS reason
                               FROM ${MEMBERSHIPS} rough_rec
                              WHERE rough_rec.experience_id = ${pin}.id AND rough_rec.reported_location_rough IS NOT NULL) rough_read
                      WHERE rough_read.reason IS NOT NULL
                      ORDER BY rough_read.id LIMIT 1) END`;
}

/**
 * The picture a reader sees on the pin of `pin`, as two select-list columns
 * `image_url` and `image_credit`: a part's own (ADR-0156 decision 3), and
 * null on any other pin, whose place shows its picture on its own card, which
 * the web then fills in (`pointPicture`).
 */
export function pinPictureSql(pin: string): string {
  return `CASE WHEN ${pinOfPartSql(pin)} THEN NULLIF(${pin}.image_url, '') END AS image_url,
          CASE WHEN ${pinOfPartSql(pin)} THEN ${pin}.metadata -> 'imageCredit' END AS image_credit`;
}

/**
 * The English Wikipedia article a reader follows from the pin of `pin`, as
 * the select-list column `wikipedia_url` (#1963): a part's own, never its
 * whole's, and null on any other pin, whose article is its place's.
 */
export function pinArticleSql(pin: string): string {
  return `CASE WHEN ${pinOfPartSql(pin)} THEN NULLIF(${pin}.metadata ->> 'wikipediaUrl', '') END AS wikipedia_url`;
}

/**
 * The official website a reader follows from the pin of `pin`, as the
 * select-list column `website` (#3650): a part's own, never its whole's, and
 * null on any other pin, whose website is its place's.
 */
export function pinWebsiteSql(pin: string): string {
  return `CASE WHEN ${pinOfPartSql(pin)} THEN NULLIF(${pin}.metadata ->> 'website', '') END AS website`;
}

/**
 * A point the place `e` stands at, as a geometry expression: its pin. A
 * record shown by its parts has none (ADR-0218), and stands at the point it
 * would take back were it to hold a coordinate again (`place_reference_point()`,
 * `db/init/08-ground.sql`: a curator's claimed point, else the one the order of
 * its sources shows, the World Heritage list's its most central component's),
 * else at its first leaf's pin; NULL where it has none of them. Where a tick
 * on the place is (`db/visits.ts`), and the point a membership separated from
 * it takes where the membership's own view gives none
 * (`insertSeparatedExperience`).
 */
export function placeStandsAtSql(e: string): string {
  const leaves = pinsShownSql(`${e}.id`, 'stands_pin');
  return `COALESCE(${e}.pin,
    place_reference_point(${e}.id, ${e}.claimed_location),
    (SELECT stands_pin.pin FROM ${leaves} ORDER BY stands_pin.id LIMIT 1))`;
}

/**
 * Where a reader is told a place is, as three select-list columns:
 * `longitude`, `latitude` and `focus` (#2122).
 *
 * **A place with a pin is at its pin** (ADR-0218 decisions 5 and 11): its
 * coordinate, else a point on its own outline or line. A place holds one
 * coordinate (ADR-0232 decision 3), so no point of it is nearer than another.
 *
 * **A record shown by its parts has no coordinate** (ADR-0205, ADR-0218;
 * `shownByPartsSql`): Seville's site is the cathedral, the Alcázar and the
 * Archivo de Indias, and no point of it stands for the other two. Its row
 * answers null on both axes, and as `focus` the frame of its leaves' pins
 * this caller is shown (`wholeFocusSql`), which a map frames it by. A whole
 * that shows no place answers null in all three and frames nothing.
 *
 * `maySeeUnreadParam` names the placeholder the caller binds `maySeeUnread`
 * to: a curator whose scope reaches the whole (ADR-0025) is framed by its
 * unread leaves too and never by a withdrawn one, as their read lists them.
 * A list read as of past `days` frames a whole by the places it held then.
 */
export function readerPositionSql(alias = 'e', maySeeUnreadParam?: string, days: ReadDays = TODAY): string {
  const place = `${alias}.id`;
  const focus = maySeeUnreadParam
    ? `CASE WHEN ${maySeeUnreadParam}::boolean THEN ${wholeFocusSql(place, 'pinned', days)} ELSE ${wholeFocusSql(place, 'offered', days)} END`
    : wholeFocusSql(place, 'offered', days);
  return `ST_X(${alias}.pin) as longitude,
      ST_Y(${alias}.pin) as latitude,
      CASE WHEN ${shownByPartsSql(alias)} THEN ${focus} END as focus`;
}

/**
 * Every place the object `site` (an `experiences` alias) is made of, the
 * object's own pin and its leaves' a curator in scope is shown
 * (`pinsShownSql`), in the list's order, as a jsonb array of `SitePoint`s, or
 * NULL where it shows none: what a curator's map draws around the question.
 * `except`, an int[] expression, names the places left out: the near-places
 * card draws a group's own places as the group's, never again as its site's
 * (#3264).
 */
export function sitePointsSql(site: string, except?: string): string {
  const leftOut = except ? `WHERE sp.id <> ALL(${except})` : '';
  return `(SELECT jsonb_agg(jsonb_build_object(
           'placeId', sp.id,
           'name', ${pinNameSql('sp', site)},
           'ref', ${pinReferenceSql('sp')},
           'latitude', ST_Y(sp.pin),
           'longitude', ST_X(sp.pin),
           -- A part's picture is its own row's (ADR-0156 decision 3); the
           -- object's own pin shows the object's picture on its card.
           'imageUrl', CASE WHEN ${pinOfPartSql('sp')} THEN NULLIF(sp.image_url, '') END,
           'imageCredit', CASE WHEN ${pinOfPartSql('sp')} THEN sp.metadata -> 'imageCredit' END)
         ORDER BY sp.id = ${site}.id DESC,
                  (SELECT min(sp_rec.listing_ordinal) FROM ${MEMBERSHIPS} sp_rec
                    WHERE sp_rec.experience_id = sp.id AND sp_rec.whole_id = ${site}.id) NULLS LAST, sp.id)
       FROM ${pinsShownSql(site + '.id', 'sp', 'pinned')}
      ${leftOut})`;
}
