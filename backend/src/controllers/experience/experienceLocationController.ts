/**
 * Where a reader finds a place, and its places (ADR-0232 decision 3).
 *
 * Both reads answer pins, not points: a place holds one coordinate, so a place
 * is one row, its pin (`placePins.ts`). Seville's site answers its three
 * components and no row of its own; the Monasteries of Haghpat and Sanahin its
 * two monasteries and the gate; *Maman* its casts.
 */

import type { z } from 'zod/v4';
import {
  type ExperienceLocation,
  type ExperienceLocationDetail,
  type ExperienceLocationsResponse,
  type PlaceTime,
  type RegionExperienceLocation,
  type RegionExperienceLocationsResponse,
  type RegionGroundsResponse,
} from '../../api/responses/experiences.js';
import type { WebsiteAddress } from '../../api/responses/website.js';
import { pool } from '../../db/index.js';
import {
  overPlacePins, pinArticleSql, pinNameSql, pinOfPartSql, pinPictureSql, pinReferenceSql, pinRoughSql, pinWebsiteSql,
  type PlacePinArm,
} from '../../db/placePins.js';
import { claimedSql } from '../../db/claims.js';
import { websitesSql } from '../../db/websiteWriter.js';
import { MEMBERSHIPS, componentRecordSql, membershipOfferedSql } from '../../db/membership.js';
import { readableByIdSql } from '../../db/readerPredicates.js';
import { notRejectedInSql } from './experienceRegionQuery.js';
import { maySeeUnreadExperience, seesRejectedIn } from './experienceScope.js';
import { listedCreditOf, toSixDecimals } from './experienceAnswerRows.js';
import { drawnGroundsOf, groundShapesInView, groundsOf } from './placeGrounds.js';
import { joinedListsOf } from './partListingDates.js';
import { placeTimeOf, placeTimeSql, type StoredTime } from './placeTime.js';
import { REGION_PLACES_WITH, regionPinDrawnSql } from './regionPlaces.js';
import { badRequest, notFound } from '../../middleware/errorHandler.js';
import { standsOnReading } from '../../services/sync/oldMeridians.js';
import { parseBbox } from '../../db/bboxEnvelopes.js';
import type {
  experienceLocationsQuerySchema, idParamSchema, regionIdParamSchema,
} from '../../types/index.js';
import type { regionGroundsQuerySchema } from '../../types/regionGroundsSchema.js';

/**
 * A pin as both location reads select it. `pg` hands over float8 as a number.
 */
interface PinRow {
  id: number;
  experience_id: number;
  name: string | null;
  external_ref: string | null;
  approximate: ExperienceLocation['approximate'];
  longitude: number;
  latitude: number;
  in_region: boolean;
  image_url: string | null;
  image_credit: ExperienceLocation['image_credit'];
}

/**
 * The columns of one pin of the arm `arm`, shown for the place `e`: the pin's
 * place is `arm.pin`. `inRegion` is the SQL of where the place must be placed
 * for `in_region`, over `er.region_id`. What a pin is drawn, keyed and hovered
 * by, which both reads send; the object's own read adds what its card's list
 * of places reads (#657).
 */
function pinColumnsSql(arm: PlacePinArm, inRegion: string): string {
  const pin = arm.pin;
  const placedThere = inRegion === 'true'
    ? 'true'
    : `EXISTS (SELECT 1 FROM experience_regions er WHERE er.experience_id = ${pin}.id AND er.region_id ${inRegion})`;
  return `${pin}.id,
        ${arm.placeId} AS experience_id,
        ${pinNameSql(pin, 'e')} AS name,
        ${pinReferenceSql(pin)} AS external_ref,
        ${pinRoughSql(pin)} AS approximate,
        ST_X(${pin}.pin) AS longitude,
        ST_Y(${pin}.pin) AS latitude,
        ${pinPictureSql(pin)},
        ${placedThere} AS in_region`;
}

/**
 * The keys both reads send, from a row either one selects. Mapped key by key
 * rather than passed through: a column a SELECT gains is not a key the
 * response gains until this function names it, and the schema has to name it
 * too. `own_pin` is sent only when true, as the last key, so the parts' pins
 * repeat one object shape for compression (ADR-0211 has the measurement).
 */
function locationOf(row: PinRow): ExperienceLocation {
  return {
    id: row.id,
    experience_id: row.experience_id,
    name: row.name,
    external_ref: row.external_ref,
    longitude: toSixDecimals(row.longitude),
    latitude: toSixDecimals(row.latitude),
    approximate: row.approximate ?? null,
    in_region: row.in_region,
    image_url: row.image_url,
    image_credit: row.image_credit ?? null,
    own_pin: ownPinOf(row),
  };
}

/**
 * A pin as the region's batch sends it (#657), in the key order of
 * `locationOf`. An object's own pin repeats its row in the region's list, so
 * it leaves out its name where that is the row's (an own pin's name is the
 * row's or null, `pinNameSql`), and its reference and its picture with the
 * credit where it has none. A credit's file page is left out where it is the
 * Commons page of the picture (`listedCreditOf`).
 */
function regionPinOf(row: PinRow): RegionExperienceLocation {
  const own = ownPinOf(row);
  const pictured = row.image_url !== null || row.image_credit !== null;
  return {
    id: row.id,
    experience_id: row.experience_id,
    ...(own && row.name !== null ? {} : { name: row.name }),
    ...(own && row.external_ref === null ? {} : { external_ref: row.external_ref }),
    longitude: toSixDecimals(row.longitude),
    latitude: toSixDecimals(row.latitude),
    approximate: row.approximate ?? null,
    in_region: row.in_region,
    ...(own && !pictured ? {} : {
      image_url: row.image_url,
      image_credit: listedCreditOf(row.image_credit ?? null, row.image_url),
    }),
    own_pin: own,
  };
}

/** A pin is the object's own where its place is the object (#2534). */
function ownPinOf(row: PinRow): true | undefined {
  return row.id === row.experience_id ? true : undefined;
}

/**
 * The leaf region the pin of `arm` lies in, with its ancestors, in the world
 * view of the region bound as `regionParam`: "Europe > France > Paris", which
 * a card writes under a place outside the region on screen. A select-list
 * column `region_path`, null where the place lies in no leaf of that world
 * view.
 */
function pinRegionPathSql(arm: PlacePinArm, regionParam: string): string {
  return `(
        WITH RECURSIVE
        leaf AS (
          SELECT r.id, r.name, r.parent_region_id
          FROM experience_regions er
          JOIN regions r ON er.region_id = r.id
          WHERE er.experience_id = ${arm.pin}.id
            AND r.is_leaf = true
            AND r.world_view_id = (SELECT world_view_id FROM regions WHERE id = ${regionParam})
          LIMIT 1
        ),
        ancestors AS (
          SELECT id, name, parent_region_id, 0 as depth FROM leaf
          UNION ALL
          SELECT r.id, r.name, r.parent_region_id, a.depth + 1
          FROM regions r
          JOIN ancestors a ON r.id = a.parent_region_id
        )
        SELECT string_agg(name, ' > ' ORDER BY depth DESC) FROM ancestors
      ) AS region_path`;
}

/** The list's order: a component's reference, then the name, then the id. */
const PIN_ORDER = 'external_ref, name, id';

// =============================================================================
// Batch Location Fetching (eliminates N+1 for experience lists/markers)
// =============================================================================

/**
 * The pins of every object a region shows (batch)
 * GET /api/experiences/by-region/:regionId/locations
 *
 * One query returning every pin grouped by the object that shows it. Used by
 * the map's markers and the list to avoid a read per object.
 */
export async function getRegionExperienceLocations(
  { params: { regionId }, caller }: {
    params: z.output<typeof regionIdParamSchema>;
    caller?: Express.User;
  },
): Promise<RegionExperienceLocationsResponse> {
  // Follows the list and its sections: the pins for the rows the list is
  // showing, and for the places of each kind's section (ADR-0217 decision 7).
  // A place a curator rejected from the region is no reader's: the map would
  // count it in the heat though the list leaves it out (#3658).
  const rejected = await seesRejectedIn(caller, regionId) ? '' : `AND ${notRejectedInSql('$1')}`;

  // What draws, keys and hovers a pin, and nothing only a card reads: its
  // card reads the rest from the object's own read (#657).
  const query = `
      ${REGION_PLACES_WITH}
      ${overPlacePins(arm => `
      SELECT
        ${pinColumnsSql(arm, '= $1')}
      FROM ${arm.from}
      WHERE ${regionPinDrawnSql(arm)}
        ${rejected}
      `)}
      ORDER BY experience_id, ${PIN_ORDER}
    `;

  const result = await pool.query<PinRow>(query, [regionId]);

  // Keyed by the object id, which JSON carries as a string key.
  const locationsByExperience: Record<string, RegionExperienceLocation[]> = {};
  for (const row of result.rows) {
    const pins = locationsByExperience[row.experience_id] ?? [];
    pins.push(regionPinOf(row));
    locationsByExperience[row.experience_id] = pins;
  }

  // An area or a line standing on its own outline or line is drawn as it from
  // its zoom, and at its pin below it (#2652), whether it is the object or one
  // of a whole's places (ADR-0242), so keyed by the place the pin is. Its
  // outline or line itself is read for the view the map is drawing
  // (`getRegionGrounds`, ADR-0241).
  const pinned = new Set(result.rows.map(row => row.id));
  return { locationsByExperience, groundsByExperience: await groundsOf([...pinned]) };
}

// =============================================================================
// One object's pins
// =============================================================================

/** The dates of each of the places `ids` that holds any, by place, and the kinds they are worded by: few of a site's hundreds of parts do. */
async function datesOf(ids: readonly number[]): Promise<Map<number, { time: PlaceTime; kind_ids: number[] }>> {
  if (ids.length === 0) return new Map();
  const { rows } = await pool.query<{ id: number; time: StoredTime; kind_ids: number[] }>(
    `SELECT e.id, ${placeTimeSql('e')} AS time,
            ARRAY(SELECT m.kind_id FROM ${MEMBERSHIPS} m WHERE m.experience_id = e.id AND m.kind_id IS NOT NULL AND ${membershipOfferedSql('m')}
                   ORDER BY m.kind_id) AS kind_ids
       FROM experiences e
      WHERE e.id = ANY($1::int[]) AND EXISTS (SELECT 1 FROM place_periods held WHERE held.experience_id = e.id)`,
    [ids],
  );
  return new Map(rows.map(row => [row.id, { time: placeTimeOf(row.time), kind_ids: row.kind_ids }]));
}

/**
 * Where a reader finds one object: its pin and its places'
 * GET /api/experiences/:id/locations
 * Query params:
 *   - regionId: which places lie in this region (`in_region`)
 */
export async function getExperienceLocations(
  { params: { id: experienceId }, query, caller }: {
    params: z.output<typeof idParamSchema>;
    query: z.output<typeof experienceLocationsQuerySchema>;
    caller: Express.User | undefined;
  },
): Promise<ExperienceLocationsResponse> {
  const regionId = query.regionId ?? null;
  // A curator whose scope reaches the object is shown its unread places too
  // (ADR-0025): the existence gate and the list ask the same question.
  const maySeeUnread = await maySeeUnreadExperience(caller?.id, caller?.role, experienceId);

  // The object exists *and* is one this catalogue still offers to a reader, or
  // one a curator in scope may open whatever its kind said (ADR-0222): a
  // refused museum answers 404 here as `GET /:id` does (the British Museum,
  // id 6205).
  const expResult = await pool.query<{ id: number; name: string }>(
    `SELECT e.id, e.name FROM experiences e
     WHERE e.id = $1 AND ${readableByIdSql('$2::boolean')}`,
    [experienceId, maySeeUnread],
  );
  if (expResult.rows.length === 0) throw notFound('Experience not found');

  // A curator in scope is shown every leaf with a pin, the unread ones too,
  // which a reader is not: the relaxation is composed only for that curator,
  // so a reader's read asks nothing of a stored point. The region, where one
  // is named, is bound second.
  const inRegion = regionId ? '= $2' : 'true';
  const shownTo = (arm: PlacePinArm) => (maySeeUnread ? `(${arm.where} OR ${arm.pinned})` : arm.where);
  const pinOfPlace = (arm: PlacePinArm) => `
    SELECT
      ${pinColumnsSql(arm, inRegion)},
      ${arm.pin}.curated_fields::text[] AS curated_fields,
      ${pinArticleSql(arm.pin)},
      ${pinWebsiteSql(arm.pin)},
      CASE WHEN ${pinOfPartSql(arm.pin)} THEN ${websitesSql(arm.pin)} END AS websites,
      ${regionId ? pinRegionPathSql(arm, '$2') : 'NULL::text AS region_path'},
      CASE WHEN ${pinOfPartSql(arm.pin)} THEN NULLIF(${arm.pin}.subtitle, '') END AS description,
      (SELECT item_rec.wikidata_items[1] FROM ${MEMBERSHIPS} item_rec
        WHERE item_rec.experience_id = ${arm.pin}.id AND ${componentRecordSql('item_rec')}
        ORDER BY item_rec.whole_id LIMIT 1) AS wikidata_item,
      -- What the list gives where the run read it from an old meridian (ADR-0360); said only of a pin on that reading.
      (SELECT json_build_object('meridian', old_rec.reported_meridian, 'longitude', old_rec.published_longitude)
         FROM ${MEMBERSHIPS} old_rec
        WHERE old_rec.experience_id = ${arm.pin}.id AND ${componentRecordSql('old_rec')}
          AND old_rec.reported_meridian IS NOT NULL AND NOT ${claimedSql(arm.pin, 'location')}
        ORDER BY old_rec.whole_id LIMIT 1) AS old_meridian,
      ${pinOfPartSql(arm.pin)} AS is_part,
      NOT (${arm.where}) AS unread,
      -- A part a curator turned down stays unread (ADR-0053): its record's mark
      -- tells the two apart (#859).
      NOT (${arm.where}) AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} refused_rec
        WHERE refused_rec.experience_id = ${arm.pin}.id AND ${componentRecordSql('refused_rec')}
          AND refused_rec.refused_at IS NOT NULL) AS refused
    FROM ${arm.from}
    WHERE ${arm.placeId} = $1 AND ${shownTo(arm)}`;
  const result = await pool.query<PinRow & {
    curated_fields: string[]; wikipedia_url: string | null; website: string | null; websites?: WebsiteAddress[] | null; region_path: string | null;
    description: string | null; wikidata_item: string | null; old_meridian?: ExperienceLocationDetail['old_meridian'] | null; is_part: boolean; unread: boolean; refused: boolean;
  }>(
    `${overPlacePins(pinOfPlace)}
    ORDER BY ${PIN_ORDER}`,
    regionId ? [experienceId, regionId] : [experienceId],
  );

  const partIds = result.rows.filter(row => row.is_part).map(row => row.id);
  const joined = partIds.length > 0 ? await joinedListsOf(pool, experienceId) : null;
  const dates = await datesOf(partIds);
  const locations: ExperienceLocationDetail[] = result.rows.map(row => ({
    ...locationOf(row),
    ...dates.get(row.id),
    curated_fields: row.curated_fields,
    wikipedia_url: row.wikipedia_url ?? null,
    website: row.website,
    ...(row.websites ? { websites: row.websites } : {}),
    region_path: row.region_path,
    description: row.description,
    wikidata_item: row.wikidata_item,
    ...(row.old_meridian && standsOnReading(row.longitude, row.old_meridian) ? { old_meridian: row.old_meridian } : {}),
    is_part: row.is_part,
    unread: row.unread,
    refused: row.refused,
    joined_list: joined?.get(row.id) ?? null,
  }));

  // A crowded-out place's card is read here, not in its region's batch, and
  // the map draws it as its outline or line all the same (#2652): one place,
  // so with its outline or line, cut for every zoom, and its parts each on
  // their own (ADR-0242).
  const parts = locations.filter(loc => loc.is_part && loc.id !== experienceId).map(loc => loc.id);
  const drawn = await drawnGroundsOf([experienceId, ...parts]);
  const { [experienceId]: ground, ...partGrounds } = drawn;
  return {
    experienceId,
    experienceName: expResult.rows[0].name,
    locations,
    totalLocations: locations.length,
    regionId,
    ...(ground ? { ground } : {}),
    ...(Object.keys(partGrounds).length > 0 ? { partGrounds } : {}),
  };
}

/**
 * The outlines and lines of a region's places in view (ADR-0241)
 * GET /api/experiences/by-region/:regionId/grounds
 *
 * The other half of the points read's grounds: each place it answers for that
 * is drawn as its outline or line at the zoom asked and meets the box. The map
 * asks it as it moves, so what a reader loads for grounds follows what is in
 * view at the zoom drawn rather than the region's catalogue.
 */
export async function getRegionGrounds(
  { params: { regionId }, query: q, caller }: {
    params: z.output<typeof regionIdParamSchema>;
    query: z.output<typeof regionGroundsQuerySchema>;
    caller?: Express.User;
  },
): Promise<RegionGroundsResponse> {
  // The schema refused a box it could not read, so this one parses.
  const box = parseBbox(q.bbox);
  if (!box) throw badRequest('bbox must be four numbers: west,south,east,north');
  return {
    shapesByExperience: await groundShapesInView({
      regionId, box, zoom: q.zoom,
      withRejected: await seesRejectedIn(caller, regionId),
    }),
  };
}
