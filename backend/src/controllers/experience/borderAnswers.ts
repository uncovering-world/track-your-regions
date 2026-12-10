/**
 * A curator's answer to a border place's countries (#2135, ADR-0251 decision
 * 6), from its review card, and its take-back from the history.
 *
 * POST /api/experiences/:id/border-countries            { countryIds, regionIds?, reasonCode, note? }
 * POST /api/experiences/:id/border-countries/take-back  { answerLogId }
 *
 * The answer states the countries the place is in, among those its card
 * offered (`place_country_choices()`), and for a country with several leaves
 * within 25 km of its pin the one it stands in: Tel Dan, Israel, in HaZafon.
 * It is written as the curator's claims (`db/curatorClaimWriter.ts`), closes
 * the question, and placement reads it ahead of the sources: the pin's leaf
 * stays only where its country is chosen, and each other country chosen gives
 * the leaf chosen, else its nearest. The take-back withdraws the claims, and
 * the next placement asks again. Both under the place's lock, with the scope
 * the place's regions give (`resolveExperienceScope(…, 'place')`).
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { BorderCountriesAnswered, BorderCountriesTakenBack } from '../../api/responses/borderQuestion.js';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { stateCountries, withdrawCountries } from '../../db/curatorClaimWriter.js';
import { shareViewTrees } from '../../db/regionWriter.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import { closePlaceCountryAsks } from '../../services/sync/borderQuestions.js';
import type { idParamSchema } from '../../types/index.js';
import type { borderCountriesBodySchema, borderCountriesTakeBackBodySchema } from '../../types/countrySchemas.js';
import { resolveExperienceScope } from './experienceScope.js';
import { placementReport } from './placementReport.js';
import { placeAfterRelease } from './publishContents.js';

type Answer = z.output<typeof borderCountriesBodySchema>;

/** One country the card offered and a leaf it would stand in. */
interface Choice {
  country_id: number;
  region_id: number;
  pinned: boolean;
}

const ANSWERED = 'This question was answered already, or the place moved since. Reload to see where it stands.';

/** The caller's scope reaches the place by its regions, and the region its history records; refused otherwise. */
async function scopeOf(caller: Express.User, placeId: number): Promise<number | null> {
  const exists = await pool.query('SELECT 1 FROM experiences WHERE id = $1', [placeId]);
  if (exists.rowCount === 0) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, placeId, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this place', 403);
  return logRegionId;
}

/** The place locked, after every view's tree and the leaves named, the order a region edit takes them in (#2833). */
async function lockPlace(client: PoolClient, placeId: number, regionIds: readonly number[]): Promise<LockedExperience> {
  await shareViewTrees(client);
  await client.query('SELECT id FROM regions WHERE id = ANY($1::int[]) ORDER BY id FOR KEY SHARE', [regionIds]);
  const locked = await lockExperience<{ merged_into_id: number | null }>(client, placeId, 'merged_into_id');
  if (!locked) throw notFound('Experience not found');
  if (locked.row.merged_into_id !== null) {
    throw createError('This place was merged into another. Reload to see the place it was merged into.', 409);
  }
  return locked.lock;
}

/**
 * The leaves chosen, held to what the card offered: each a leaf of a country
 * chosen whose pin is not in it, one per country. Answers the refusal, or null.
 */
function refusalOf(answer: Answer, choices: readonly Choice[]): string | null {
  const offered = new Set(choices.map(c => c.country_id));
  if (answer.countryIds.some(id => !offered.has(id))) {
    return 'A country chosen is not one this place was asked about. Reload to see the countries offered.';
  }
  const countries = (answer.regionIds ?? []).map(id => choices.find(c => c.region_id === id && !c.pinned)?.country_id);
  if (countries.some(country => country === undefined || !answer.countryIds.includes(country))) {
    return 'A region chosen is not one of a chosen country\'s regions near its pin. Choose another.';
  }
  if (new Set(countries).size < countries.length) return 'Choose one region for each country.';
  return null;
}

/**
 * A curator's answer to the country question of a place.
 * POST /api/experiences/:id/border-countries
 */
export async function answerBorderCountries(
  { params: { id: placeId }, body, caller }: { params: z.output<typeof idParamSchema>; body: Answer; caller: Express.User },
): Promise<BorderCountriesAnswered> {
  const logRegionId = await scopeOf(caller, placeId);
  const regionIds = body.regionIds ?? [];
  await inTransaction(async (client) => {
    const place = await lockPlace(client, placeId, regionIds);
    const choices = await client.query<Choice>(
      `SELECT x.country_id, x.region_id, x.pinned
         FROM (SELECT q.world_view_id FROM placement_asks q
                WHERE q.experience_id = $1 AND q.ask = 'country' ORDER BY q.world_view_id LIMIT 1 FOR UPDATE) q
        CROSS JOIN LATERAL place_country_choices($1, q.world_view_id) x`,
      [placeId],
    );
    if (choices.rowCount === 0) throw createError(ANSWERED, 409);
    const refusal = refusalOf(body, choices.rows);
    if (refusal) throw createError(refusal, 400);
    const act = await logCurationAct(client, {
      experienceId: placeId, curatorId: caller.id, action: 'countries_answered', regionId: logRegionId,
      reasonCode: body.reasonCode, details: { ...await namesOf(client, body.countryIds, regionIds), note: body.note ?? null },
    });
    await stateCountries(client, place, {
      countryIds: body.countryIds, regionIds, reasonCode: body.reasonCode, curatorId: caller.id, curationLogId: act.id,
    });
    await closePlaceCountryAsks(client, place);
  });
  const placed = placementReport(await placeAfterRelease(placeId, 'A curator stated the countries experience %d is in'));
  return { experienceId: placeId, countryIds: body.countryIds, regionIds, ...placed };
}

/** The countries and leaves by name, as the history prints them. */
async function namesOf(
  client: PoolClient, countryIds: readonly number[], regionIds: readonly number[],
): Promise<{ countries: string[]; regions: string[] }> {
  const named = await client.query<{ countries: string[]; regions: string[] }>(
    `SELECT ARRAY(SELECT c.name FROM unnest($1::smallint[]) WITH ORDINALITY AS u(id, n) JOIN countries c ON c.id = u.id ORDER BY u.n) AS countries,
            ARRAY(SELECT r.name FROM unnest($2::int[]) WITH ORDINALITY AS u(id, n) JOIN regions r ON r.id = u.id ORDER BY u.n) AS regions`,
    [countryIds, regionIds],
  );
  return named.rows[0];
}

/**
 * Take back a curator's countries: placement reads the sources again, and asks again.
 * POST /api/experiences/:id/border-countries/take-back
 */
export async function takeBackBorderCountries(
  { params: { id: placeId }, body: { answerLogId }, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof borderCountriesTakeBackBodySchema>; caller: Express.User;
  },
): Promise<BorderCountriesTakenBack> {
  const logRegionId = await scopeOf(caller, placeId);
  await inTransaction(async (client) => {
    const place = await lockPlace(client, placeId, []);
    // The history row the take-back was offered on is the act that wrote the claims standing.
    const held = await client.query<{ countries: string[] }>(
      `SELECT ARRAY(SELECT n.name FROM curator_claims k JOIN countries n ON n.id = k.value_country_id
                     WHERE k.experience_id = $1 AND k.field = 'country' ORDER BY n.name) AS countries
        WHERE EXISTS (SELECT 1 FROM curator_claims c WHERE c.experience_id = $1 AND c.curation_log_id = $2)`,
      [placeId, answerLogId],
    );
    if (held.rowCount === 0) {
      throw createError('This answer was taken back or changed since. Reload the history to see where it stands.', 409);
    }
    await withdrawCountries(client, place);
    await logCurationAct(client, {
      experienceId: placeId, curatorId: caller.id, action: 'countries_taken_back', regionId: logRegionId,
      details: { countries: held.rows[0].countries },
    });
  });
  const placed = placementReport(await placeAfterRelease(placeId, 'A curator took back the countries experience %d is in'));
  return { experienceId: placeId, ...placed };
}
