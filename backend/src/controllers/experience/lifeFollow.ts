/**
 * The name and the type of a famous person's place after a write of whose life
 * it was part of (ADR-0281 decision 4): a curator who corrects *lived* to *died*
 * at Giacomo Leopardi's in Naples renames the place in the same transaction.
 * Neither is claimed, since the run makes the same of the same list, and the
 * name is the marker's accepted one at once (ADR-0287). Both are answered for
 * the act's history entry. A name a curator holds stays
 * (`madeOf`), one sent in the same edit included: the caller writes it first.
 * A type written by hand gives way to the acts, and a claim on it is let go. A
 * place nobody is named at keeps both as they are.
 */

import type { PoolClient } from 'pg';
import { LIFE_MARKERS_SOURCE_ID } from '@tyr/shared/commemorates';
import { acceptMadeName } from '../../db/acceptedReadings.js';
import { claimedSql } from '../../db/claims.js';
import { updateExperienceColumns, type LockedExperience } from '../../db/experienceWriter.js';
import { heldLifePlace, madeOf } from '../../services/sync/lifeMarkers/lifePlace.js';
import { setTypeOnSourceMembership } from './membershipWriter.js';

/** What followed, as the history writes a field: empty where the place is no marker's or nothing moved. */
export type FollowedLives = Partial<Record<'name' | 'type', { old: string | null; new: string | null }>>;

export async function followLives(client: PoolClient, lock: LockedExperience, written: boolean): Promise<FollowedLives> {
  if (!written) return {};
  const held = await heldLifePlace(client, { placeId: lock.id });
  const lives = held?.lives?.subjects ?? [];
  const made = madeOf(held, lives);
  if (!held || !made || lives.length === 0) return {};
  const followed: FollowedLives = {};
  if (made.name !== held.name) {
    await updateExperienceColumns(client, lock, [
      'name = $2::text',
      `name_local = CASE WHEN ${claimedSql('experiences', 'name_local')} THEN name_local
                         ELSE COALESCE(name_local, '{}'::jsonb) || jsonb_build_object('en', $2::text) END`,
    ], [made.name]);
    await acceptMadeName(client, lock, LIFE_MARKERS_SOURCE_ID, made.name);
    followed.name = { old: held.name, new: made.name };
  }
  await setTypeOnSourceMembership(client, lock, LIFE_MARKERS_SOURCE_ID, made.type, 'release');
  if (made.type !== held.type) followed.type = { old: held.type, new: made.type };
  return followed;
}
