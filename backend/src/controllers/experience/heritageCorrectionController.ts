/**
 * A curator's correction of what the List says of a World Heritage Site, from
 * the place's card (#2648): the criteria, the inscribed area and the stays on
 * the List of World Heritage in Danger.
 *
 * UNESCO's dataset is the run's source, and it is wrong in places a curator
 * can check against the List's own page: it leaves criterion (vi) out of every
 * record (Seville reads (i)(ii)(iii) where the List gives (i)(ii)(iii)(vi)),
 * it gives the Struve Geodetic Arc an area of 0, and it names only today's
 * stay on the Danger List, so Cologne Cathedral's 2004 to 2006 is missing. A
 * correction is written through `db/heritageWriter.ts` under the place's lock,
 * and every fact it changes is claimed on the World Heritage membership
 * (`curated_fields`, `heritage.criteria`, `heritage.area`, `heritage.danger`),
 * the way any curated field is claimed: a later run leaves it as it stands
 * and, where it reads otherwise, asks on the review page
 * (`services/sync/heritageWrites.ts`), where *Use UNESCO's* hands it back
 * (`acceptSourceController.ts`).
 *
 * A stay the curator leaves as it was keeps who stated it: UNESCO's open stay
 * stays UNESCO's, so a curator's added stay hides none of the run's. A stay the
 * curator adds or changes is theirs (Curators, with who decided it), which the
 * schema allows only beside the claim (`danger_periods_hold`).
 */

import type { z } from 'zod/v4';
import type { PoolClient } from 'pg';
import { HERITAGE_FIELDS, criteriaSet } from '@tyr/shared/heritage';
import type { HeritageCorrected, HeritageRecord, PlaceHeritage } from '../../api/responses/heritageCorrection.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { heritageOf, writeDangerStays, writeInscription, type HeritagePeriod, type StoredStay } from '../../db/heritageWriter.js';
import { heritageFactsSql, UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { CURATOR_SOURCE_ID, KINDS, MEMBERSHIPS } from '../../db/membership.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import { byStart, samePeriods } from '../../services/sync/heritageWrites.js';
import type { HeritageCorrectionBody } from '../../types/heritageCorrectionSchema.js';
import type { idParamSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { setRecordClaims } from './membershipWriter.js';

/** The facts a curator corrects; the listing is answered on the former card. */
const CORRECTED = [HERITAGE_FIELDS.criteria, HERITAGE_FIELDS.area, HERITAGE_FIELDS.danger] as const;
type Corrected = (typeof CORRECTED)[number];

/** The place's World Heritage record, as the card shows it, read on the caller's connection. */
async function heritageRecordOf(db: Pick<PoolClient, 'query'>, experienceId: number): Promise<{ heritage: HeritageRecord; kindId: number } | null> {
  const result = await db.query<HeritageRecord & { kind_id: number }>(
    `SELECT m.id AS membership_id, m.kind_id, ${heritageFactsSql('m')} AS facts,
            COALESCE((SELECT jsonb_agg(c.claim) FROM jsonb_array_elements_text(
                        CASE WHEN jsonb_typeof(m.curated_fields) = 'array' THEN m.curated_fields ELSE '[]'::jsonb END) c(claim)
                       WHERE c.claim = ANY($3::text[])), '[]'::jsonb) AS claimed
       FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.experience_id = $1 AND m.source_id = $2 AND k.list_kept_outside
      ORDER BY m.id LIMIT 1`,
    [experienceId, UNESCO_SOURCE_ID, CORRECTED],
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

const dateOf = (day: { year: number; month: number | null; day: number | null } | null): SourcedDate | null =>
  (day ? { year: day.year, month: day.month, day: day.day, span: null, circa: false, property: null, statement: null } : null);

/**
 * The stays as the curator sent them, in time order: one as a stored stay
 * states it is that stay, with who stated it; any other is the curator's.
 */
export function correctedStays(
  stored: readonly StoredStay[], sent: NonNullable<HeritageCorrectionBody['stays']>, curatorId: number,
): StoredStay[] {
  return sent.map((period): StoredStay => {
    const asked: HeritagePeriod = { from: dateOf(period.from), ended: period.ended, until: dateOf(period.until) };
    return stored.find((kept) => samePeriods([kept], [asked])) ?? { ...asked, sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId };
  }).sort(byStart);
}

/** An area as the inscription stores it, to the four places its column holds. */
const storedArea = (hectares: number): number => Math.round(hectares * 10_000) / 10_000;

/** What the correction changes of what the record holds, each field with its old and new value. */
function changesOf(
  stored: Awaited<ReturnType<typeof heritageOf>>, body: HeritageCorrectionBody, curatorId: number,
): { criteria?: ReturnType<typeof criteriaSet>; areaHa?: number; stays?: StoredStay[]; logged: Partial<Record<Corrected, { old: unknown; new: unknown }>> } {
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
  if (body.stays !== undefined) {
    const stays = correctedStays(stored.stays, body.stays, curatorId);
    if (!samePeriods(stored.stays, stays)) {
      out.stays = stays;
      const filed = (periods: readonly HeritagePeriod[]) => periods.map(({ from, ended, until }) => ({ from, ended, until }));
      logged[HERITAGE_FIELDS.danger] = { old: filed(stored.stays), new: filed(stays) };
    }
  }
  return out;
}

/** A refusal the schema's hold raises at the commit, in the curator's words; anything else is thrown on. */
function holdRefusal(error: unknown): Refusal | null {
  const code = (error as { code?: string }).code;
  if (code === '23P01') return new Refusal(409, { error: 'Two of the stays overlap. A site stands in one stay at a time.' });
  return null;
}

/**
 * Correct a World Heritage Site's criteria, area or Danger List stays, and
 * claim each fact the correction changed.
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
    const changes = changesOf(stored, body, caller.id);
    const corrected = Object.keys(changes.logged) as Corrected[];
    if (corrected.length === 0) throw new Refusal(409, { error: 'These are the facts the site holds already. Nothing was changed.' });

    await setRecordClaims(client, locked.lock, recordId, corrected, 'add');
    if (changes.criteria !== undefined || changes.areaHa !== undefined) {
      const before = stored.inscription ?? { criteria: null, areaHa: null };
      await writeInscription(client, locked.lock, recordId, {
        criteria: changes.criteria !== undefined ? changes.criteria : before.criteria,
        areaHa: changes.areaHa ?? before.areaHa,
      });
    }
    if (changes.stays) await writeDangerStays(client, locked.lock, recordId, changes.stays);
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
    throw holdRefusal(error) ?? error;
  } finally {
    client.release(unusable);
  }
}
