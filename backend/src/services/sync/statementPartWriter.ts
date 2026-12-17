/**
 * The records of Wikidata statements that one place is a part of another
 * (#2125, ADR-0225 decision 20): the source *Wikidata part-of statements*
 * (`STATEMENT_SOURCE_ID`), one record in the whole per statement, which makes
 * the part (`parts_follow_records()`). The near-places drain writes them as it
 * reads *part of* answers off Wikidata (`writeCatalogueParts`,
 * `mergeProposalFinder.ts`), inside its transaction as a run writes its
 * records; a curator's take-back of such an answer withdraws its record under
 * both places' locks (`mergeProposalTakeBackController.ts`). The World
 * Heritage list's answer to the series question writes them too, for the parts
 * it makes a group of (`writeGroupStatementParts`, ADR-0260). One of the
 * `source_records` writers the backend lint names (`MEMBERSHIP_WRITE_RULES`).
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { MEMBERSHIPS, STATEMENT_SOURCE_ID, kindRecordSql } from '../../db/membership.js';
import { shownByPartsSql } from '../../db/readerPredicates.js';
import { componentsOfOneSiteSql, ownPartSql, standingMergeOntoSql } from '../../db/placeWholes.js';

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
 * answer's (`standingMergeOntoSql`, ADR-0218 decision 14). Nor are two places
 * that the parts written so far make part and whole of each other
 * (`ownPartSql`), or two components of one site (`componentsOfOneSiteSql`,
 * ADR-0263), unless the part is the whole's own already, whose statement then
 * says the same again. A place a part of the site by a statement alone is a
 * section of it and may hold its components, as the Upper Germanic-Rhaetian
 * Limes holds the Frontiers' watchtowers. A church whose item states P361
 * toward both a site and its old-town component is found with both in one
 * round, while neither record stands: written site first, it is a part of
 * both; written old town first, it stands below the site already, and the
 * site's pair is reopened and no longer proposed. The drain asks it before
 * it answers a pair *part of* and this writer before it writes the
 * pair's record, so a pair is never answered for a part that cannot stand. A
 * part that would make the whole one is asked by writing it
 * (`partsMakingWholes`, `writeStatementPartRecords`), since the shape follows
 * every part the whole holds (ADR-0255).
 */
export const keptApartSql = (whole: string, part: string): string =>
  `((SELECT walk.refusal FROM part_chain_refusal(${whole}, ${part}) AS walk) IS NOT NULL
    OR (NOT EXISTS (SELECT 1 FROM experience_parts dp WHERE dp.whole_id = ${whole} AND dp.part_id = ${part})
        AND (${ownPartSql(whole, part)} OR ${componentsOfOneSiteSql(whole, part)}))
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
 * does not fit the record's scheme gets none either. Nor does a part that
 * makes a whole shown by its parts, its parts then lying more than 1 km apart
 * (ADR-0255), where the whole stands in a kind of its own or another place is
 * merged into it: its record is rolled back once written, and the pair waits
 * for a curator, who is asked the same on the card (`serialRefusal`). A
 * serial object is never merged, and its kind's item no longer finds it.
 * Answers the pairs whose record it wrote and the pairs it refused; a pair
 * whose record stands already is in neither. Inside a transaction, which the
 * rollback of such a record needs.
 */
export async function writeStatementPartRecords(
  client: PoolClient, pairs: readonly StatementPart[],
): Promise<StatementPartsWritten> {
  const outcome: StatementPartsWritten = { written: [], refused: [] };
  for (const pair of pairs) {
    const wrote = await writeOne(client, pair);
    if (wrote !== null) outcome[wrote].push(pair);
  }
  return outcome;
}

/**
 * Write the records of the statements a group of places the World Heritage
 * list answered rests on (ADR-0260): one record in the whole per part, keyed by
 * the statement naming it, under the whole's and every part's lock
 * (`seriesListAnswers.ts`). Unlike the drain's, these records make a whole
 * standing in a kind a place shown by its parts, since the answer says it is
 * one, as a curator's *A group of places* does. The curator rules hold all the
 * same (`keptApartSql`): answers the first part they keep apart, the caller
 * then rolling the answer back for a curator to give, or null once every
 * record is written.
 */
export async function writeGroupStatementParts(
  client: PoolClient, whole: LockedExperience, parts: ReadonlyArray<{ part: LockedExperience; statementId: string }>,
): Promise<number | null> {
  for (const { part, statementId } of parts) {
    const asked = await client.query<{ may: boolean }>(
      `SELECT source_id_fits_scheme('wikidata-statement', $3::text) AND NOT ${keptApartSql('$1::int', '$2::int')} AS may`,
      [whole.id, part.id, statementId],
    );
    if (!asked.rows[0].may) return part.id;
    await insertRecord(client, { wholeId: whole.id, partId: part.id, statementId });
  }
  return null;
}

/**
 * Whether a part may make `whole` a serial object, which is then asked after
 * its record is written: a whole that is none yet, standing in a kind of its
 * own or with another place merged into it (ADR-0255).
 */
const mayMakeWholeSql = (whole: string): string =>
  `(NOT place_is_whole(${whole})
    AND (${standingMergeOntoSql(whole)}
         OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own WHERE own.experience_id = ${whole} AND ${kindRecordSql('own')})))`;

/**
 * Write one statement's record: `written`, `refused`, or null where its
 * record stands already. A record that may make its whole a serial object is
 * written under a savepoint (`underSavepoint`) and rolled back to it when it
 * did.
 */
async function writeOne(client: PoolClient, pair: StatementPart): Promise<keyof StatementPartsWritten | null> {
  const asked = await client.query<{ held: boolean; may: boolean; asks: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} rec
                     WHERE rec.source_id = ${STATEMENT_SOURCE_ID} AND rec.whole_id = $1::int AND rec.experience_id = $2::int)
            AS held,
            source_id_fits_scheme('wikidata-statement', $3::text) AND NOT ${keptApartSql('$1::int', '$2::int')} AS may,
            ${mayMakeWholeSql('$1::int')} AS asks`,
    [pair.wholeId, pair.partId, pair.statementId],
  );
  const { held, may, asks } = asked.rows[0];
  if (held) return null;
  if (!may) return 'refused';
  if (!asks) return await insertRecord(client, pair) ? 'written' : null;
  const tried = await underSavepoint(client, pair, true);
  if (tried.serial) return 'refused';
  return tried.wrote ? 'written' : null;
}

/** Insert the pair's record; whether it wrote one. */
async function insertRecord(client: PoolClient, pair: StatementPart): Promise<boolean> {
  const wrote = await client.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id)
     VALUES ($2::int, $1::int, ${STATEMENT_SOURCE_ID}, $3::text)
     ON CONFLICT (source_id, whole_id, experience_id) DO NOTHING`,
    [pair.wholeId, pair.partId, pair.statementId],
  );
  return (wrote.rowCount ?? 0) > 0;
}

/**
 * Write the pair's record under a savepoint and ask whether its whole is a
 * serial object then; the part follows its record once the statement that
 * wrote it ends, so the whole is asked after it. Rolled back to the
 * savepoint where it is, or where `keep` is false, so the whole keeps its
 * shape, its coordinate and its pairing mark as they were: the shape's round
 * trip would mark the whole due again and drop a coordinate no kind record
 * reports.
 */
async function underSavepoint(
  client: PoolClient, pair: StatementPart, keep: boolean,
): Promise<{ wrote: boolean; serial: boolean }> {
  await client.query('SAVEPOINT statement_part');
  const wrote = await insertRecord(client, pair);
  const whole = await client.query<{ serial: boolean }>('SELECT place_is_whole($1::int) AS serial', [pair.wholeId]);
  const serial = whole.rows[0].serial;
  if (serial || !keep) await client.query('ROLLBACK TO SAVEPOINT statement_part');
  await client.query('RELEASE SAVEPOINT statement_part');
  return { wrote, serial };
}

/** The key a probe's record carries: a statement id of the scheme, rolled back before anything reads it. */
const PROBE_STATEMENT = 'Q1$0';

/**
 * The open pairs among `pairs` whose part would make its whole a serial
 * object as the parts stand (ADR-0255), each asked by writing its record
 * under a savepoint and rolling it back, which leaves nothing written and
 * nothing marked. The near-places drain answers none of them *part of*, so
 * the pair waits for a curator: an answer marks both places for pairing
 * again (`lies_within_answer_mark()`), and an answer the writer then refuses
 * would be given again in every round of the drain. A pair the parts its
 * round writes make so is refused by the writer and asked here the next
 * round. Inside a transaction.
 */
export async function partsMakingWholes(
  client: PoolClient, pairs: readonly Omit<StatementPart, 'statementId'>[],
): Promise<Omit<StatementPart, 'statementId'>[]> {
  const making: Omit<StatementPart, 'statementId'>[] = [];
  for (const pair of pairs) {
    const asked = await client.query<{ asks: boolean }>(`SELECT ${mayMakeWholeSql('$1::int')} AS asks`, [pair.wholeId]);
    if (!asked.rows[0].asks) continue;
    if ((await underSavepoint(client, { ...pair, statementId: PROBE_STATEMENT }, false)).serial) making.push(pair);
  }
  return making;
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
