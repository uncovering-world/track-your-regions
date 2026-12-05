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
  type ExperiencePoint,
  type ExperiencePointsResponse,
  type RegionExperienceLocation,
  type RegionExperienceLocationsResponse,
  type RegionGroundsResponse,
} from '../../api/responses/experiences.js';
import { pool } from '../../db/index.js';
import {
  overPlacePins, pinArticleSql, pinNameSql, pinOfPartSql, pinPictureSql, pinReferenceSql, pinRoughSql, type PlacePinArm,
} from '../../db/placePins.js';
import {
  placePointsSql, pointArticleSql, pointClaimsSql, pointItemSql, pointNameSql, pointOfPartSql, pointPictureSql,
  pointRoughSql, pointSubtitleSql,
} from '../../db/placePoints.js';
import { MEMBERSHIPS, componentRecordSql } from '../../db/membership.js';
import type { CheckValue, ExperienceLocationsRow } from '../../db/schema.generated.js';
import { readableByIdSql, offeredLocationSql, publishedContentSql } from '../../db/readerPredicates.js';
import { maySeeUnreadExperience } from './experienceScope.js';
import { drawnGroundsOf, groundShapesInView, groundsOf } from './placeGrounds.js';
import { regionPinDrawnSql, regionPlacesWith } from './regionPlaces.js';
import { badRequest, notFound } from '../../middleware/errorHandler.js';
import { parseBbox } from '../../db/bboxEnvelopes.js';
import type {
  experienceLocationsQuerySchema, idParamSchema, regionIdParamSchema, regionLocationsQuerySchema,
} from '../../types/index.js';
import type { regionGroundsQuerySchema } from '../../types/regionGroundsSchema.js';

/**
 * A pin as both location reads select it. `pg` hands over float8 as a number;
 * the claims column is an array of column names.
 */
interface PinRow {
  id: number;
  experience_id: number;
  name: string | null;
  external_ref: string | null;
  approximate: ExperienceLocation['approximate'];
  longitude: number;
  latitude: number;
  curated_fields: string[];
  in_region: boolean;
  image_url: string | null;
  image_credit: ExperienceLocation['image_credit'];
  wikipedia_url: string | null;
}

/**
 * The columns of one pin of the arm `arm`, shown for the place `e`: the pin's
 * place is `arm.pin`. `inRegion` is the SQL of where the place must be placed
 * for `in_region`, over `er.region_id`.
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
        ${pin}.curated_fields::text[] AS curated_fields,
        ${pinPictureSql(pin)},
        ${pinArticleSql(pin)},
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
    longitude: row.longitude,
    latitude: row.latitude,
    approximate: row.approximate ?? null,
    curated_fields: row.curated_fields,
    in_region: row.in_region,
    image_url: row.image_url,
    image_credit: row.image_credit ?? null,
    wikipedia_url: row.wikipedia_url ?? null,
  };
}

/** A pin is the object's own where its place is the object (#2534). */
function ownPinOf(row: PinRow): true | undefined {
  return row.id === row.experience_id ? true : undefined;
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
  { params: { regionId }, query: q }: {
    params: z.output<typeof regionIdParamSchema>;
    query: z.output<typeof regionLocationsQuerySchema>;
  },
): Promise<RegionExperienceLocationsResponse> {
  const includeChildren = q.includeChildren !== 'false';
  // Follows the list and its sections: the pins for the rows the list is
  // showing, and for the places of each kind's section (ADR-0217 decision 7).
  // `in_region` asks of the same regions the places were read from.
  const askedRegions = includeChildren ? 'IN (SELECT id FROM descendant_regions)' : '= $1';

  const query = `
      ${regionPlacesWith(includeChildren)}
      ${overPlacePins(arm => `
      SELECT
        ${pinColumnsSql(arm, askedRegions)},
        leaf_r.region_path
      FROM ${arm.from}
      LEFT JOIN LATERAL (
        WITH RECURSIVE
        leaf AS (
          SELECT r.id, r.name, r.parent_region_id
          FROM experience_regions er
          JOIN regions r ON er.region_id = r.id
          WHERE er.experience_id = ${arm.pin}.id
            AND r.is_leaf = true
            AND r.world_view_id = (SELECT world_view_id FROM regions WHERE id = $1)
          LIMIT 1
        ),
        ancestors AS (
          SELECT id, name, parent_region_id, 0 as depth FROM leaf
          UNION ALL
          SELECT r.id, r.name, r.parent_region_id, a.depth + 1
          FROM regions r
          JOIN ancestors a ON r.id = a.parent_region_id
        )
        SELECT string_agg(name, ' > ' ORDER BY depth DESC) as region_path
        FROM ancestors
      ) leaf_r ON true
      WHERE ${regionPinDrawnSql(arm)}
      `)}
      ORDER BY experience_id, ${PIN_ORDER}
    `;

  const result = await pool.query<PinRow & { region_path: string | null }>(query, [regionId]);

  // Keyed by the object id, which JSON carries as a string key.
  const locationsByExperience: Record<string, RegionExperienceLocation[]> = {};
  for (const row of result.rows) {
    const pins = locationsByExperience[row.experience_id] ?? [];
    pins.push({ ...locationOf(row), region_path: row.region_path, own_pin: ownPinOf(row) });
    locationsByExperience[row.experience_id] = pins;
  }

  // An area or a line standing on its own outline or line is drawn as it from
  // its zoom, and at its pin below it (#2652). Its outline or line itself is
  // read for the view the map is drawing (`getRegionGrounds`, ADR-0241).
  return { locationsByExperience, groundsByExperience: await groundsOf(Object.keys(locationsByExperience).map(Number)) };
}

// =============================================================================
// One object's pins
// =============================================================================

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
      CASE WHEN ${pinOfPartSql(arm.pin)} THEN NULLIF(${arm.pin}.subtitle, '') END AS description,
      (SELECT item_rec.wikidata_items[1] FROM ${MEMBERSHIPS} item_rec
        WHERE item_rec.experience_id = ${arm.pin}.id AND ${componentRecordSql('item_rec')}
        ORDER BY item_rec.whole_id LIMIT 1) AS wikidata_item,
      ${pinOfPartSql(arm.pin)} AS is_part,
      NOT (${arm.where}) AS unread
    FROM ${arm.from}
    WHERE ${arm.placeId} = $1 AND ${shownTo(arm)}`;
  const result = await pool.query<PinRow & {
    description: string | null; wikidata_item: string | null; is_part: boolean; unread: boolean;
  }>(
    `${overPlacePins(pinOfPlace)}
    ORDER BY ${PIN_ORDER}`,
    regionId ? [experienceId, regionId] : [experienceId],
  );

  const locations: ExperienceLocationDetail[] = result.rows.map(row => ({
    ...locationOf(row),
    own_pin: ownPinOf(row),
    description: row.description,
    wikidata_item: row.wikidata_item,
    is_part: row.is_part,
    unread: row.unread,
  }));

  // A crowded-out place's card is read here, not in its region's batch, and
  // the map draws it as its outline or line all the same (#2652): one place,
  // so with its outline or line, cut for every zoom.
  const ground = (await drawnGroundsOf([experienceId]))[experienceId];
  return {
    experienceId,
    experienceName: expResult.rows[0].name,
    locations,
    totalLocations: locations.length,
    regionId,
    ...(ground ? { ground } : {}),
  };
}

// =============================================================================
// The curator's point screens
// =============================================================================

/**
 * A stored point as the curator's read selects it. The claims column is an
 * array of column names by its NOT NULL default and by every writer.
 */
type PointRow = Pick<ExperienceLocationsRow, 'id' | 'experience_id' | 'name' | 'external_ref' | 'ordinal' | 'created_at'>
  & Pick<ExperienceLocationsRow, 'refused_at'> & {
    approximate: ExperiencePoint['approximate'];
    image_url: string | null;
    image_credit: ExperiencePoint['image_credit'];
    wikipedia_url: string | null;
    longitude: number;
    latitude: number;
    own_point: boolean;
    place_id: number;
    curated_fields: string[];
    curation_state: CheckValue<'experience_locations', 'curation_state'>;
    description: string | null;
    wikidata_item: string | null;
    is_part: boolean;
  };

/**
 * An object's stored points, for the curator's point screens
 * GET /api/experiences/:id/points
 *
 * The place's list of points in the curate dialog (`CurationPlaces`) and the
 * point correction it and a card's place row open (`PointCorrection`) still
 * write a point by its id (#583) until they are keyed to the place and its
 * records (#2652). Behind `requireCurator`: no reader's answer names a point.
 * It answers the unread points too, a gated arrival's being part of what a
 * curator judges, and leaves out a point its source stopped offering.
 */
export async function getExperiencePoints(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<ExperiencePointsResponse> {
  // A curator whose scope reaches the object is shown its unread points, as on
  // every by-id read (ADR-0025); another curator its published ones only.
  const maySeeUnread = await maySeeUnreadExperience(caller.id, caller.role, experienceId);
  const known = await pool.query(
    `SELECT 1 FROM experiences e WHERE e.id = $1 AND ${readableByIdSql('$2::boolean')}`, [experienceId, maySeeUnread],
  );
  if (known.rows.length === 0) throw notFound('Experience not found');
  const result = await pool.query<PointRow>(`
    SELECT
      el.id,
      -- The place asked about, which shows the point: a site's part's point is
      -- the site's here, as on the map (ADR-0100).
      pp.place_id AS experience_id,
      (el.experience_id = pp.place_id) AS own_point,
      el.experience_id AS place_id,
      ${pointNameSql('el')} AS name,
      el.external_ref,
      el.ordinal,
      ${pointRoughSql('el')} AS approximate,
      ST_X(el.location) as longitude,
      ST_Y(el.location) as latitude,
      el.created_at,
      ${pointClaimsSql('el')} AS curated_fields,
      el.curation_state,
      -- A refused point stays pending (ADR-0053): the mark tells the two apart (#859).
      el.refused_at,
      ${pointPictureSql('el')},
      ${pointArticleSql('el')},
      ${pointSubtitleSql('el')},
      ${pointItemSql('el')} AS wikidata_item,
      ${pointOfPartSql('el')} AS is_part
    FROM ${placePointsSql()} pp
    JOIN experience_locations el ON el.id = pp.location_id
    WHERE pp.place_id = $1
      AND ${offeredLocationSql()}
      AND ($2::boolean OR ${publishedContentSql('el')})
    ORDER BY el.ordinal, el.id
  `, [experienceId, maySeeUnread]);

  const points: ExperiencePoint[] = result.rows.map(row => ({
    id: row.id,
    experience_id: row.experience_id,
    place_id: row.place_id,
    name: row.name,
    external_ref: row.external_ref,
    ordinal: row.ordinal,
    longitude: row.longitude,
    latitude: row.latitude,
    approximate: row.approximate ?? null,
    created_at: row.created_at?.toISOString() ?? null,
    curated_fields: row.curated_fields,
    in_region: true,
    ...(row.own_point ? { own_point: true as const } : {}),
    image_url: row.image_url,
    image_credit: row.image_credit ?? null,
    wikipedia_url: row.wikipedia_url ?? null,
    curation_state: row.curation_state,
    refused_at: row.refused_at?.toISOString() ?? null,
    description: row.description,
    wikidata_item: row.wikidata_item,
    is_part: row.is_part,
  }));
  return { experienceId, points };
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
  { params: { regionId }, query: q }: {
    params: z.output<typeof regionIdParamSchema>;
    query: z.output<typeof regionGroundsQuerySchema>;
  },
): Promise<RegionGroundsResponse> {
  // The schema refused a box it could not read, so this one parses.
  const box = parseBbox(q.bbox);
  if (!box) throw badRequest('bbox must be four numbers: west,south,east,north');
  return {
    shapesByExperience: await groundShapesInView({
      regionId, includeChildren: q.includeChildren !== 'false', box, zoom: q.zoom,
    }),
  };
}
