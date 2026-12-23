/**
 * A curator's correction of what the List says of a World Heritage Site, from
 * the place's card (#2648): the criteria and the inscribed area. The stays on
 * the List of World Heritage in Danger are a dated fact of the kind
 * (`dangerStays.ts`, ADR-0302).
 *
 * UNESCO's dataset is the run's source, and it is wrong in places a curator
 * can check against the List's own page: it leaves criterion (vi) out of every
 * record (Seville reads (i)(ii)(iii) where the List gives (i)(ii)(iii)(vi)),
 * and it gives the Struve Geodetic Arc an area of 0. A correction is written
 * through `db/heritageWriter.ts` under the place's lock, and every fact it
 * changes is claimed on the World Heritage membership (`curated_fields`,
 * `heritage.criteria`, `heritage.area`), the way any curated field is claimed:
 * a later run leaves it as it stands and, where it reads otherwise, asks on
 * the review page (`services/sync/heritageWrites.ts`), where *Use UNESCO's*
 * hands it back (`acceptSourceController.ts`).
 */

import type { z } from 'zod/v4';
import type { PoolClient } from 'pg';
import { HERITAGE_FIELDS, criteriaSet } from '@tyr/shared/heritage';
import type { HeritageCorrected, HeritageRecord, PlaceHeritage } from '../../api/responses/heritageCorrection.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { heritageOf, writeInscription } from '../../db/heritageWriter.js';
import { heritageFactsSql, UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { HeritageCorrectionBody } from '../../types/heritageCorrectionSchema.js';
import type { idParamSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { setRecordClaims } from './membershipWriter.js';

/** The facts a curator may have claimed, the stays by their own act; the listing is answered on the former card. */
const CLAIMABLE = [HERITAGE_FIELDS.criteria, HERITAGE_FIELDS.area, HERITAGE_FIELDS.danger] as const;
type Corrected = HeritageCorrected['corrected'][number];

/** The place's World Heritage record, as the card shows it, read on the caller's connection. */
async function heritageRecordOf(db: Pick<PoolClient, 'query'>, experienceId: number): Promise<{ heritage: HeritageRecord; kindId: number } | null> {
  const result = await db.query<HeritageRecord & { kind_id: number }>(
    `SELECT m.id AS membership_id, m.kind_id, ${heritageFactsSql('m')} AS facts,
            COALESCE((SELECT array_agg(c.claim) FROM unnest(m.curated_fields) c(claim)
                       WHERE c.claim = ANY($3::text[])), '{}') AS claimed
       FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.experience_id = $1 AND m.source_id = $2 AND k.list_kept_outside
      ORDER BY m.id LIMIT 1`,
    [experienceId, UNESCO_SOURCE_ID, CLAIMABLE],
  );
  const row = result.rows[0];
  return row ? { heritage: { membership_id: row.membership_id, facts: row.facts, claimed: row.claimed }, kindId: row.kind_id } : null;
}

/** Refuses a caller whose scope does not reach the place's World Heritage record. */
async function requireScope(caller: Express.User, experienceId: number): Promise<number | null> {
  const exists = await pool.query('SELECT 1 FROM experiences WHERE id = $1', [experienceId]);
  if (exists.rows.length === 0) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, UNESCO_SOURCE_ID);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  return logRegionId;
}

/**
 * What the List says of a place, for the curator's card.
 * GET /api/experiences/:id/heritage
 */
export async function getPlaceHeritage(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceHeritage> {
  await requireScope(caller, experienceId);
  return { heritage: (await heritageRecordOf(pool, experienceId))?.heritage ?? null };
}

/** An area as the inscription stores it, to the four places its column holds. */
const storedArea = (hectares: number): number => Math.round(hectares * 10_000) / 10_000;

/** What the correction changes of what the record holds, each field with its old and new value. */
function changesOf(
  stored: Awaited<ReturnType<typeof heritageOf>>, body: HeritageCorrectionBody,
): { criteria?: ReturnType<typeof criteriaSet>; areaHa?: number; logged: Partial<Record<Corrected, { old: unknown; new: unknown }>> } {
  const logged: Partial<Record<Corrected, { old: unknown; new: unknown }>> = {};
  const out: ReturnType<typeof changesOf> = { logged };
  const before = stored.inscription ?? { criteria: null, areaHa: null };
  const criteria = body.criteria ? criteriaSet(body.criteria) : undefined;
  if (criteria !== undefined && JSON.stringify(criteria) !== JSON.stringify(before.criteria)) {
    out.criteria = criteria;
    logged[HERITAGE_FIELDS.criteria] = { old: before.criteria, new: criteria };
  }
  if (body.areaHa !== undefined) {
    const area = storedArea(body.areaHa);
    if (area <= 0) throw new Refusal(400, { error: 'An area is more than 0 hectares' });
    if (area !== before.areaHa) {
      out.areaHa = area;
      logged[HERITAGE_FIELDS.area] = { old: before.areaHa, new: area };
    }
  }
  return out;
}

/**
 * Correct a World Heritage Site's criteria or area, and claim each fact the
 * correction changed.
 * PUT /api/experiences/:id/heritage
 */
export async function correctPlaceHeritage(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: HeritageCorrectionBody; caller: Express.User;
  },
): Promise<HeritageCorrected> {
  // The open region names the act only where the place lies in it and the caller's scope covers it.
  const regionId = await loggedRegion(caller, experienceId, body.regionId, await requireScope(caller, experienceId));
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    const record = locked && await heritageRecordOf(client, experienceId);
    if (!locked || !record) throw notFound('This place is not held as a World Heritage Site');
    const recordId = record.heritage.membership_id;
    const stored = await heritageOf(client, recordId);
    const changes = changesOf(stored, body);
    const corrected = Object.keys(changes.logged) as Corrected[];
    if (corrected.length === 0) throw new Refusal(409, { error: 'These are the facts the site holds already. Nothing was changed.' });

    await setRecordClaims(client, locked.lock, recordId, corrected, 'add');
    const before = stored.inscription ?? { criteria: null, areaHa: null };
    await writeInscription(client, locked.lock, recordId, {
      criteria: changes.criteria !== undefined ? changes.criteria : before.criteria,
      areaHa: changes.areaHa ?? before.areaHa,
    });
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, action: 'edited', regionId,
      membership: { id: recordId, kindId: record.kindId }, reasonCode: body.reasonCode,
      details: { ...changes.logged, ...(body.note ? { note: body.note } : {}) },
    });
    const after = await heritageRecordOf(client, experienceId);
    await client.query('COMMIT');
    return { heritage: after!.heritage, corrected };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
