/**
 * What a run writes of a place's makers (#2651, ADR-0225 decisions 7 and 11):
 * who made it and in what role, read by the seven place kinds' runs from
 * Wikidata's `P170` and `P84` (`places/makers.ts`) and written as rows through
 * `db/makerWriter.ts`. Art Museums and UNESCO read none, and leave the list
 * alone.
 *
 * The run's view is written on its own membership every pass
 * (`source_records.reported_makers`, by the upsert), whatever the place keeps.
 * The place's list is decided as one field, `makers`:
 *
 * - **A curator's claimed list is theirs**: the run writes nothing over it but
 *   an article, and a reading naming other makers is filed as a conflict for
 *   the curator to take or leave (`accept-source`). The Thinker with Fonderie
 *   Hébrard as its founder rather than its maker is one.
 * - **Two sources that read the list differently leave it as it stands**
 *   (#1246): while another admitted source's standing view names other makers,
 *   the place keeps what it holds, and nothing is proposed.
 * - **An article is the item's**, in both cases too: each stored maker the
 *   reading names by its item takes the reading's English article (#2712),
 *   under the stored wording and role (`withReadArticles`).
 * - **Under the gate**, on a place a reader sees, a reading naming other
 *   makers than the place shows is held for a curator and not written;
 *   anywhere else it is written. The first list on a place that shows none
 *   only fills in a blank, so it is written past the gate and filed as passed
 *   (`first-makers`), as a first subtitle and a first date are (ADR-0133,
 *   ADR-0217 decision 3): the Arc de Triomphe's four architects arrive on a
 *   card that named nobody. A change to a shown list, or its removal, stays
 *   held, and so does a first list a curator has already said no to (their
 *   standing refusal of that very list): the queue keeps not asking it. The second of a place's kinds then finds the list written and asks
 *   nothing: the Statue of Liberty is in Public art and Monuments & memorials.
 * - **A building's creator whose part Wikidata does not state** leaves the
 *   list, or takes the role their trade gives, past the gate too
 *   (`unstated-maker`, #3376): nobody is asked whether Suzuki Shōnen, a painter
 *   of the Meiji period, made the 14th-century Tenryū-ji. Nothing else of the
 *   list may move with it.
 * - **An unchanged set is no change**: a reading naming the same makers in
 *   the same roles (`sameMakers`) asks nothing and leaves the list in its
 *   stored order, since the live service answers in no fixed one. A name
 *   Wikidata re-worded for the same item is written in its row, held or not,
 *   so a label fixed there does not keep its typo on the card, and so is an
 *   item's English article that arrived, moved or went (#2712): it is the
 *   item's, not a claim about the place. A reading in another order with the
 *   same names writes nothing.
 * - **How sure a name is asks no curator** (ADR-0320): where the same makers
 *   are read and no curator claimed the list, the run marks the ones Wikidata
 *   holds by attribution, and takes the mark off the ones it does not. The
 *   card then says something else, so the change is filed, as passed
 *   (`maker-attribution`). A claimed list keeps the curator's marks, and a list
 *   of other makers carries its own marks to the curator who is asked about it.
 */

import type { PoolClient } from 'pg';
import { foldLabel } from '@tyr/shared/labels';
import { MAKERS_FIELD, makersOf, type Maker } from '@tyr/shared/makers';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { placeMakers, writeMakers } from '../../db/makerWriter.js';
import { MEMBERSHIPS, membershipAdmittedSql } from '../../db/membership.js';
import { viewStandsSql } from '../../db/sourceViews.js';
import type { ChangeSetResult } from './changeSet.js';
import { fileChange, gateVerdict, nothingFiled, withFiled, writes, type FiledChanges } from './gate.js';
import { PUBLIC_ART_SOURCES } from './passes.js';

/** What the gate needs to know of the run and the place. */
export interface MakerGate {
  sourceId: number;
  /** The gate holds the place's rewrites for a curator (`was_held`, `experienceUpsert.ts`). */
  held: boolean;
  /** The place's claims (`experiences.curated_fields`). */
  claimed: readonly string[];
  /** Another admitted source's standing view names other makers than this run read. */
  contradicted: boolean;
  /** A curator's standing answer refused this very list (`experience_held_decisions`), matched as a set. */
  refused: boolean;
}

/** What the gate filed of the list, and what of it the run writes. */
export interface MakerDecision extends FiledChanges {
  /** The list the run writes, or null where it writes none. */
  write: Maker[] | null;
}

/** One maker as the comparison names it: its item, or its folded name where it has none, in its role. */
const makerKey = (maker: Maker): string => [maker.role, maker.item ?? 'name', maker.item ? '' : foldLabel(maker.label)].join(':');

/**
 * Whether two lists name the same makers in the same roles, whatever their
 * order and however their names are spelled: a name Wikidata re-words asks
 * nobody anything, and so does how sure a name is (ADR-0320).
 */
export function sameMakers(a: readonly Maker[], b: readonly Maker[]): boolean {
  const left = new Set(a.map(makerKey));
  const right = new Set(b.map(makerKey));
  return left.size === right.size && [...left].every((key) => right.has(key));
}

/**
 * Whether a building's reading differs from the stored list only in its
 * creators (#3376): each is gone, or stands under the role their trade gives.
 */
function onlyCreatorsMoved(stored: readonly Maker[], reading: readonly Maker[]): boolean {
  const creators = new Set(stored.flatMap((maker) => (maker.role === 'creator' && maker.item ? [maker.item] : [])));
  const kept = new Set(stored.filter((maker) => maker.role !== 'creator').map(makerKey));
  const read = new Set(reading.map(makerKey));
  return [...kept].every((key) => read.has(key))
    && reading.every((maker) => kept.has(makerKey(maker)) || (maker.role !== 'creator' && maker.item !== undefined && creators.has(maker.item)));
}

const shown = (makers: readonly Maker[]): Maker[] | null => (makers.length > 0 ? [...makers] : null);

/**
 * The stored list, each maker the reading names by its item under the label,
 * the article and the mark the reading gives it, in the stored order: a name
 * Wikidata corrected arrives in the row it was in, and so does Bernini's
 * article.
 */
function withReadLabels(stored: readonly Maker[], reading: readonly Maker[]): Maker[] {
  return stored.map((maker) => {
    const read = maker.item ? reading.find((other) => other.item === maker.item && other.role === maker.role) : undefined;
    if (!read) return maker;
    return {
      item: read.item, label: read.label, role: maker.role,
      ...(read.article ? { article: read.article } : {}), ...(read.attributed ? { attributed: true } : {}),
    };
  });
}

/**
 * The stored list as it stands, wording, roles and marks included, with each maker
 * the reading names by its item carrying the article the reading gives it. An
 * article is the item's and no claim about the place, so it reaches a list a
 * curator claimed, or one another source contradicts, as well, and a maker a
 * curator gave another role (Eiffel as the Statue of Liberty's engineer).
 */
function withReadArticles(stored: readonly Maker[], reading: readonly Maker[]): Maker[] {
  return stored.map((maker) => {
    const read = maker.item ? reading.find((other) => other.item === maker.item) : undefined;
    if (!read) return maker;
    const { item, label, role, attributed } = maker;
    return { item, label, role, ...(read.article ? { article: read.article } : {}), ...(attributed ? { attributed } : {}) };
  });
}

/** Whether another maker is held by attribution than in the stored list, of the same makers in the same order. */
const marksMoved = (next: readonly Maker[], stored: readonly Maker[]): boolean =>
  next.some((maker, i) => maker.attributed !== stored[i].attributed);

/** The list to write where it differs from the stored one in any row, or null. */
const changedRows = (next: Maker[], stored: readonly Maker[]): Maker[] | null =>
  (next.some((maker, i) => maker.label !== stored[i].label || maker.article !== stored[i].article) || marksMoved(next, stored) ? next : null);

/**
 * Why a list passes the gate, or null where a curator is asked: a first list
 * only fills in a blank, and a building's creator whose part Wikidata does not
 * state was never a fact of it.
 */
function passOfList(stored: readonly Maker[], reading: readonly Maker[], sourceId: number): 'first-makers' | 'unstated-maker' | null {
  if (stored.length === 0) return 'first-makers';
  return !PUBLIC_ART_SOURCES.includes(sourceId) && onlyCreatorsMoved(stored, reading) ? 'unstated-maker' : null;
}

/**
 * The gate over one place's makers: what the run writes, holds and files as a
 * conflict. `stored` is what the place holds, read under its lock. Pure.
 */
export function decideMakers(stored: readonly Maker[], reading: readonly Maker[], gate: MakerGate): MakerDecision {
  const decision: MakerDecision = { write: null, ...nothingFiled() };
  const claimed = gate.claimed.includes(MAKERS_FIELD);
  const same = sameMakers(stored, reading);
  // An unchanged set is no change: the order stored stays put, and only a re-worded name, a moved article or a mark is written.
  const refreshed = same && !claimed && !gate.contradicted ? withReadLabels(stored, reading) : withReadArticles(stored, reading);
  if (same || claimed || gate.contradicted) decision.write = changedRows(refreshed, stored);
  if (same && marksMoved(refreshed, stored)) {
    fileChange(decision, 'passed', { field: MAKERS_FIELD, old: shown(stored), new: shown(refreshed), significance: 'minor' }, 'maker-attribution');
  }
  if (same || (gate.contradicted && !claimed)) return decision;
  const pass = gate.held && !gate.refused ? passOfList(stored, reading, gate.sourceId) : null;
  const verdict = gateVerdict({ claimed, held: gate.held, pass });
  fileChange(decision, verdict, { field: MAKERS_FIELD, old: shown(stored), new: shown(reading), significance: 'minor' }, pass);
  if (writes(verdict)) decision.write = [...reading];
  return decision;
}

/**
 * Whether another admitted source's standing view of the place names other
 * makers than `reading` (#1246). A view of a source that reads none is null and
 * says nothing; a refused membership is no source of the place (#2212).
 */
async function otherViewDiffers(
  query: Pick<PoolClient, 'query'>, placeId: number, sourceId: number, reading: readonly Maker[],
): Promise<boolean> {
  const { rows } = await query.query<{ reported_makers: unknown }>(
    `SELECT m.reported_makers FROM ${MEMBERSHIPS} m
      WHERE m.experience_id = $1 AND m.source_id <> $2 AND m.kind_id IS NOT NULL AND m.reported_makers IS NOT NULL
        AND ${viewStandsSql('m')} AND ${membershipAdmittedSql('m')}`,
    [placeId, sourceId],
  );
  return rows.some((row) => !sameMakers(makersOf(row.reported_makers) ?? [], reading));
}

/**
 * Whether a curator's standing answer to the place's held makers refused this
 * very list, by the set (`answeredValueSql`). Asked only of a list that would
 * otherwise pass the gate (`passOfList`), which a refusal still stops.
 */
async function refusedBefore(query: Pick<PoolClient, 'query'>, placeId: number, reading: readonly Maker[]): Promise<boolean> {
  const { rows } = await query.query(
    `SELECT 1 FROM experience_held_decisions d
      WHERE d.experience_id = $1 AND d.record_id IS NULL AND d.treasure_id IS NULL
        AND d.field = $2 AND d.answer = 'refused' AND ${answeredValueSql('d.field', 'd.value', '$3::jsonb')}
      LIMIT 1`,
    [placeId, MAKERS_FIELD, JSON.stringify(reading)],
  );
  return rows.length > 0;
}

/** The run's gate over a place's makers, its contradiction asked of the views stored beside its own. */
async function gateOf(
  query: Pick<PoolClient, 'query'>, placeId: number, stored: readonly Maker[], reading: readonly Maker[],
  gate: Omit<MakerGate, 'contradicted' | 'refused'>,
): Promise<MakerGate> {
  const wouldPass = gate.held && !sameMakers(stored, reading) && passOfList(stored, reading, gate.sourceId) !== null;
  return {
    ...gate,
    contradicted: await otherViewDiffers(query, placeId, gate.sourceId, reading),
    refused: wouldPass && await refusedBefore(query, placeId, reading),
  };
}

/**
 * Write what the gate lets through of a place's makers, under the place's
 * lock. Answers the decision, whose changes the caller files on the run's
 * change set.
 */
async function writeRunMakers(
  client: PoolClient, lock: LockedExperience, reading: readonly Maker[], gate: Omit<MakerGate, 'contradicted' | 'refused'>,
): Promise<MakerDecision> {
  const stored = await placeMakers(client, lock.id);
  const decision = decideMakers(stored, reading, await gateOf(client, lock.id, stored, reading, gate));
  if (decision.write) await writeMakers(client, lock, decision.write);
  return decision;
}

/** The place an upsert wrote, as its statement answers it. */
export interface UpsertedPlace {
  id: number;
  curated_fields: string[] | null;
}

/**
 * The place's makers through the gate where the run read them, under the lock
 * the upsert holds (taken here where it holds none), after its own view is
 * written. Nothing where the run reads no makers.
 */
export async function writeUpsertMakers(
  client: PoolClient, locked: LockedExperience | null, place: UpsertedPlace, reading: readonly Maker[] | undefined,
  gate: Pick<MakerGate, 'sourceId' | 'held'>,
): Promise<MakerDecision | undefined> {
  if (reading === undefined) return undefined;
  const lock = locked ?? (await lockExperience(client, place.id))?.lock;
  if (!lock) throw new Error(`Place ${place.id} is not where its upsert wrote it`);
  return writeRunMakers(client, lock, reading, { ...gate, claimed: place.curated_fields ?? [] });
}

/** The run's view of the makers as its membership stores it: none from a run that reads none. */
export const reportedMakers = (reading: readonly Maker[] | undefined): string | null =>
  (reading === undefined ? null : JSON.stringify(reading));

/**
 * The change set with what the run would write and hold of a place's makers,
 * unwritten: a preview's. `placeId` is null for a place the run would create,
 * which holds none.
 */
export async function previewMakers(
  query: Pick<PoolClient, 'query'>, placeId: number | null, changeSet: ChangeSetResult,
  reading: readonly Maker[] | undefined, gate: Omit<MakerGate, 'contradicted' | 'refused'>,
): Promise<ChangeSetResult> {
  if (!reading) return changeSet;
  if (placeId === null) return withFiled(changeSet, decideMakers([], reading, { ...gate, contradicted: false, refused: false }));
  const stored = await placeMakers(query, placeId);
  return withFiled(changeSet, decideMakers(stored, reading, await gateOf(query, placeId, stored, reading, gate)));
}

/**
 * A list of makers as the queue compares it, an SQL expression: the sorted
 * keys `role:item`, or `role:name:<label>` for a maker with no item, so two
 * lists naming the same makers in the same roles in another order are one.
 * A run's reading always names items (`places/makers.ts` keeps none
 * without), so the label stands in only for a list a curator typed.
 */
const makerKeysSql = (value: string): string => `(SELECT array_agg(k ORDER BY k) FROM (
    SELECT (x->>'role') || ':' || COALESCE(x->>'item', 'name:' || lower(x->>'label')) AS k
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${value}) = 'array' THEN ${value} ELSE '[]'::jsonb END) x) keys)`;

/**
 * Whether a curator's standing answer (`answered`, a jsonb value) is about
 * the value a field row proposes (`proposed`, possibly SQL NULL), an SQL
 * expression. By value, as every answer is matched, and the makers as a set
 * (`sameMakers`): the live service answers a list in no fixed order, and a
 * curator who kept The Thinker's foundry as *Cast by* against the run's
 * reading is not asked again when the same reading comes in another order.
 * COALESCE because a proposal can carry no value at all, which the answer
 * stores as a jsonb null.
 */
export function answeredValueSql(field: string, answered: string, proposed: string): string {
  const value = `COALESCE(${proposed}, 'null'::jsonb)`;
  return `(CASE WHEN ${field} = '${MAKERS_FIELD}' THEN ${makerKeysSql(answered)} IS NOT DISTINCT FROM ${makerKeysSql(value)}
               ELSE ${answered} = ${value} END)`;
}

/** Whether a change record's field is the place's makers. */
export const isMakersField = (field: string): boolean => field === MAKERS_FIELD;

/** Publish a held list of makers, where the publish takes one (`HeldFieldWrites.makers`). */
export async function publishMakers(client: PoolClient, lock: LockedExperience, held: { value: unknown } | undefined): Promise<void> {
  if (held) await writeTakenMakers(client, lock, held.value);
}

/**
 * Write the makers a curator took from a run (the publish of a held list and
 * the accept of the source's against a claim), under the place's lock: the
 * list the proposal names, or none where it names none. Answers the list
 * written.
 */
export async function writeTakenMakers(client: PoolClient, lock: LockedExperience, proposed: unknown): Promise<Maker[]> {
  const makers = makersOf(proposed) ?? [];
  await writeMakers(client, lock, makers);
  return makers;
}
