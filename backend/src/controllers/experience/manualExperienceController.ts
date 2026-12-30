/**
 * A place a curator creates by hand, at its coordinate, with its membership
 * and its first region, in one transaction.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ManualExperienceCreated } from '../../api/responses/curation.js';
import { pool } from '../../db/index.js';
import { badRequest, createError, failure } from '../../middleware/errorHandler.js';
import type { createManualExperienceBodySchema } from '../../types/index.js';
import { checkCuratorScope } from '../../middleware/auth.js';
import { creditOfChosen } from '../../services/sync/commonsCredits.js';
import type { ImageCredit } from '../../services/sync/imageCredit.js';
import {
  isStorableHttpUrl, isDisplayablePictureUrl, STORABLE_HTTP_URL_MESSAGE, DISPLAYABLE_PICTURE_URL_MESSAGE,
} from '../../types/urlSafety.js';
import { insertCuratedExperience } from '../../db/experienceWriter.js';
import { insertManualMembership } from './membershipWriter.js';
import { closedRegion, unplaceableRegion } from './curationRegionController.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import type { CurationReasonCode } from '@tyr/shared/curationLog';
import { refusalFor } from './curatedUrlRefusal.js';
import { shareViewTrees } from '../../db/regionWriter.js';
import { moveCastVisits } from '../../db/visitWriter.js';
import { hangCast, lockCastsWorks, museumHeld, readCastToHang, type CastToHang } from './castMuseum.js';

interface CreateManualBody {
  name?: unknown;
  description?: unknown;
  type?: unknown;
  longitude?: unknown;
  latitude?: unknown;
  imageUrl?: unknown;
  tags?: unknown;
  regionId?: unknown;
  kindId?: unknown;
  websiteUrl?: unknown;
  wikipediaUrl?: unknown;
  address?: string;
  museumOfCast?: { castId: number; item: string };
  reasonCode?: CurationReasonCode;
  note?: string;
}

function validateCreateManualInput(body: CreateManualBody): string | null {
  if (!body.name || body.longitude == null || body.latitude == null) {
    return 'name, longitude, and latitude are required';
  }
  const refusal = refusalFor(body.websiteUrl, isStorableHttpUrl, STORABLE_HTTP_URL_MESSAGE)
    ?? refusalFor(body.wikipediaUrl, isStorableHttpUrl, STORABLE_HTTP_URL_MESSAGE)
    ?? refusalFor(body.imageUrl, isDisplayablePictureUrl, DISPLAYABLE_PICTURE_URL_MESSAGE);
  if (refusal) return refusal;
  if (!body.regionId) {
    return 'regionId is required for initial region assignment';
  }
  if (!body.kindId) {
    return 'kindId is required';
  }
  return null;
}

/** The fields of the place a curator wrote, by the words its claims name them with. */
function writtenFields(body: CreateManualBody): string[] {
  return [
    'name', 'location',
    ...(body.description ? ['description'] : []),
    ...(body.imageUrl ? ['image_url'] : []),
    ...(body.wikipediaUrl ? ['metadata.wikipediaUrl'] : []),
    ...(body.websiteUrl ? ['metadata.website'] : []),
    ...(body.address ? ['address'] : []),
  ];
}

/** The works a cast's museum took, with the cast's keys in each. */
type HungCasts = Awaited<ReturnType<typeof hangCast>>;

/** What a failed save of a cast's museum is to its curator: a museum added meanwhile, or a writer it met halfway (`db/locks.ts`). */
function castMuseumRefusal(error: unknown): unknown {
  const { code } = error as { code?: string };
  if (code === '23505') return museumHeld();
  return code === '40P01' ? failure('Another change of these places got in the way. Try again.', 409) : error;
}

/**
 * Insert the rows a hand-made experience needs: the experience itself, its
 * membership, its one location, its region link (a curator's manual row, which
 * placement leaves), and the audit entry.
 *
 * The experience is stamped `verified` rather than taking the column's `auto`
 * default. `auto` means "published unread" (ADR-0025); a curator who typed
 * this in and placed it on the map already read it — they wrote it. There is
 * no source here to gate, so the stamp is the literal rather than a `CASE`
 * reading `experience_sources.requires_curation` the way the sync writers
 * do — which is also why it is not the state a sync write would
 * have produced: that one depends on the source's setting, and this one cannot.
 */
async function insertManualExperience(
  client: PoolClient,
  body: CreateManualBody,
  userId: number,
  sourceId: number,
  imageCredit: ImageCredit | null,
  cast: CastToHang | null,
): Promise<{ experienceId: number; externalId: string; casts: HungCasts }> {
  // The museum of a cast is filed under its item, by which a run knows it for the cast's holder (ADR-0355).
  const externalId = body.museumOfCast?.item ?? `curator-${userId}-${Date.now()}`;
  // Before the first row: the order the run takes them in (`db/locks.ts`).
  const castsWorks = cast && await lockCastsWorks(client, cast);

  const metadataObj: Record<string, unknown> = {};
  if (body.websiteUrl) metadataObj.website = body.websiteUrl as string;
  if (body.wikipediaUrl) metadataObj.wikipediaUrl = body.wikipediaUrl as string;
  // A picture a person chose is a picture somebody took. The row is `verified`
  // and published the moment it is written, so it is on a reader's screen before
  // any run could come back and name the photographer — and no run ever would:
  // this row belongs to no source, so no collector reads it. Resolved by the
  // caller before the transaction opens (see `createManualExperience`), because
  // this is a request to somebody else's server and a lock held across one is
  // held for as long as they feel like taking.
  if (imageCredit) metadataObj.imageCredit = imageCredit;
  const metadata = Object.keys(metadataObj).length > 0 ? JSON.stringify(metadataObj) : null;

  const created = await insertCuratedExperience(client, {
    name: body.name,
    description: body.description || null,
    longitude: body.longitude,
    latitude: body.latitude,
    imageUrl: body.imageUrl || null,
    tags: body.tags ? JSON.stringify(body.tags) : null,
    metadata,
    address: body.address || null,
    createdBy: userId,
    claims: writtenFields(body),
  });
  const experienceId = created.id;

  // The place's membership in the kind the curator chose, brought by that
  // kind's own source (ADR-0045 decision 4, #822; #819). Verified from the
  // moment it is created, and visible
  // from the moment it exists: see the function comment above. A person's
  // judgement does not depend on the source's gate, so nothing here reads it.
  const membership = await insertManualMembership(
    client, created, sourceId, externalId, typeof body.type === 'string' && body.type !== '' ? body.type : null);

  await client.query(`
    INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by)
    VALUES ($1, $2, 'manual', $3)
  `, [experienceId, body.regionId, userId]);

  // The kind the place was created in is its membership's, which the writer names.
  await logCurationAct(client, {
    experienceId, curatorId: userId, action: 'created', regionId: body.regionId as number,
    membership, reasonCode: body.reasonCode,
    details: { name: body.name, type: body.type, sourceId, ...(body.note ? { note: body.note } : {}) },
  });

  const casts = cast && castsWorks
    ? await hangCast(client, cast, castsWorks, { lock: created, membership, sourceId }, userId) : [];
  return { experienceId, externalId, casts };
}

/**
 * Create a new manual experience
 * POST /api/experiences
 * Body: { name, description?, type?, longitude, latitude, imageUrl?, tags?, regionId, kindId, websiteUrl?, wikipediaUrl?, address?, museumOfCast? }
 */
export async function createManualExperience(
  { body, caller }: { body: z.output<typeof createManualExperienceBodySchema>; caller: Express.User },
): Promise<ManualExperienceCreated> {
  const userId = caller.id;
  const userRole = caller.role;

  const validationError = validateCreateManualInput(body);
  if (validationError) {
    throw badRequest(validationError);
  }

  const hasScope = await checkCuratorScope(userId, userRole, body.regionId as number);
  if (!hasScope) {
    throw createError('You do not have curator permissions for this region', 403);
  }
  // A place is put by hand only in a region that holds ground (ADR-0219 decision 7).
  const region = await pool.query<{ name: string; placeable: boolean; ended: boolean }>(
    'SELECT name, region_placeable(id) AS placeable, ended FROM regions WHERE id = $1', [body.regionId],
  );
  if (region.rows.length === 0) throw badRequest('Invalid regionId');
  if (region.rows[0].ended) throw createError(closedRegion(region.rows[0].name), 409);
  if (!region.rows[0].placeable) throw createError(unplaceableRegion(region.rows[0].name), 409);

  // A curator picks the kind; the membership is filed under that kind's own
  // source — the one that fills it, first by display order — because a
  // membership names the source that brought it and a person's addition has no
  // run of its own (#819). The regional tier of ADR-0048 is where a
  // curator's list becomes a source in its own right.
  const sourceResult = await pool.query(
    `SELECT s.id FROM experience_sources s
      WHERE s.kind_id = $1 ORDER BY s.display_priority, s.id LIMIT 1`,
    [body.kindId],
  );
  if (sourceResult.rows.length === 0) {
    throw badRequest('Invalid kindId');
  }
  const sourceId = sourceResult.rows[0].id as number;

  // Before the transaction opens, for the reason the edit path gives: this is a
  // request to somebody else's server, and a lock held across one is held for as
  // long as they feel like taking. Answers null for anything that is not a
  // Commons file or does not come back inside five seconds — a save must not
  // fail, or wait, because a metadata endpoint is slow.
  const imageCredit = await creditOfChosen(body.imageUrl as string | undefined);

  const cast = body.museumOfCast ? await readCastToHang(body.museumOfCast, body.kindId, caller) : null;

  // Pin all five inserts (experience, location, region link, location-region
  // link, curation log) to a single client so they form a real transaction.
  const client = await pool.connect();
  let created: { experienceId: number; externalId: string; casts: HungCasts };
  try {
    await client.query('BEGIN');
    // Every view's tree before the new place's key and its hand placement (db/locks.ts, #2833).
    await shareViewTrees(client);
    created = await insertManualExperience(client, body, userId, sourceId, imageCredit, cast);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw cast ? castMuseumRefusal(error) : error;
  } finally {
    client.release();
  }
  // A traveller who ticked the cast at its pin has seen the museum's work, now that the pin is gone.
  // The museum stands whatever this answers, and the next run moves what is left.
  for (const { workItem, keys } of created.casts) {
    await moveCastVisits(workItem, keys, created.experienceId)
      .catch((error: unknown) => console.error('Cast museum error: visits not moved', error));
  }
  // After the transaction rather than inside it: a body that fails its schema is
  // `respond()`'s named 500 about a write that has committed, not a ROLLBACK
  // issued after the COMMIT with nothing left to undo. The route's
  // `createManualExperienceBodySchema` has already required the name to be a
  // string.
  return {
    id: created.experienceId, name: body.name as string, externalId: created.externalId,
  };
}
