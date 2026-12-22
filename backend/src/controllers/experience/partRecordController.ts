/**
 * A curator makes a place a part of a place made of parts, or takes it out,
 * from the curation dialog of either place (#2118, #2618).
 *
 * POST /api/experiences/:id/parts            { partId, note?, makesWhole? }
 * POST /api/experiences/:id/parts/take-out   { partId, note? }
 *
 * `:id` is the whole in both, whichever card the curator stands on. The word is
 * a record of the Curators source in the whole (`setCuratorPartRecord`), and
 * "part of" follows the records (`parts_follow_records()`, ADR-0198 decision
 * 5): a curator's record decides the pair alone, so no run undoes it.
 *
 * - **Adding** a place no record keeps out writes an admitted record: the
 *   Giralda put into its Seville site, the three works of the Brâncuși
 *   ensemble into the ensemble. Adding one the curator kept out is putting it
 *   back: the refusal is withdrawn where a source still names the place, so
 *   the sources decide the pair again, and turned into an admission where none
 *   does.
 * - **Taking out** a place a source names writes a refused record, which keeps
 *   it out while UNESCO's list still names it: Thessaloniki's line "Rotunda",
 *   held by the Arch of Galerius and Rotunda. A place only the curator's word
 *   made a part loses that word, and with it the whole.
 *
 * Refused, with nothing written: a place in itself; a loop, where the whole is
 * already one of the place's parts, at any depth, and a chain longer than the
 * most places wholes nest, both answered by `part_chain_refusal()`, the rule a
 * Wikidata statement's record is held to as well (#2126); a place folded into
 * another. Curators' words take one key in turn
 * (`holdPartWords`), so two words on disjoint pairs cannot make a chain too
 * deep together: with B over Z over C standing, B put under A and D under C. A
 * part that makes its whole a serial object (`place_is_whole()`: parts and
 * shape none, ADR-0203 narrowed by ADR-0218 decision 13), which is never
 * merged and claims no item, is refused once it is written, in the same
 * transaction, when the shape has followed the parts (`serialRefusal`): on a
 * place a standing merge sits on, until the merge is undone, and on a place
 * standing in a kind of its own unless the request says it knows
 * (`makesWhole`), or the part is one it had, put back. An area or a line that
 * takes a part, the Canal du Midi its locks, stays found by its item and
 * merges as it did.
 *
 * The scope is both places': the edit changes the whole's places and the
 * part's card, so the caller's scope reaches each as a place
 * (`resolveExperienceScope(…, 'place')`), and each place's history names the
 * region its own authority came from.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { PartWordAnswered } from '../../api/responses/parts.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { holdPairingShared, lockTwoExperiences, type LockedExperience } from '../../db/experienceWriter.js';
import { logCurationActs } from '../../db/curationLogWriter.js';
import { PART_WORDS_LOCK } from '../../db/locks.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS, kindRecordSql } from '../../db/membership.js';
import { badRequest, createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { idParamSchema } from '../../types/index.js';
import type { partWordBodySchema, takeOutPartBodySchema } from '../../types/partSchemas.js';
import { resolveExperienceScope } from './experienceScope.js';
import type { AnswerRefusal } from './lifecycleController.js';
import { setCuratorPartRecord, withdrawCuratorPartRecord } from './membershipWriter.js';
import { shownToCallerSql, type CallerParams } from './partRecordRead.js';
import { standingMergeOntoSql } from '../../db/placeWholes.js';
import { placeInSentence } from '@tyr/shared/commemorates';

type PartWord = z.output<typeof partWordBodySchema>;
type TakeOut = z.output<typeof takeOutPartBodySchema>;

/** Who may act, and the region each place's history names. */
export interface Authority {
  userId: number;
  wholeRegionId: number | null;
  partRegionId: number | null;
}

/** What the pair holds, read under both locks. */
export interface PairState {
  whole_name: string;
  part_name: string;
  standing: boolean;
  curator: 'admitted' | 'refused' | null;
  other_claims: number;
  whole_has_parts: boolean;
  /** The whole is a serial object already (`place_is_whole()`), before the word is written. */
  whole_serial: boolean;
  whole_in_kind: boolean;
  whole_merged_onto: boolean;
  /** What `part_chain_refusal()` answers of the new relation: a loop, a chain too deep, or nothing. */
  chain_refusal: 'loop' | 'too-deep' | null;
  /** The chain it would join, top whole first, by name; null for a place the caller may not be shown. */
  chain: (string | null)[];
  /** The most places a chain may hold (`part_chain_most_levels()`). */
  most_levels: number;
}

export async function addPart(
  { params: { id: wholeId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: PartWord; caller: Express.User;
  },
): Promise<PartWordAnswered> {
  const authority = await authorityOver(caller, wholeId, body.partId);
  return settle(await underLocks(wholeId, body.partId, caller, (client, locks, state) =>
    addWithin(client, locks, state, authority, body)));
}

export async function takeOutPart(
  { params: { id: wholeId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: TakeOut; caller: Express.User;
  },
): Promise<PartWordAnswered> {
  const authority = await authorityOver(caller, wholeId, body.partId);
  return settle(await underLocks(wholeId, body.partId, caller, (client, locks, state) =>
    takeOutWithin(client, locks, state, authority, body)));
}

export function settle<T>(outcome: { result?: T; refusal?: AnswerRefusal }): T {
  if (outcome.refusal) {
    const { status, ...refusal } = outcome.refusal;
    throw new Refusal(status, refusal);
  }
  return outcome.result!;
}

/** Both places exist and the caller's scope reaches each as a place; refused otherwise. */
export async function authorityOver(caller: Express.User, wholeId: number, partId: number): Promise<Authority> {
  if (wholeId === partId) throw badRequest('A place cannot be a part of itself');
  const found = await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM experiences WHERE id = ANY($1::int[])', [[wholeId, partId]],
  );
  if (found.rows[0].n < 2) throw notFound('Experience not found');
  const [whole, part] = await Promise.all([
    resolveExperienceScope(caller.id, caller.role, wholeId, 'place'),
    resolveExperienceScope(caller.id, caller.role, partId, 'place'),
  ]);
  if (!whole.permitted || !part.permitted) {
    throw createError('You do not have curator permissions for both places', 403);
  }
  return { userId: caller.id, wholeRegionId: whole.logRegionId, partRegionId: part.logRegionId };
}

export type Locks = { whole: LockedExperience; part: LockedExperience };
type Within = (client: PoolClient, locks: Locks, state: PairState) =>
  Promise<{ result: PartWordAnswered } | { refusal: AnswerRefusal }>;

/**
 * The one key curators' words on parts take in turn (`db/locks.ts`, § A
 * curator's word on a part): two words on disjoint pairs read the same
 * chains, so the second waits for the first and is judged on what it wrote.
 */
export async function holdPartWords(client: PoolClient): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock($1, 0)', [PART_WORDS_LOCK]);
}

/**
 * One transaction: both object locks in the place order
 * (`lockTwoExperiences`), the whole first when the relation stands, then the
 * key curators' words take in turn (`holdPartWords`), then the region keys
 * the relation's refresh reaches, then the pair read in a statement of its
 * own (`db/locks.ts` § the snapshot), then the write and both histories.
 */
async function underLocks(
  wholeId: number,
  partId: number,
  caller: Express.User,
  within: Within,
): Promise<{ result?: PartWordAnswered; refusal?: AnswerRefusal }> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // The pairing key first, shared: a drain's batch and this write never overlap (`PAIRING_LOCK`).
    await holdPairingShared(client);
    const refuse = async (refusal: AnswerRefusal): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };
    const locked = await lockTwoExperiences(client, wholeId, partId);
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    const whole = locked.get(wholeId)!;
    const part = locked.get(partId)!;
    if (whole.mergedInto !== null || part.mergedInto !== null) {
      return await refuse({ status: 409, error: 'One of the two places has been merged into another' });
    }
    await holdPartWords(client);
    await client.query('SELECT lock_place_regions(ARRAY[$1::int, $2::int])', [wholeId, partId]);
    const state = await readPair(client, wholeId, partId, caller);
    const outcome = await within(client, { whole: whole.lock, part: part.lock }, state);
    if ('refusal' in outcome) return await refuse(outcome.refusal);
    await client.query('COMMIT');
    return outcome;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * The pair as it stands: whether the relation stands, the curator's word on
 * it and how many sources' records claim it, whether the whole is one yet, and
 * what the chain rule answers of the new relation (`part_chain_refusal()`):
 * a loop or a chain too deep, and the chain it would join — the longest
 * above the whole, then the longest below the place, each walked to one place
 * past the limit — by name. A place of a
 * chain is named only where the caller may be shown it (`shownToCallerSql`),
 * as the reads of a place's parts name one: an unread place outside the
 * caller's scope is null, so a refusal counts it and never names it (#2522).
 */
export async function readPair(
  client: PoolClient, wholeId: number, partId: number, caller: Pick<Express.User, 'id' | 'role'>,
): Promise<PairState> {
  // $3 says whether the caller is an admin, $4 is the caller.
  const asked: CallerParams = { user: '$4', admin: '$3::boolean' };
  const read = await client.query<PairState>(
    `SELECT (SELECT name FROM experiences WHERE id = $1) AS whole_name,
            (SELECT name FROM experiences WHERE id = $2) AS part_name,
            EXISTS (SELECT 1 FROM experience_parts WHERE whole_id = $1 AND part_id = $2) AS standing,
            (SELECT rec.admission FROM ${MEMBERSHIPS} rec
              WHERE rec.source_id = ${CURATOR_SOURCE_ID} AND rec.whole_id = $1 AND rec.experience_id = $2) AS curator,
            -- The claims part_claim_reason() counts: a cast copy its source no longer lists makes no part.
            (SELECT count(*)::int FROM ${MEMBERSHIPS} rec
              WHERE rec.source_id <> ${CURATOR_SOURCE_ID} AND rec.whole_id = $1 AND rec.experience_id = $2
                AND (rec.part_role IS DISTINCT FROM 'copy' OR rec.missing_since IS NULL)) AS other_claims,
            EXISTS (SELECT 1 FROM experience_parts WHERE whole_id = $1) AS whole_has_parts,
            place_is_whole($1) AS whole_serial,
            EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own WHERE own.experience_id = $1 AND ${kindRecordSql('own')}) AS whole_in_kind,
            -- A same group answer's merge holds a place made of parts already (ADR-0218 decision 14).
            ${standingMergeOntoSql('$1')} AS whole_merged_onto,
            walk.refusal AS chain_refusal,
            ARRAY(SELECT CASE WHEN ${shownToCallerSql('e', asked)} THEN e.name END
                    FROM unnest(walk.chain) WITH ORDINALITY AS c(id, n)
                    JOIN experiences e ON e.id = c.id ORDER BY c.n) AS chain,
            part_chain_most_levels() AS most_levels
       FROM part_chain_refusal($1, $2) AS walk`,
    [wholeId, partId, caller.role === 'admin', caller.id],
  );
  return read.rows[0];
}

/**
 * What a too-deep refusal says of the places of its chain the caller may not
 * be shown: how many, never which (#2522).
 */
function hiddenInChain(chain: readonly (string | null)[]): string {
  const hidden = chain.filter(name => name === null).length;
  if (hidden === 0) return '';
  return ` The chain passes through ${hidden} unpublished ${hidden === 1 ? 'place' : 'places'} you do not curate.`;
}

/** The refusals an add meets before it writes, or null where none does: a loop or a chain too deep. */
export function addRefusal(state: PairState): AnswerRefusal | null {
  if (state.chain_refusal === 'loop') {
    return {
      status: 409, code: 'loop',
      error: `${placeInSentence(state.whole_name, 'start')} is already one of the parts of ${placeInSentence(state.part_name)}. A whole cannot become a part of its own part.`,
    };
  }
  if (state.chain_refusal === 'too-deep') {
    const { chain } = state;
    return {
      status: 409, code: 'too-deep', chain,
      error: `It would sit ${chain.length} levels down, and ${state.most_levels} is the most. Add it to a whole higher up the chain.`
        + hiddenInChain(chain),
    };
  }
  return null;
}

/**
 * The refusals an add meets once its record is written, or null where none
 * does (ADR-0218 decision 13): whether the word made the whole a serial object
 * is known only when `place_shape_follows_new_parts()` has set its shape from its parts,
 * in the same transaction, so the caller rolls the write back on a refusal.
 * A place a standing merge sits on that is not a *same group* answer is
 * refused, since a serial object is never merged; a place standing in a kind
 * of its own is refused unless the curator was told (`makesWhole`). A whole
 * that was one already, or that stays an area or a line, meets neither.
 */
export async function serialRefusal(
  client: PoolClient, wholeId: number, state: PairState, makesWhole: boolean,
): Promise<AnswerRefusal | null> {
  const asks = state.whole_merged_onto || (state.whole_in_kind && !makesWhole);
  if (state.whole_serial || !asks) return null;
  const now = await client.query<{ serial: boolean }>('SELECT place_is_whole($1) AS serial', [wholeId]);
  if (!now.rows[0].serial) return null;
  if (state.whole_merged_onto) {
    return {
      status: 409, code: 'merged-onto',
      error: `Another place was merged into ${placeInSentence(state.whole_name)}, and a place shown only by its parts is never merged. `
        + 'Undo that merge from its history first.',
    };
  }
  return {
    status: 409, code: 'makes-whole',
    error: `This part makes ${placeInSentence(state.whole_name)} a place shown only by its parts. It is then never merged, and its `
      + 'Wikidata item no longer finds it.',
  };
}

export async function addWithin(
  client: PoolClient, locks: Locks, state: PairState, authority: Authority, body: PartWord,
): Promise<{ result: PartWordAnswered } | { refusal: AnswerRefusal }> {
  if (state.standing) {
    return { refusal: { status: 409, error: `${placeInSentence(state.part_name, 'start')} is a part of ${placeInSentence(state.whole_name)} already` } };
  }
  const puttingBack = state.curator === 'refused';
  const refusal = addRefusal(state);
  if (refusal) return { refusal };
  // A refusal of a place a source names is withdrawn, so the sources decide
  // the pair again; with no source left to name it, the word becomes an
  // admission, since withdrawing it would leave the place out.
  let recordId: number | null = null;
  if (puttingBack && state.other_claims > 0) await withdrawCuratorPartRecord(client, locks.whole, locks.part);
  else recordId = await setCuratorPartRecord(client, locks.whole, locks.part, 'admitted', authority.userId);
  // Putting back a part the whole had asks nothing: the curator emptied it.
  const madeSerial = await serialRefusal(client, locks.whole.id, state, body.makesWhole === true || puttingBack);
  if (madeSerial) return { refusal: madeSerial };
  const becameWhole = !state.whole_has_parts;
  await logOnBoth(client, puttingBack ? 'part_put_back' : 'part_added', locks, authority, {
    wholeName: state.whole_name, partName: state.part_name, recordId, note: body.note ?? null, becameWhole,
  });
  return {
    result: {
      wholeId: locks.whole.id, partId: locks.part.id, act: puttingBack ? 'put_back' : 'added',
      standing: true, keptOut: false, recordId, becameWhole,
    },
  };
}

async function takeOutWithin(
  client: PoolClient, locks: Locks, state: PairState, authority: Authority, body: TakeOut,
): Promise<{ result: PartWordAnswered } | { refusal: AnswerRefusal }> {
  if (!state.standing) {
    return { refusal: { status: 409, error: `${placeInSentence(state.part_name, 'start')} is not a part of ${placeInSentence(state.whole_name)}` } };
  }
  // A place a source names is kept out by the curator's refusal, which no run
  // undoes; one only the curator's word made a part simply leaves.
  const keptOut = state.other_claims > 0;
  let recordId: number | null = null;
  if (keptOut) recordId = await setCuratorPartRecord(client, locks.whole, locks.part, 'refused', authority.userId);
  else await withdrawCuratorPartRecord(client, locks.whole, locks.part);
  await logOnBoth(client, 'part_taken_out', locks, authority, {
    wholeName: state.whole_name, partName: state.part_name, recordId, note: body.note ?? null, keptOut,
  });
  return {
    result: {
      wholeId: locks.whole.id, partId: locks.part.id, act: 'taken_out',
      standing: false, keptOut, recordId, becameWhole: false,
    },
  };
}

/** The same act on both places' histories, each naming the region its own authority came from. */
async function logOnBoth(
  client: PoolClient,
  action: 'part_added' | 'part_taken_out' | 'part_put_back',
  { whole, part }: Locks,
  { userId, wholeRegionId, partRegionId }: Authority,
  detail: Record<string, unknown>,
): Promise<void> {
  // About the part-of relation, a record in a whole, which has no kind (ADR-0198):
  // the record is named by its id in the details.
  const details = { wholeId: whole.id, partId: part.id, ...detail };
  await logCurationActs(client, [
    { experienceId: whole.id, curatorId: userId, action, regionId: wholeRegionId, details },
    { experienceId: part.id, curatorId: userId, action, regionId: partRegionId, details },
  ]);
}
