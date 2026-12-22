/**
 * The place's standing once Famous people's places offers it (ADR-0293
 * decision 8). The kind offers the spot where a life happened, so a building
 * pulled down does not end the place there. Its runs read no dates: Einstein's
 * house in Berlin is gone, and what its item says of that is for the kinds
 * that offer the building.
 *
 * A place another kind reads gone is therefore opened again when this kind
 * takes it in, and that kind keeps the end as its own list (`settleRoles`).
 * Every later run and answer of another kind keeps it so (`theSpotOf`,
 * `lifetimeWrites.ts`). What a curator decided of the place stays: no run
 * writes over a curator's *it no longer stands*, nor opens the place for a kind a
 * curator keeps it out of.
 */

import type { PoolClient } from 'pg';
import { latestDayOnEarth, PLACE_STOOD } from '@tyr/shared/lifetime';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { writePlacePeriods } from '../../db/placePeriodsWriter.js';
import { filedAs } from './gate.js';
import { placeStandingsOf, settleRoles, type LifetimeDecision, type PlaceStandings } from './lifetimeWrites.js';
import { decidedByCurator, offerTheSpot, sameList, theSpotOf } from './standingByRole.js';

/** What the kind's run writes of the place's standing: its list open again, or nothing. */
export function decideSpot(
  { stored, storedMembership, memberships }: Pick<PlaceStandings, 'stored' | 'storedMembership' | 'memberships'>,
): LifetimeDecision | undefined {
  // One an earlier run took off is on the list again now that this run reads it.
  if (memberships.some(({ kindId, refusedBy }) => kindId === FAMOUS_PEOPLES_PLACES_KIND_ID && refusedBy === 'curator')) return undefined;
  const held = stored[PLACE_STOOD];
  const own = { kindId: FAMOUS_PEOPLES_PLACES_KIND_ID, dated: false, held: storedMembership };
  if (!held || decidedByCurator(held) || !offerTheSpot([own], latestDayOnEarth(new Date()))) return undefined;
  const next = theSpotOf(held.periods);
  if (sameList(next, held.periods)) return undefined;
  return {
    write: { [PLACE_STOOD]: next }, asked: [],
    changes: [filedAs('written', { field: PLACE_STOOD, old: held.periods, new: next, significance: 'minor' })],
  };
}

/**
 * Open the place again where another kind's end holds it closed, under the
 * place's lock, its list still whose it was. Answers what was written, for the
 * caller's change set.
 */
export async function openTheSpot(client: PoolClient, lock: LockedExperience): Promise<LifetimeDecision | undefined> {
  const standings = await placeStandingsOf(client, lock.id, FAMOUS_PEOPLES_PLACES_KIND_ID);
  const decision = decideSpot(standings);
  const before = standings.stored[PLACE_STOOD];
  const after = decision?.write[PLACE_STOOD];
  if (!before || !after) return undefined;
  await writePlacePeriods(client, lock, PLACE_STOOD, after, before);
  await settleRoles(client, lock, { periods: before.periods, by: before }, { kindId: FAMOUS_PEOPLES_PLACES_KIND_ID, standing: undefined, by: before });
  return decision;
}
