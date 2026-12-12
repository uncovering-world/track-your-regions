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
import { shownByPartsSql } from '../../db/readerPredicates.js';
import { standingMergeOntoSql } from '../../db/placeWholes.js';

/** A pair the near-places pass answered part of from Wikidata, with the statement it rests on. */
export interface StatementPart {
  wholeId: number;
  partId: number;
  /** The statement's id, `Q19665$ac9cc338-4cca-52b7-70cf-4c0ff22ae6fb`. */
  statementId: string;
}

/**
 * Whether the curator rules keep `whole` and `part` apart, as the card's
 * *Add a part* does (`addRefusal`, `serialRefusal`): a loop or a chain of
 * wholes too deep (`part_chain_refusal()`), or a whole another place stands
 * merged into that a part makes a serial object, which is never merged
 * (ADR-0203, ADR-0218 decision 13): one of shape none, save a *same group*
 * answer's (`standingMergeOntoSql`, ADR-0218 decision 14). A point takes a
 * statement's part as an area, and an area or a line keeps its shape, so
 * neither becomes one. The drain asks it before it answers a pair *part of*
 * and this writer before it writes the pair's record, so a pair is never
 * answered for a part that cannot stand.
 */
export const keptApartSql = (whole: string, part: string): string =>
  `((SELECT walk.refusal FROM part_chain_refusal(${whole}, ${part}) AS walk) IS NOT NULL
    OR (${standingMergeOntoSql(whole)}
        AND EXISTS (SELECT 1 FROM experiences kept WHERE kept.id = ${whole} AND ${shownByPartsSql('kept')})))`;

/** What a batch of statements wrote: the pairs it made parts, and the pairs the rules keep apart. */
export interface StatementPartsWritten {
  written: StatementPart[];
  refused: StatementPart[];
}

/**
 * Write the records of the Wikidata statements the near-places pass answered
 * pairs part of with (#2125, ADR-0225 decision 20): one record of the source
 * of Wikidata part-of statements in the whole, keyed by the statement, which
 * makes the part (`parts_follow_records()`): the Roland's P361 makes it a part
 * of the Town Hall and Roland on the Marketplace of Bremen. Inside the drain's
 * batch transaction, as a run writes its records, holding no place's lock. A
 * pair the curator rules keep apart (`keptApartSql`) gets no record: a loop,
 * where the whole is already below the part, a chain of wholes deeper than the
 * most places they nest, and a whole another place was merged into. One
 * statement per pair, in the order given, so a pair is held to the parts the
 * pairs before it made: a part follows its record when the statement that
 * wrote it ends, so three statements that close a loop between them (A holds
 * B, B holds C, C holds A) write the first two and not the third (#2842), and
 * four that would nest five places write the first three. A statement id that
 * does not fit the record's scheme gets none either. Answers the pairs whose
 * record it wrote and the pairs it refused; a pair whose record stands already
 * is in neither.
 */
export async function writeStatementPartRecords(
  client: PoolClient, pairs: readonly StatementPart[],
): Promise<StatementPartsWritten> {
  const outcome: StatementPartsWritten = { written: [], refused: [] };
  for (const pair of pairs) {
    const one = await client.query<{ held: boolean; may: boolean; wrote: boolean }>(
      `WITH asked AS (
         SELECT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} rec
                         WHERE rec.source_id = ${STATEMENT_SOURCE_ID} AND rec.whole_id = $1::int AND rec.experience_id = $2::int)
                AS held,
                source_id_fits_scheme('wikidata-statement', $3::text) AND NOT ${keptApartSql('$1::int', '$2::int')} AS may
       ), wrote AS (
         INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id)
         SELECT $2::int, $1::int, ${STATEMENT_SOURCE_ID}, $3::text FROM asked WHERE asked.may AND NOT asked.held
         ON CONFLICT (source_id, whole_id, experience_id) DO NOTHING
         RETURNING 1
       )
       SELECT asked.held, asked.may, EXISTS (SELECT 1 FROM wrote) AS wrote FROM asked`,
      [pair.wholeId, pair.partId, pair.statementId],
    );
    const { held, may, wrote } = one.rows[0];
    if (wrote) outcome.written.push(pair);
    else if (!held && !may) outcome.refused.push(pair);
  }
  return outcome;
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
