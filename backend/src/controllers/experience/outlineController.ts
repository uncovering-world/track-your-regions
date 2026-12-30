/**
 * A curator's word on a place's outline (#2471, ADR-0354): Al-Hirah showed the
 * outline of a site 10 km off. The outline is taken off, replaced by an
 * OpenStreetMap object's or a Commons map file's, or handed back to the
 * sources. POST /api/experiences/:id/outline/preview, PUT and DELETE
 * /api/experiences/:id/outline.
 *
 * The object is read by the server each time, for the preview and again for
 * the save (`readNamedOutline`), before any lock is taken: no geometry comes
 * from the client, and no row is held while a service answers. The scope is
 * asked before the read, so nobody else has our server ask a service.
 *
 * A place in no kind of its own answers under its whole, as its coordinate
 * does (`correctionScope`): its scope and its history.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { OutlineAnswered, OutlinePreview } from '../../api/responses/outlineCorrection.js';
import { claimedSql } from '../../db/claims.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { lockPlaces, type LockedExperience } from '../../db/experienceWriter.js';
import { inTransaction, pool } from '../../db/index.js';
import { followTheirRecords } from '../../db/partFieldsWriter.js';
import { standingMergeOntoSql } from '../../db/placeWholes.js';
import { hasPinSql, shownByPartsSql } from '../../db/readerPredicates.js';
import { handOutlineBack, nameOutline, removeOutline } from '../../db/recordGeometryWriter.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import { readNamedOutline, type NamedOutline } from '../../services/outlines/readOutline.js';
import type { idParamSchema } from '../../types/index.js';
import type { outlineBodySchema, outlinePreviewBodySchema } from '../../types/outlineSchemas.js';
import { correctionScope } from './placeCorrectionController.js';

const RELOAD = 'Reload the card to see where it stands.';
const BY_PARTS = 'This place is shown by its parts, and each part has an outline of its own. Correct it on the part.';

interface OnAPlace { params: z.output<typeof idParamSchema>; caller: Express.User }

/** What the place holds before the word, and after it. */
interface Standing {
  name: string;
  merged: boolean;
  by_parts: boolean;
  has_pin: boolean;
  has_parts: boolean;
  drawn: boolean;
  claimed: boolean;
  /** What the outline it shows was read from. */
  objects: string[] | null;
}

async function standingOf(client: Pick<PoolClient, 'query'>, placeId: number): Promise<Standing | undefined> {
  return (await client.query<Standing>(
    `SELECT e.name, e.merged_into_id IS NOT NULL AS merged, ${shownByPartsSql('e')} AS by_parts, ${hasPinSql('e')} AS has_pin,
            EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id = e.id) AS has_parts,
            e.boundary_view_id IS NOT NULL AS drawn, ${claimedSql('e', 'boundary')} AS claimed,
            (SELECT g.object_refs FROM record_geometries g WHERE g.id = e.boundary_view_id) AS objects
       FROM experiences e WHERE e.id = $1`,
    [placeId],
  )).rows[0];
}

/**
 * The outline an object draws, beside the place, and nothing kept.
 * POST /api/experiences/:id/outline/preview
 */
export async function previewOutline(
  { params: { id }, body, caller }: OnAPlace & { body: z.output<typeof outlinePreviewBodySchema> },
): Promise<OutlinePreview> {
  await correctionScope(id, {}, caller);
  if ((await standingOf(pool, id))?.by_parts) throw createError(BY_PARTS, 409);
  const outline = await readNamedOutline(body.object);
  const { rows: [seen] } = await pool.query<{
    area_km2: number; distance_km: number | null; lon: number | null; lat: number | null; geometry: OutlinePreview['geometry'];
  }>(
    `SELECT ST_Area(o.geom::geography) / 1e6 AS area_km2, ST_Distance(o.geom::geography, at.point::geography) / 1000 AS distance_km,
            ST_X(at.point) AS lon, ST_Y(at.point) AS lat,
            -- As the card's own read cuts it: past 5,000 vertices, by about 20 m.
            ST_AsGeoJSON(CASE WHEN ST_NPoints(o.geom) > 5000 THEN ST_Multi(ST_SimplifyPreserveTopology(o.geom, 0.0002))
                              ELSE o.geom END, 6)::json AS geometry
       FROM experiences e
      -- Its coordinate; for an area that stands on its outline, the point it is tested by, which is its records' or,
      -- where that outline carries its name or a curator named it, one on the outline (place_reference_point()).
      CROSS JOIN LATERAL (SELECT COALESCE(e.location, place_reference_point(e.id, e.claimed_location), e.pin) AS point) at
      CROSS JOIN (SELECT $2::geometry AS geom) o
      WHERE e.id = $1`,
    [id, outline.geom],
  );
  if (!seen) throw notFound('Experience not found');
  return {
    origin: outline.origin, object: outline.ref, name: outline.name, licence: outline.licence,
    areaKm2: seen.area_km2, distanceKm: seen.distance_km,
    pin: seen.lon === null || seen.lat === null ? null : [seen.lon, seen.lat], geometry: seen.geometry,
  };
}

/** One word, as it is written and logged. */
interface Word {
  action: 'outline_replaced' | 'outline_removed' | 'outline_handed_back';
  /** Why the word cannot be said of the place as it stands, or null. */
  barred: (before: Standing) => string | null;
  write: (client: PoolClient, lock: LockedExperience) => Promise<void>;
  /** What the history says of it beside the place and the objects it had. */
  details: Record<string, unknown>;
}

/** Write the word under the place's lock, and log it, one transaction. */
async function say(word: Word, { params: { id }, caller }: OnAPlace): Promise<OutlineAnswered> {
  const { answeringId, logRegionId } = await correctionScope(id, {}, caller);
  return inTransaction(async (client) => {
    const locks = await lockPlaces(client, [answeringId, id]);
    const lock = locks?.get(id)?.lock;
    const before = await standingOf(client, id);
    if (!lock || !before) throw notFound('Experience not found');
    if (before.merged) throw createError(`This place has been merged into another. ${RELOAD}`, 409);
    if (before.by_parts && word.action === 'outline_replaced') throw createError(BY_PARTS, 409);
    const barred = word.barred(before);
    if (barred !== null) throw createError(barred, 409);
    await word.write(client, lock);
    // A part in no kind stands where its line does, or on its outline: without one it goes back to the line.
    await followTheirRecords(client, lock, null);
    const after = (await standingOf(client, id))!;
    await refuseWhatItLeaves(client, id, before, after);
    await logCurationAct(client, {
      experienceId: answeringId, curatorId: caller.id, action: word.action, regionId: logRegionId,
      details: {
        placeId: id, ...(answeringId === id ? {} : { placeName: before.name }), ...word.details,
        ...(before.objects ? { was: before.objects } : {}), ...(after.objects ? { shows: after.objects } : {}),
      },
    });
    return { placeId: id, drawn: after.drawn };
  });
}

/** What a word may not leave behind: a place on no map, or one shown by its parts that another place was merged into (ADR-0203). */
async function refuseWhatItLeaves(client: PoolClient, id: number, before: Standing, after: Standing): Promise<void> {
  // With nothing left to stand at it would be shown by its parts, of which it has none (`unlocated_shape()`).
  if (!after.has_pin && !after.has_parts) {
    throw createError('This outline is all that puts the place on the map. Set its coordinates first, then remove the outline.', 409);
  }
  if (!after.by_parts || before.by_parts) return;
  const { rows: [{ merged_onto }] } = await client.query<{ merged_onto: boolean }>(`SELECT ${standingMergeOntoSql('$1')} AS merged_onto`, [id]);
  if (merged_onto) {
    throw createError('Without this outline the place would be shown only by its parts, and another place is merged into it.', 409);
  }
}

function replaceBy(outline: NamedOutline, curatorId: number): Word {
  return {
    action: 'outline_replaced',
    barred: () => null,
    write: (client, lock) => nameOutline(client, lock, outline, curatorId),
    details: { object: outline.ref, name: outline.name, ...(outline.licence ? { licence: outline.licence } : {}) },
  };
}

const REMOVE: Word = {
  action: 'outline_removed',
  barred: before => (before.drawn ? null : `This place shows no outline. ${RELOAD}`),
  write: removeOutline,
  details: {},
};

const HAND_BACK: Word = {
  action: 'outline_handed_back',
  barred: before => (before.claimed ? null : `The outline is already the sources' own. ${RELOAD}`),
  write: handOutlineBack,
  details: {},
};

/**
 * Replace the outline by a named object's, or remove it.
 * PUT /api/experiences/:id/outline
 */
export async function correctOutline(
  { body: { object }, ...on }: OnAPlace & { body: z.output<typeof outlineBodySchema> },
): Promise<OutlineAnswered> {
  if (object === null) return say(REMOVE, on);
  await correctionScope(on.params.id, {}, on.caller);
  return say(replaceBy(await readNamedOutline(object), on.caller.id), on);
}

/** DELETE /api/experiences/:id/outline */
export function handBackOutline(on: OnAPlace): Promise<OutlineAnswered> {
  return say(HAND_BACK, on);
}
