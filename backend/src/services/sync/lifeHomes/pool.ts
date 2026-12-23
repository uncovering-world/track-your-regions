/**
 * The places that may be somebody's home, from the three ways to them: a listed
 * person's own statements, the pool (`candidates.ts`), and the houses the source
 * holds. The run of the houses and the build of their articles
 * (`dumps/houseArticles/articleBuild.ts`) both start here, so that what the one asks for is what
 * the other kept.
 */

import { LIFE_HOMES_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../../db/index.js';
import { sourcePlacesSql } from '../../../db/membership.js';
import type { ListedPerson } from '../../famousPeople/people.js';
import type { QueryRunner } from '../wikidataQueries.js';
import { homePool } from './candidates.js';
import type { HomePlace } from './choice.js';
import { homePlaces } from './places.js';
import { buildingsOfLives } from './statements.js';

/** The items the source knows places by. */
export async function heldHomes(): Promise<Set<string>> {
  const { rows } = await pool.query<{ external_id: string }>(
    `SELECT m.external_id FROM ${sourcePlacesSql('e', 'm')} WHERE m.source_id = $1 AND m.external_id ~ '^Q[1-9][0-9]*$'`,
    [LIFE_HOMES_SOURCE_ID],
  );
  return new Set(rows.map(row => row.external_id));
}

/** Every place that may be a home: by the people's statements, by the pool, and those already held. */
export async function candidateHomes(
  listed: ReadonlyMap<string, ListedPerson>, held: ReadonlySet<string>, run: { wikidata: QueryRunner; onPhase: (message: string) => void },
): Promise<HomePlace[]> {
  const statements = await buildingsOfLives(run.wikidata, [...listed.keys()]);
  run.onPhase('Reading which museums and houses may be somebody\'s home...');
  const homes = await homePool(listed.values());
  return homePlaces([...homes, ...statements.keys(), ...held], statements);
}
