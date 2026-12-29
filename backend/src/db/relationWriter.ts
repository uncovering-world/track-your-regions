/**
 * The writes to what one place is to another (`experience_relations`, ADR-0225
 * decision 21): so far *replaced by* alone, the Spire of Dublin where Nelson's
 * Pillar stood (#3022). The table's writers are a closed list the backend lint
 * names (`RELATION_WRITE_RULES`, ADR-0069): this module.
 *
 * A curator states the pair by hand, with no source behind it (ADR-0351), so
 * its row names the Curators source and stands at once. A run proposes the
 * pairs Wikidata states, and each waits for a curator. A curator's write and a
 * merge's are made under both places' locks and require their `LockedExperience`;
 * a run's proposal only adds a row no reader is shown.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from './experienceWriter.js';
import { CURATOR_SOURCE_ID, STATEMENT_SOURCE_ID } from './membership.js';

type Client = Pick<PoolClient, 'query'>;

/** The place that stood, and the one that stands in its stead. */
export interface Replacement {
  gone: LockedExperience;
  successor: LockedExperience;
}

/**
 * A curator's word that `successor` stands where `gone` stood. A pair a source
 * proposed, or one refused before, stands from now on under its own source.
 * False where the pair stands already.
 */
export async function stateSuccessor(client: Client, { gone, successor }: Replacement, curatorId: number): Promise<boolean> {
  const written = await client.query(
    `INSERT INTO experience_relations AS r (from_id, to_id, relation, state, source_id, decided_at, decided_by)
     VALUES ($1, $2, 'replaced_by', 'standing', $3, NOW(), $4)
     ON CONFLICT ON CONSTRAINT experience_relations_once DO UPDATE
        SET state = 'standing', decided_at = NOW(), decided_by = EXCLUDED.decided_by,
            refused_at = NULL, refused_by = NULL, updated_at = NOW()
      WHERE r.state <> 'standing'`,
    [gone.id, successor.id, CURATOR_SOURCE_ID, curatorId],
  );
  return (written.rowCount ?? 0) > 0;
}

/**
 * A curator takes the word off, or turns a proposal down. What a curator stated
 * goes with it, and what a source stated is kept as refused, so that no run
 * proposes it again. Answers what the pair was, and null where it was neither.
 */
export async function removeSuccessor(
  client: Client, { gone, successor }: Replacement, curatorId: number,
): Promise<'standing' | 'proposed' | null> {
  const pair = `from_id = $1 AND to_id = $2 AND relation = 'replaced_by' AND state <> 'refused'`;
  const stated = await client.query(
    `DELETE FROM experience_relations WHERE ${pair} AND source_id = $3`, [gone.id, successor.id, CURATOR_SOURCE_ID],
  );
  if ((stated.rowCount ?? 0) > 0) return 'standing';
  const refused = await client.query<{ was: 'standing' | 'proposed' }>(
    `UPDATE experience_relations
        SET state = 'refused', refused_at = NOW(), refused_by = $3, decided_at = NULL, decided_by = NULL, updated_at = NOW()
      WHERE ${pair}
      RETURNING old.state AS was`,
    [gone.id, successor.id, curatorId],
  );
  return refused.rows[0]?.was ?? null;
}

/** A pair a source states: the place that stood, the one in its stead, and the statement read. */
export interface StatedReplacement {
  goneId: number;
  successorId: number;
  property: 'P167' | 'P1398';
  statementId: string;
}

/**
 * Propose the pairs Wikidata states, each for a curator. A pair the table holds
 * in any state is left as it is, and so is one whose opposite it holds: a
 * curator's answer is never asked again. Answers how many are new.
 */
export async function proposeSuccessors(client: Client, stated: readonly StatedReplacement[]): Promise<number> {
  const proposed = await client.query(
    `INSERT INTO experience_relations (from_id, to_id, relation, state, source_id, statement_property, statement_id)
     SELECT s."goneId", s."successorId", 'replaced_by', 'proposed', $2, s.property, s."statementId"
       FROM jsonb_to_recordset($1::jsonb) AS s("goneId" int, "successorId" int, property text, "statementId" text)
      WHERE NOT EXISTS (SELECT 1 FROM experience_relations held
                         WHERE held.from_id = s."successorId" AND held.to_id = s."goneId" AND held.relation = 'replaced_by')
     ON CONFLICT ON CONSTRAINT experience_relations_once DO NOTHING`,
    [JSON.stringify(stated), STATEMENT_SOURCE_ID],
  );
  return proposed.rowCount ?? 0;
}

/**
 * The relations a merge moved, by the end that was the folded place's, and the
 * pairs of rows whose answers it exchanged: what its undo puts back.
 */
export interface MovedRelations {
  from: number[];
  to: number[];
  exchanged: [number, number][];
}

/** What a relation's row says beside its two ends: who said it, from what, and what a curator answered. */
const ANSWER_COLUMNS = [
  'strength', 'state', 'source_id', 'statement_property', 'statement_id', 'sync_log_id', 'proposed_at',
  'decided_at', 'decided_by', 'refused_at', 'refused_by',
];

/** Exchange what the two rows of each pair say, and leave their ends; a pair one of whose rows is gone stays as it is. */
async function exchangeAnswers(client: Client, pairs: readonly [number, number][]): Promise<void> {
  if (pairs.length === 0) return;
  const taken = ANSWER_COLUMNS.map(column => `${column} = other.${column}`).join(', ');
  await client.query(
    `UPDATE experience_relations r SET ${taken}, updated_at = NOW()
       FROM experience_relations other
       JOIN jsonb_array_elements($1::jsonb) pair ON other.id IN ((pair->>0)::int, (pair->>1)::int)
      WHERE r.id IN ((pair->>0)::int, (pair->>1)::int) AND r.id <> other.id`,
    [JSON.stringify(pairs)],
  );
}

/**
 * Give the place `to` what the place `from` is to others, in a merge, or back
 * in its undo (`only`, the rows the merge moved). A relation between the two
 * themselves, one the place taking it holds already, and one whose opposite it
 * holds, so that no card says a place stood both before and after another, stays
 * where it is: a folded place is shown to nobody, so neither is said twice, and
 * the undo finds it there. Where the folded place's stands and the other's does not, the two
 * exchange what they say first, so that a word readers see is never lost to an
 * unanswered or a refused one, save where the opposite stands.
 */
export async function moveRelations(
  client: Client, from: LockedExperience, to: LockedExperience, only?: MovedRelations,
): Promise<MovedRelations> {
  const move = async (end: 'from_id' | 'to_id', other: 'from_id' | 'to_id', ids: number[] | undefined): Promise<number[]> => {
    const moved = await client.query<{ id: number }>(
      `UPDATE experience_relations r SET ${end} = $2, updated_at = NOW()
        WHERE r.${end} = $1 AND r.${other} IS DISTINCT FROM $2 AND ($3::int[] IS NULL OR r.id = ANY($3::int[]))
          AND NOT EXISTS (SELECT 1 FROM experience_relations held
                           WHERE held.${end} = $2 AND held.relation = r.relation
                             AND held.${other} IS NOT DISTINCT FROM r.${other}
                             AND held.to_region_id IS NOT DISTINCT FROM r.to_region_id)
          AND NOT EXISTS (SELECT 1 FROM experience_relations opposite
                           WHERE r.relation = 'replaced_by' AND opposite.relation = r.relation AND opposite.state = 'standing'
                             AND opposite.${other} = $2 AND opposite.${end} = r.${other})
        RETURNING r.id`,
      [from.id, to.id, ids ?? null],
    );
    return moved.rows.map(row => row.id);
  };
  let exchanged = only?.exchanged ?? [];
  if (!only) {
    const beaten = await client.query<{ pair: [number, number] }>(
      `SELECT json_build_array(r.id, held.id) AS pair
         FROM experience_relations r JOIN experience_relations held ON held.relation = r.relation AND held.state <> 'standing'
          AND held.to_region_id IS NOT DISTINCT FROM r.to_region_id
          AND ((r.from_id = $1 AND held.from_id = $2 AND held.to_id IS NOT DISTINCT FROM r.to_id)
            OR (r.to_id = $1 AND held.to_id = $2 AND held.from_id = r.from_id))
        WHERE r.state = 'standing'
          AND NOT EXISTS (SELECT 1 FROM experience_relations opposite
                           WHERE held.relation = 'replaced_by' AND opposite.relation = held.relation AND opposite.state = 'standing'
                             AND opposite.from_id = held.to_id AND opposite.to_id = held.from_id)`,
      [from.id, to.id],
    );
    exchanged = beaten.rows.map(row => row.pair);
  }
  await exchangeAnswers(client, exchanged);
  return { from: await move('from_id', 'to_id', only?.from), to: await move('to_id', 'from_id', only?.to), exchanged };
}
