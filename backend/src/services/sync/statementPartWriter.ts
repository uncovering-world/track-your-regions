/**
 * The records of Wikidata statements that one place is a part of another
 * (#2125, ADR-0225 decision 20): the source *Wikidata part-of statements*
 * (`STATEMENT_SOURCE_ID`), one record in the whole per statement, which makes
 * the part (`parts_follow_records()`). The near-places drain writes them as it
 * reads *part of* answers off Wikidata (`writeCatalogueParts`,
 * `mergeProposalFinder.ts`), inside its transaction as a run writes its
 * records; a curator's take-back of such an answer withdraws its record under
 * both places' locks (`mergeProposalTakeBackController.ts`). One of the
 * `source_records` writers the backend lint names (`MEMBERSHIP_WRITE_RULES`).
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { MEMBERSHIPS, STATEMENT_SOURCE_ID } from '../../db/membership.js';

/** A pair the near-places pass answered part of from Wikidata, with the statement it rests on. */
export interface StatementPart {
  wholeId: number;
  partId: number;
  /** The statement's id, `Q19665$ac9cc338-4cca-52b7-70cf-4c0ff22ae6fb`. */
  statementId: string;
}

/**
 * Write the records of the Wikidata statements the near-places pass answered
 * pairs part of with (#2125, ADR-0225 decision 20): one record of the source
 * of Wikidata part-of statements in the whole, keyed by the statement, which
 * makes the part (`parts_follow_records()`): the Roland's P361 makes it a part
 * of the Town Hall and Roland on the Marketplace of Bremen. Inside the drain's
 * batch transaction, as a run writes its records, holding no place's lock. A
 * pair the curator rules keep apart gets no record, as the card refuses the
 * same word (`addRefusal`): a loop, where the whole is already below the part,
 * and a whole another place was merged into, since a place made of parts is
 * never merged (ADR-0203). One statement per pair, in the order given, so a
 * pair is held to the parts the pairs before it made: a part follows its
 * record when the statement that wrote it ends, and three statements that
 * close a loop between them (A holds B, B holds C, C holds A) write the first
 * two and not the third (#2842). Answers how many records it wrote.
 */
export async function writeStatementPartRecords(client: PoolClient, pairs: readonly StatementPart[]): Promise<number> {
  let written = 0;
  for (const pair of pairs) {
    const one = await client.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id)
       SELECT $2::int, $1::int, ${STATEMENT_SOURCE_ID}, $3::text
        WHERE source_id_fits_scheme('wikidata-statement', $3::text)
          AND NOT $2::int IN (SELECT up.place_id FROM place_ancestors(ARRAY[$1::int]) AS up(place_id))
          AND NOT EXISTS (SELECT 1 FROM experience_merges m WHERE m.survivor_id = $1::int AND m.undone_at IS NULL)
       ON CONFLICT (source_id, whole_id, experience_id) DO NOTHING`,
      [pair.wholeId, pair.partId, pair.statementId],
    );
    written += one.rowCount ?? 0;
  }
  return written;
}

/**
 * Withdraw the record of a Wikidata statement that `part` is a part of
 * `whole`, as a curator takes back the pass's answer part of (#2125): the
 * part leaves the whole unless another record still claims it. Under both
 * places' locks, as the take-back holds them. Answers the id withdrawn, or
 * null where there was none.
 */
export async function withdrawStatementPartRecord(
  client: PoolClient,
  whole: LockedExperience,
  part: LockedExperience,
): Promise<number | null> {
  const withdrawn = await client.query<{ id: number }>(
    `DELETE FROM ${MEMBERSHIPS}
      WHERE source_id = ${STATEMENT_SOURCE_ID} AND whole_id = $1 AND experience_id = $2
      RETURNING id`,
    [whole.id, part.id],
  );
  return withdrawn.rows[0]?.id ?? null;
}
