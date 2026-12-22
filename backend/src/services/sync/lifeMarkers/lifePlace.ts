/**
 * The name and the type of a place in Famous people's places, made of whose
 * life it was part of and what they did there (ADR-0281, ADR-0289): "Elin
 * Pelin: lived, worked and died here", a residence. The run makes them for the marker it
 * writes, and a curator's correction of the acts makes them again at once
 * (`controllers/experience/lifeFollow.ts`), both by `madeOf`, so the run after
 * a correction finds nothing to change.
 *
 * A name a curator wrote is kept, and so is the name of a place a curator added
 * by hand or another kind holds too, which is the place's own (ADR-0281
 * decision 7), and with it go the local names. What is kept is what the run
 * proposes, so it asks a curator nothing about their own words. The type is no
 * curator's to hold apart from the acts: the reader's filters ask the acts
 * (`typesOfActs`), so another type stored beside them would be shown nowhere.
 */

import type { PoolClient } from 'pg';
import { lifePlaceName, LIFE_MARKERS_SOURCE_ID, SUBJECT_LINE_FIELDS, type CommemoratedSubject, type Commemorates } from '@tyr/shared/commemorates';
import { typesOfActs, type PlaceTypeOf } from '@tyr/shared/placeTypes';
import { claimedSql } from '../../../db/claims.js';
import { MEMBERSHIPS, membershipAdmittedSql, sourcePlacesSql } from '../../../db/membership.js';
import { placeSubjectLines } from '../../../db/subjectWriter.js';
import { withHeldFacts } from '../subjectWrites.js';

/** A place as Famous people's markers hold it: its names and type, whether the names stay, and its line of lives. */
export interface HeldLifePlace {
  name: string;
  nameLocal: Record<string, string> | null;
  type: string | null;
  keepsName: boolean;
  /** Whether the line of lives is a curator's, which a run does not write over. */
  livesClaimed: boolean;
  lives: Commemorates | null;
}

/** The place the source knows by `ref`, or the one with the id, where the source holds it. */
export async function heldLifePlace(query: Pick<PoolClient, 'query'>, by: { ref: string } | { placeId: number }): Promise<HeldLifePlace | null> {
  const { rows: [row] } = await query.query<{
    id: number; name: string; name_local: Record<string, string> | null; type: string | null; keeps_name: boolean; lives_claimed: boolean;
  }>(
    `SELECT e.id, e.name, e.name_local, m.type,
            ${claimedSql('e', 'name')} OR m.external_id LIKE 'curator-%'
              OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} other
                          WHERE other.experience_id = e.id AND other.kind_id <> m.kind_id AND ${membershipAdmittedSql('other')}) AS keeps_name,
            ${claimedSql('e', SUBJECT_LINE_FIELDS.commemorates)} AS lives_claimed
       FROM ${sourcePlacesSql('e', 'm')}
      WHERE m.source_id = $1 AND (m.external_id = $2::text OR m.experience_id = $3::int)`,
    'ref' in by ? [LIFE_MARKERS_SOURCE_ID, by.ref, null] : [LIFE_MARKERS_SOURCE_ID, null, by.placeId],
  );
  if (!row) return null;
  const lines = await placeSubjectLines(query, row.id);
  return {
    name: row.name, nameLocal: row.name_local, type: row.type, keepsName: row.keeps_name,
    livesClaimed: row.lives_claimed, lives: lines.commemorates?.value ?? null,
  };
}

/** What a place's lives make of it. */
export interface MadeOfLives {
  name: string;
  nameLocal: Record<string, string>;
  type: string | null;
  /** Every type it is found under, the stored one first. */
  types: readonly PlaceTypeOf<'famous-peoples-places'>[];
}

/** The type `lives` make, and the name unless the held place keeps its own; one nobody is named at keeps both. */
export function madeOf(held: HeldLifePlace | null, lives: readonly CommemoratedSubject[]): MadeOfLives | null {
  const name = lifePlaceName(lives);
  if (name === null) return held && { name: held.name, nameLocal: held.nameLocal ?? {}, type: held.type, types: [] };
  const types = typesOfActs(lives);
  return {
    ...(held?.keepsName ? { name: held.name, nameLocal: held.nameLocal ?? {} } : { name, nameLocal: { en: name } }),
    type: types[0] ?? null,
    types,
  };
}

/** The lives the place holds once a run has written `read`: a curator's own list, or the run's with the acts it could not read. */
export function livesAfter(held: HeldLifePlace | null, read: Commemorates): readonly CommemoratedSubject[] {
  if (held?.livesClaimed && held.lives) return held.lives.subjects;
  return withHeldFacts(held?.lives ?? null, read)?.subjects ?? [];
}
