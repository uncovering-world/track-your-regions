/**
 * A curator separates one kind's membership of a place into a place of its own
 * (ADR-0144, #1885): the way back from a merge, and from a run finding the
 * place by an identifier it carries (ADR-0143), when the identifier turns out
 * to name another thing — the Archaeology membership of the Pantheon, say, if
 * its item named another temple.
 *
 * Keyed on the membership, since a run's join leaves no merge record to read:
 * what the membership alone places goes with it, and what other memberships of
 * the place place too is copied, each place keeping what its own memberships
 * place. The new place stands where the membership's record says it does
 * (`reported_location`), and the original keeps its own coordinate.
 *
 * - the membership itself, with its identifier (`external_id`), so the
 *   registry holds the new place claiming it, and, for a World Heritage
 *   membership, the site's record of its own list line with the line's item
 *   (ADR-0200);
 * - the work links it places: those it alone places move, and those another
 *   membership places too are copied to the new place, the separated
 *   membership placing the copy;
 * - the changeset rows of its source's runs, and the answers to held fields
 *   of its kind (`source_id`), which go with the proposals they answer.
 *
 * What a curator refused of the record's values for the original is neither
 * shown on the new place nor taken there as answered: the refusal stays, and
 * the question is asked again of the new place (ADR-0344, `askRefusedAgain`).
 *
 * The place's own records stay: a curator's choices between views and
 * refusals of a value are about the original, its region assignments and
 * rejections, its parts, and its visits, since the catalogue cannot know which
 * place a traveller stood at. Each visit of the original raises a question to
 * its traveller instead (#1887).
 *
 * A component part of a serial site that holds a kind of its own is separated
 * the same way (ADR-0213 decision 6): its record in its whole is no kind and
 * stays, with the relation and its list line. Its only kind may leave, since
 * the part is a place by its site's list: it is then a part like any other,
 * shown through its whole, named and placed for its line again
 * (`followTheirRecords`). The Archaeology side of a component of Ephesus, say,
 * if its item named another ruin: the site keeps its component.
 *
 * The catalogue separates in one case of its own (ADR-0301): a kind's record
 * joined a part of a World Heritage site by the item the part held, and that
 * item turned out to be another place. Archaeology's record of the ring fort
 * in Trelleborg, Sweden, was on the Danish fortress of Trelleborg. Every record
 * that joined by the item leaves, for one new place. It names no curator and
 * leaves no word on the item, since what keeps the two apart is the refusal
 * of the item for the part, written in the same transaction; a curator who
 * takes that back lets them join again. The picture and the text the kind had put on the part go by the
 * step that asked for the separation (`heldItemStep.ts`).
 *
 * A part whose last kind leaves it, by a curator's separation or the
 * catalogue's, gives the new place what that kind alone had written on it, and
 * the undo brings it back at once (`kindContent.ts`).
 *
 * What keeps the two apart after a curator's separation is the curator's word
 * in the identifier registry (ADR-0144 decision 4): where the original still
 * claims the identifier the membership carried — a World Heritage site's item,
 * a line's item — the separation writes a `refers` verdict on it, so the value
 * identifies the new place alone and the resolver and the join follow it there.
 */

import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from '../../db/index.js';
import { logCurationActs } from '../../db/curationLogWriter.js';
import {
  holdPairingShared, insertSeparatedExperience, lockPartsAndRegionKeys, lockPlaces, returnSeparatedUnescoText,
  type LockedExperience,
} from '../../db/experienceWriter.js';
import { KINDS, MEMBERSHIPS, kindRecordSql } from '../../db/membership.js';
import { followTheirRecords } from '../../db/partFieldsWriter.js';
import { SAME_GROUP } from '../../db/placeWholes.js';
import { separatedRecordsSql } from '../../db/separations.js';
import { moveChangesOfPlace } from '../../services/sync/changeRecorder.js';
import { moveHeldDecisions } from './heldDecisions.js';
import { bringKindContentBack, takeKindContentOff } from './kindContent.js';
import { askRefusedAgain, clearAnsweredHeldPointers, moveMemberships, moveSiteLineRecord } from './membershipWriter.js';
import { takeBackIdentifierVerdict, writeIdentifierVerdict } from './placeIdentifierVerdictWriter.js';
import { mergePlaces } from './placeMerge.js';
import { copyLinksFor, moveLinks } from './workWriter.js';
import { askSeparatedVisits, dropSeparatedVisitQuestions } from '../../db/visitWriter.js';

interface Refusal {
  status: number;
  error: string;
}

const NO_LONGER_APART: Refusal = { status: 409, error: 'The item is no longer read as another place' };

/** What a separation moved and copied, its record (`experience_separations.moved`). */
export interface SeparationRecord {
  membership: number;
  links: number[];
  copiedLinks: Array<{ from: number; to: number }>;
  changes: number[];
  heldDecisions: number[];
  visitQuestions: number;
  /** The records in further kinds that left with it, joined by the same item; none on a curator's. */
  also?: number[];
  /**
   * The separation is the catalogue's (ADR-0301), and why
   * (`separatedByCatalogueSql`).
   */
  catalogue?: 'other-place';
}

/** What the catalogue separates with (ADR-0301): everything under the locks of the part and its site. */
export interface CatalogueSeparation {
  /** The records in further kinds that joined by the same item, which leave for the same new place. */
  also: readonly number[];
  /** The site the part is in, locked before it. */
  siteId: number;
  /** Whether the reason still stands, asked before the first write. */
  stillApart: (client: PoolClient) => Promise<boolean>;
  /** What is written with the separation once the records have left the part: false takes all of it back. */
  within: (client: PoolClient, locks: ReadonlyMap<number, { lock: LockedExperience }>) => Promise<boolean>;
}

/** The identifier a membership carries, in the registry's terms: a Wikidata source's item, or the World Heritage source's reference. */
interface Identifier {
  scheme: 'wikidata' | 'whc';
  value: string;
}

interface Separable {
  source_id: number;
  /** The sources of every record that leaves, this one's first. */
  sources: number[];
  external_id: string;
  kind_id: number;
  /** The kinds that leave, by name. */
  kind_name: string;
  memberships: number;
  /** A component of a serial site: a place by its site's list, whatever kinds it holds. */
  is_part: boolean;
}

/** The work links of a place that the memberships place, split by whether another membership places them too. */
async function placedBy(
  client: PoolClient, sql: string, placeId: number, membershipIds: readonly number[],
): Promise<{ alone: number[]; shared: number[] }> {
  const rows = (await client.query<{ id: number; alone: boolean }>(sql, [placeId, membershipIds])).rows;
  return { alone: rows.filter(row => row.alone).map(row => row.id), shared: rows.filter(row => !row.alone).map(row => row.id) };
}

const LINKS_PLACED = `
  SELECT p.link_id AS id, bool_and(p.membership_id = ANY($2::int[])) AS alone
    FROM experience_treasure_placements p
    JOIN experience_treasures t ON t.id = p.link_id
   WHERE t.experience_id = $1
   GROUP BY p.link_id
  HAVING bool_or(p.membership_id = ANY($2::int[]))`;

/** The World Heritage source, whose membership ids are the sites' references (the registry's `whc` scheme). */
const WORLD_HERITAGE_SOURCE_ID = 1;

/** The identifier the membership carries, or null where its id is one the registry does not hold (a curator's own place, a museum's catalogue id). */
function identifierOf(found: Separable): Identifier | null {
  if (/^Q\d+$/.test(found.external_id)) return { scheme: 'wikidata', value: found.external_id };
  if (found.source_id === WORLD_HERITAGE_SOURCE_ID) return { scheme: 'whc', value: found.external_id };
  return null;
}

/** Everything the memberships take along, in the order `db/locks.ts` asks: the objects are locked; their contents follow. */
async function moveWhatIsItsOwn(
  client: PoolClient, from: LockedExperience, to: LockedExperience, membershipIds: number[], sourceIds: readonly number[],
): Promise<Pick<SeparationRecord, 'links' | 'copiedLinks' | 'changes' | 'heldDecisions'>> {
  const links = await placedBy(client, LINKS_PLACED, from.id, membershipIds);
  const copiedLinks = await copyLinksFor(client, from, to, membershipIds, links.shared);
  const movedLinks = await moveLinks(client, from, to, links.alone);
  await moveMemberships(client, from, to, membershipIds);
  if (sourceIds.includes(WORLD_HERITAGE_SOURCE_ID)) await moveSiteLineRecord(client, from, to);
  const changeIds = (await client.query<{ id: string }>(
    `SELECT c.id FROM experience_sync_changes c JOIN experience_sync_logs run ON run.id = c.sync_log_id
      WHERE c.experience_id = $1 AND run.source_id = ANY($2::int[])`,
    [from.id, sourceIds],
  )).rows.map(row => Number(row.id));
  const changes = await moveChangesOfPlace(client, from, to, changeIds);
  const heldIds = (await client.query<{ id: string }>(
    'SELECT id FROM experience_held_decisions WHERE experience_id = $1 AND source_id = ANY($2::int[])',
    [from.id, sourceIds],
  )).rows.map(row => Number(row.id));
  const heldDecisions = await moveHeldDecisions(client, from, to, heldIds);
  return { links: movedLinks, copiedLinks, changes, heldDecisions };
}

/**
 * Whether the original still claims the identifier once the membership has
 * left it: a World Heritage site's item, or a list line's item, say. Read
 * from the registry, which the move refreshed by trigger.
 */
async function stillClaimedBy(client: PoolClient, placeId: number, identifier: Identifier): Promise<boolean> {
  const row = (await client.query<{ claims_identity: boolean }>(
    'SELECT claims_identity FROM place_identifiers WHERE experience_id = $1 AND scheme = $2 AND value = $3',
    [placeId, identifier.scheme, identifier.value],
  )).rows[0];
  return row?.claims_identity === true;
}

/**
 * Why the membership cannot leave its place, or null where it can: a place's
 * only kind, unless its site's list makes it a place. For a part it also takes
 * the keys its row is written under once the kind has left
 * (`followTheirRecords`): before the first write, as a merge takes them
 * (`db/locks.ts`).
 */
async function claimOriginal(
  client: PoolClient, original: LockedExperience, found: Separable,
): Promise<Refusal | null> {
  if (!found.is_part) {
    return found.memberships < 2
      ? { status: 409, error: 'This is the place\'s only kind: there is nothing to separate it from' }
      : null;
  }
  await lockPartsAndRegionKeys(client, [original]);
  return null;
}

/** The records `membershipIds` of the place, as one: the first is what the separation is recorded under. Null unless all are its kinds'. */
async function readSeparable(client: PoolClient, placeId: number, membershipIds: readonly number[]): Promise<Separable | null> {
  const { rows } = await client.query<Separable>(
    `SELECT m.source_id, m.external_id, m.kind_id, k.name AS kind_name,
            -- Its kinds: a record in a whole, the site's record of its own
            -- list line among them (ADR-0200), is no kind to separate from.
            (SELECT count(*)::int FROM ${MEMBERSHIPS} other
              WHERE other.experience_id = m.experience_id AND ${kindRecordSql('other')}) AS memberships,
            EXISTS (SELECT 1 FROM experience_parts prt WHERE prt.part_id = m.experience_id AND prt.reason = 'component') AS is_part
       FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.id = ANY($1::int[]) AND m.experience_id = $2
      ORDER BY array_position($1::int[], m.id)`,
    [membershipIds, placeId],
  );
  if (rows.length !== membershipIds.length) return null;
  return { ...rows[0], sources: rows.map(row => row.source_id), kind_name: rows.map(row => row.kind_name).join(' and ') };
}

/**
 * The curator's word that keeps the two apart (ADR-0144 decision 4): the
 * identifier is the new place's, and only refers to the original. Answers
 * whether it was written: not by the catalogue, which has no word, nor where
 * the original claims the identifier no longer.
 */
async function writeRefers(
  client: PoolClient, original: LockedExperience, separated: LockedExperience, identifier: Identifier | null, userId: number | null,
): Promise<boolean> {
  if (userId === null || identifier === null || !(await stillClaimedBy(client, original.id, identifier))) return false;
  await writeIdentifierVerdict(client, {
    experienceId: original.id, scheme: identifier.scheme, value: identifier.value, verdict: 'refers', userId,
    note: `Separated into a place of its own (#${separated.id})`,
  });
  return true;
}

/** The separation in the history of both places, by their names. */
async function logOnBoth(
  client: PoolClient, original: LockedExperience, separated: LockedExperience,
  act: { separationId: number; found: Separable; membershipId: number; identifier: Identifier | null; verdictWritten: boolean; userId: number | null; regionId: number | null },
): Promise<void> {
  const { rows } = await client.query<{ id: number; name: string }>(
    'SELECT id, name FROM experiences WHERE id = ANY($1::int[])', [[original.id, separated.id]],
  );
  const nameOf = (id: number) => rows.find(row => row.id === id)?.name ?? null;
  const { identifier, found } = act;
  const details = {
    separationId: act.separationId, originalId: original.id, originalName: nameOf(original.id), separatedId: separated.id,
    separatedName: nameOf(separated.id), kind: found.kind_name,
    identifier: identifier ? `${identifier.scheme}:${identifier.value}` : null, verdictWritten: act.verdictWritten,
    ...(act.userId === null ? { catalogue: 'other-place' } : {}),
  };
  await logCurationActs(client, [original.id, separated.id].map(place => ({
    experienceId: place, curatorId: act.userId, action: 'separated' as const, regionId: act.regionId,
    membership: { id: act.membershipId, kindId: found.kind_id }, details,
  })));
}

/**
 * Separate the membership `membershipId` of place `placeId` into a place of its
 * own, as the curator `separatedBy`, or as the catalogue where it is null
 * (`CatalogueSeparation`): every record that joined by one item leaves then, for
 * one new place, so each visitor of the part is asked once.
 * Refuses what is no separation, saying why, and changes nothing then: the
 * place's only membership (that is the place itself), unless the place is a
 * component part, which its site's list makes a place; and a place merged into
 * another.
 */
export async function separateMembership(
  { placeId, membershipId, separatedBy, regionId = null, catalogue }: {
    placeId: number; membershipId: number; regionId?: number | null;
  } & ({ separatedBy: number; catalogue?: undefined } | { separatedBy: null; catalogue: CatalogueSeparation }),
): Promise<{ result?: { separationId: number; originalId: number; separatedId: number }; refusal?: Refusal }> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  let separationId: number;
  let separatedId: number;
  try {
    await client.query('BEGIN');
    // The pairing key first, shared: a drain's batch and this write never overlap (`PAIRING_LOCK`).
    await holdPairingShared(client);
    const refuse = async (refusal: Refusal): Promise<{ refusal: Refusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };
    const locks = await lockPlaces(client, catalogue ? [catalogue.siteId, placeId] : [placeId]);
    if (!locks) return await refuse({ status: 404, error: 'Experience not found' });
    const { lock: original, mergedInto } = locks.get(placeId)!;
    if (mergedInto !== null) return await refuse({ status: 409, error: 'This place has been merged into another; separate it there' });
    const membershipIds = [membershipId, ...(catalogue?.also ?? [])];
    const found = await readSeparable(client, placeId, membershipIds);
    if (!found) return await refuse({ status: 404, error: 'Membership not found on this place' });
    if (catalogue && !(await catalogue.stillApart(client))) return await refuse(NO_LONGER_APART);
    const unfit = await claimOriginal(client, original, found);
    if (unfit) return await refuse(unfit);
    const identifier = identifierOf(found);
    // The value's keys, as every writer of an identifier takes them after the
    // place's row (ADR-0143 decision 3): a run about to create a place for it
    // waits, then finds the new place.
    if (identifier) await client.query('SELECT lock_place_identifiers($1, ARRAY[$2::text])', [identifier.scheme, identifier.value]);

    // The original keeps the pair it was first brought under, whichever
    // membership leaves (ADR-0143 decision 6: nothing reads it as a key, and
    // the pair's check reads a pair a live membership carries anywhere as in
    // order); the new place takes the membership's, or a name of its own.
    const separated = await insertSeparatedExperience(client, original, membershipId);
    // A place stands at a coordinate. Where neither the kind's source nor the
    // original gives one (a dispersed whole that shows no place yet), the new
    // place would have none.
    if (!separated) {
      return await refuse({
        status: 409,
        error: 'Neither this kind\'s source nor the place gives a point to stand at, so it cannot be a place of its own',
      });
    }
    separatedId = separated.id;
    const moved = await moveWhatIsItsOwn(client, original, separated, membershipIds, found.sources);
    // A part with no kind of its own left is named and placed for its line again;
    // one that still holds one is left alone (`followTheirRecords`).
    if (found.is_part) {
      await takeKindContentOff(client, original, separated, found.sources);
      await followTheirRecords(client, original, null);
    }
    await askRefusedAgain(client, original, separated, membershipIds);
    const verdictWritten = await writeRefers(client, original, separated, identifier, separatedBy);
    const inserted = await client.query<{ id: number }>(
      `INSERT INTO experience_separations (original_id, separated_id, membership_id, scheme, value, verdict_written, separated_by, moved)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '{}'::jsonb) RETURNING id`,
      [original.id, separated.id, membershipId, identifier?.scheme ?? null, identifier?.value ?? null, verdictWritten, separatedBy],
    );
    separationId = inserted.rows[0].id;
    const asked = await askSeparatedVisits(client, separationId, original.id);
    const record: SeparationRecord = {
      membership: membershipId, ...moved, visitQuestions: asked,
      ...(catalogue ? { also: [...catalogue.also], catalogue: 'other-place' as const } : {}),
    };
    await client.query('UPDATE experience_separations SET moved = $2 WHERE id = $1', [separationId, JSON.stringify(record)]);
    await logOnBoth(client, original, separated, { separationId, found, membershipId, identifier, verdictWritten, userId: separatedBy, regionId });
    if (catalogue && !(await catalogue.within(client, locks))) return await refuse(NO_LONGER_APART);
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
  return { result: { separationId, originalId: placeId, separatedId } };
}

/**
 * Undo a separation (ADR-0144 decision 5): the place it made is merged back
 * into the original, by the merge every other pair of places goes through
 * (ADR-0086), so the undo of that merge separates them again. The word the
 * separation wrote on the original is taken back, and the travellers'
 * questions it raised and nobody answered are withdrawn.
 */
export async function undoSeparation(
  separationId: number,
  userId: number,
  regionId: number | null = null,
): Promise<{ result?: { separationId: number; mergeId: number; originalId: number; separatedId: number }; refusal?: Refusal }> {
  const found = (await pool.query<{
    original_id: number; separated_id: number; undone_at: Date | null; scheme: string | null; value: string | null; verdict_written: boolean;
    sources: number[];
  }>(
    `SELECT s.original_id, s.separated_id, s.undone_at, s.scheme, s.value, s.verdict_written,
            ARRAY(SELECT m.source_id FROM ${MEMBERSHIPS} m WHERE m.id = ANY(${separatedRecordsSql('s')}) ORDER BY m.id) AS sources
       FROM experience_separations s WHERE s.id = $1`, [separationId],
  )).rows[0];
  if (!found) return { refusal: { status: 404, error: 'Separation not found' } };
  if (found.undone_at !== null) return { refusal: { status: 409, error: 'Already answered: this separation was undone' } };
  // A kind separated from a serial object goes back into it the one way a
  // serial object takes a place in (ADR-0218 decision 14): as the same group,
  // which `partsBarMerge` admits and a curator's merge it refuses. So does
  // the World Heritage membership of a site with listed parts, which makes
  // the original none again whatever its pin (`default_shape()`). An area or
  // a line with parts takes any other kind back as any place does (decision 13).
  const intoAWhole = (await pool.query<{ whole: boolean }>(
    `SELECT place_is_whole($1)
            OR (EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id IN ($1, $2) AND p.reason = 'component')
                AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m WHERE m.experience_id = $2 AND m.source_id = $3)) AS whole`,
    [found.original_id, found.separated_id, WORLD_HERITAGE_SOURCE_ID],
  )).rows[0].whole;
  // The bookkeeping rides in the merge's own transaction, under both places'
  // locks: a merge committed without it would leave a separation nobody can
  // finish undoing, since a second attempt finds the new place folded.
  const merged = await mergePlaces({
    survivorId: found.original_id, foldedId: found.separated_id, mergedBy: userId, reason: intoAWhole ? SAME_GROUP : 'curator', regionId,
    detail: { separationId },
    within: async (client, mergeId, locks) => {
      await returnSeparatedUnescoText(client, locks.survivor, locks.folded, separationId);
      await bringKindContentBack(client, locks.survivor, locks.folded, found.sources);
      if (found.verdict_written && found.scheme && found.value) {
        await client.query('SELECT lock_place_identifiers($1, ARRAY[$2::text])', [found.scheme, found.value]);
        await takeBackIdentifierVerdict(client, { experienceId: found.original_id, scheme: found.scheme, value: found.value });
      }
      await client.query(
        'UPDATE experience_separations SET undone_at = NOW(), undone_by = $2, merge_id = $3 WHERE id = $1 AND undone_at IS NULL',
        [separationId, userId, mergeId],
      );
      await dropSeparatedVisitQuestions(client, separationId);
      // What the original's own refusal answers is no question there.
      await clearAnsweredHeldPointers(client, locks.survivor);
    },
  });
  if (merged.refusal) return { refusal: merged.refusal };
  return { result: { separationId, mergeId: merged.result!.mergeId, originalId: found.original_id, separatedId: found.separated_id } };
}
