/**
 * The places that may be somebody's home, from the three ways to them: a listed
 * person's own statements, the pool (`candidates.ts`), and the houses the source
 * holds. The run of the houses and the build of their articles
 * (`dumps/houseArticles/articleBuild.ts`) both start here, so that what the one asks for is what
 * the other kept. The places people's biographies name (`biographies.ts`) are none of these: a run
 * joins them afterwards, and no build looks for their articles.
 */

import { LIFE_HOMES_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../../db/index.js';
import { sourcePlacesSql } from '../../../db/membership.js';
import type { ListedPerson } from '../../famousPeople/people.js';
import type { QueryRunner } from '../wikidataQueries.js';
import { homePool } from './candidates.js';
import type { HeldHomes, HomePlace } from './choice.js';
import { homePlaces } from './places.js';
import { buildingsOfLives } from './statements.js';

/** The items the source knows places by, each with the people it is held for. */
export async function heldHomes(): Promise<Map<string, string[]>> {
  const { rows } = await pool.query<{ external_id: string; people: string[] }>(
    `SELECT m.external_id,
            ARRAY(SELECT s.item FROM experience_subjects s WHERE s.experience_id = e.id AND s.line = 'commemorates') AS people
       FROM ${sourcePlacesSql('e', 'm')} WHERE m.source_id = $1 AND m.external_id ~ '^Q[1-9][0-9]*$'`,
    [LIFE_HOMES_SOURCE_ID],
  );
  return new Map(rows.map(row => [row.external_id, row.people]));
}

/** Whom the source holds a place for by their biography, the house's article naming them too or not (ADR-0336). */
export interface HeldFromBiography {
  people: string[];
  /** Whether nothing else is said of anybody there, so that no house's article is looked for. */
  alone: boolean;
}

/** The items the source knows places by that it holds for somebody by their biography. */
export async function heldFromBiographies(): Promise<Map<string, HeldFromBiography>> {
  const { rows } = await pool.query<HeldFromBiography & { external_id: string }>(
    `SELECT m.external_id, array_agg(s.item) FILTER (WHERE told.by_biography) AS people, bool_and(s.read_from = 'biography') AS alone
       FROM ${sourcePlacesSql('e', 'm')} JOIN experience_subjects s ON s.experience_id = e.id AND s.line = 'commemorates'
      CROSS JOIN LATERAL (
        SELECT s.read_from = 'biography' OR COALESCE((
          SELECT r.life FROM life_biography_readings r WHERE r.person = s.item AND r.item = m.external_id AND r.life IS NOT NULL
           ORDER BY r.asked_at DESC, r.id DESC LIMIT 1), false) AS by_biography) told
      WHERE m.source_id = $1 AND m.external_id ~ '^Q[1-9][0-9]*$'
      GROUP BY m.external_id HAVING bool_or(told.by_biography)`,
    [LIFE_HOMES_SOURCE_ID],
  );
  return new Map(rows.map(({ external_id: item, people, alone }) => [item, { people, alone }]));
}

/** Every place that may be a home: by the people's statements, by the pool, and those already held, but for those a biography alone tells of. */
export async function candidateHomes(
  listed: ReadonlyMap<string, ListedPerson>, held: HeldHomes, run: { wikidata: QueryRunner; onPhase: (message: string) => void },
): Promise<HomePlace[]> {
  const statements = await buildingsOfLives(run.wikidata, [...listed.keys()]);
  run.onPhase('Reading which museums and houses may be somebody\'s home...');
  const homes = await homePool(listed.values());
  const told = await heldFromBiographies();
  return homePlaces([...homes, ...statements.keys(), ...[...held.keys()].filter(item => !told.get(item)?.alone)], statements);
}
