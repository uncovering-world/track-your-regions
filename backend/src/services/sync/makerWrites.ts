/**
 * What a run makes of a place's makers (#2651, ADR-0225 decisions 7 and 11):
 * who made it and in what role, read by the seven place kinds' runs from
 * Wikidata's `P170` and `P84` (`places/makers.ts`). Art Museums and UNESCO
 * read none, and leave the list alone.
 *
 * The run's view is written on its own membership every pass
 * (`source_records.reported_makers`, by the upsert). The list the place shows
 * is derived from what is accepted of its sources, by the order that decides
 * its name and picture (`shown_reading()`, ADR-0287, #3549): one source's list
 * whole, with its articles and its marks. So the run writes no list of its own,
 * and the gate is asked about the list the place would show with the reading
 * accepted (`asShown`), as one field, `makers`:
 *
 * - **A curator's claimed list is theirs**: a reading that would show other
 *   makers is filed as a conflict for the curator to take or leave
 *   (`accept-source`). The Thinker with Fonderie Hébrard as its founder rather
 *   than its maker is one. An article is the item's, and is the one thing the
 *   run writes over it: each maker the reading names by its item takes the
 *   reading's English article (#2712), under the curator's wording, role and
 *   mark (`withReadArticles`).
 * - **Under the gate**, on a place a reader sees, a reading that would show
 *   other makers is held for a curator and not accepted; anywhere else it is
 *   accepted. The first list on a place that shows none only fills in a blank,
 *   so it passes the gate and is filed as passed (`first-makers`), as a first
 *   subtitle and a first date do (ADR-0133, ADR-0217 decision 3): the Arc de
 *   Triomphe's four architects arrive on a card that named nobody. A change to
 *   a shown list, or its removal, stays held, and so does a first list a
 *   curator has already said no to (their standing refusal of that very list):
 *   the queue keeps not asking it. The second of a place's kinds then finds the
 *   list shown and asks nothing: the Statue of Liberty is in Public art and
 *   Monuments & memorials.
 * - **A building's creator whose part Wikidata does not state** leaves the
 *   list, or takes the role their trade gives, past the gate too
 *   (`unstated-maker`, #3376): nobody is asked whether Suzuki Shōnen, a painter
 *   of the Meiji period, made the 14th-century Tenryū-ji. Nothing else of the
 *   list may move with it.
 * - **An unchanged set is no change**: a reading naming the same makers in
 *   the same roles (`sameMakers`) asks nothing and is accepted in the order
 *   accepted before (`makers_in_kept_order()`), since the live service answers
 *   in no fixed one. A name Wikidata re-worded for the same item, and an
 *   item's English article that arrived, moved or went (#2712), so reach the
 *   card unasked.
 * - **How sure a name is asks no curator** (ADR-0320): where the same makers
 *   would be shown under other marks, the change is accepted and filed, as
 *   passed (`maker-attribution`), since the card then says something else. A
 *   claimed list keeps the curator's marks, and a list of other makers carries
 *   its own marks to the curator who is asked about it.
 */

import type { PoolClient } from 'pg';
import { foldLabel } from '@tyr/shared/labels';
import { MAKERS_FIELD, makersOf, type Maker } from '@tyr/shared/makers';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { writeMakers } from '../../db/makerWriter.js';
import type { RefusedValues } from './changeSet.js';
import { fileChange, gateVerdict, nothingFiled, type FiledChanges } from './gate.js';
import { PUBLIC_ART_SOURCES } from './passes.js';

/** What the gate needs to know of the run and the place. */
export interface MakerGate {
  sourceId: number;
  /** The gate holds the place's rewrites for a curator (`was_held`, `experienceUpsert.ts`). */
  held: boolean;
  /** The place's claims (`experiences.curated_fields`). */
  claimed: readonly string[];
  /** The values a curator said no to, by the change set's field. */
  refused?: RefusedValues | null;
}

/** What the gate filed of the list, and what the run writes over a claimed one. */
export interface MakerDecision extends FiledChanges {
  /** The claimed list with the reading's articles, or null where the run writes none. */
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

/** Whether a curator said no to this very list, as a set. */
export const refusedMakers = (refused: RefusedValues | null | undefined, makers: readonly Maker[]): boolean =>
  refused != null && Object.hasOwn(refused, MAKERS_FIELD) && sameMakers(makersOf(refused[MAKERS_FIELD]) ?? [], makers);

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

/** The list `would`, of the same makers as `stored`, in the stored order. */
const inStoredOrder = (stored: readonly Maker[], would: readonly Maker[]): Maker[] =>
  stored.map((maker) => would.find((other) => makerKey(other) === makerKey(maker)) ?? maker);

/**
 * The stored list as it stands, wording, roles and marks included, with each maker
 * the reading names by its item carrying the article the reading gives it. An
 * article is the item's and no claim about the place, so it reaches a list a
 * curator claimed as well, and a maker a curator gave another role (Eiffel as
 * the Statue of Liberty's engineer).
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

/** The list to write where an article of it moved, or null. */
const movedArticles = (next: Maker[], stored: readonly Maker[]): Maker[] | null =>
  (next.some((maker, i) => maker.article !== stored[i].article) ? next : null);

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
 * The gate over one place's makers: what the run files of the list the place
 * `would` show with its `reading` accepted, over the `stored` one, read under
 * the place's lock. A list held stays off the place, since the run does not
 * accept it (`acceptedOnRun`). Pure.
 */
export function decideMakers(stored: readonly Maker[], would: readonly Maker[], reading: readonly Maker[], gate: MakerGate): MakerDecision {
  const claimed = gate.claimed.includes(MAKERS_FIELD);
  const decision: MakerDecision = { write: claimed ? movedArticles(withReadArticles(stored, reading), stored) : null, ...nothingFiled() };
  if (sameMakers(stored, would)) {
    const next = inStoredOrder(stored, would);
    if (!claimed && marksMoved(next, stored)) {
      fileChange(decision, 'passed', { field: MAKERS_FIELD, old: shown(stored), new: shown(next), significance: 'minor' }, 'maker-attribution');
    }
    return decision;
  }
  const pass = gate.held && !refusedMakers(gate.refused, would) ? passOfList(stored, would, gate.sourceId) : null;
  fileChange(decision, gateVerdict({ claimed, held: gate.held, pass }),
    { field: MAKERS_FIELD, old: shown(stored), new: shown(would), significance: 'minor' }, pass);
  return decision;
}

/** The list a run read, and the one the place would show with it accepted; both absent from a run that reads none. */
export interface MakersRead {
  reading: readonly Maker[] | undefined;
  would: readonly Maker[] | undefined;
}

/**
 * The gate over the makers a run read, against the place as the run found it
 * (`storedPlaceSql`), or none where it is new: what the run and its preview
 * file. Nothing where the run reads no makers.
 */
export function decideRunMakers(
  stored: Record<string, unknown> | null, { reading, would }: MakersRead, gate: Pick<MakerGate, 'sourceId' | 'held'>,
): MakerDecision | undefined {
  if (reading === undefined || would === undefined) return undefined;
  return decideMakers(makersOf(stored?.makers) ?? [], would, reading, {
    ...gate, claimed: (stored?.curated_fields as string[] | null | undefined) ?? [],
    refused: stored?.refused as RefusedValues | null | undefined,
  });
}

/** What the run files of the makers it read (`decideRunMakers`), a claimed list's articles written under the lock. */
export async function writeRunMakers(
  client: PoolClient, lock: LockedExperience | null, stored: Record<string, unknown> | null, read: MakersRead,
  gate: Pick<MakerGate, 'sourceId' | 'held'>,
): Promise<MakerDecision | undefined> {
  const decision = decideRunMakers(stored, read, gate);
  if (lock && decision?.write) await writeMakers(client, lock, decision.write);
  return decision;
}

/** The run's view of the makers as its membership stores it: none from a run that reads none. */
export const reportedMakers = (reading: readonly Maker[] | undefined): string | null =>
  (reading === undefined ? null : JSON.stringify(reading));

/**
 * Whether a curator's standing answer (`answered`, a jsonb value) is about
 * the value a field row proposes (`proposed`, possibly SQL NULL), an SQL
 * expression. By value, as every answer is matched, and the makers as a set
 * (`maker_keys()`, `sameMakers`): the live service answers a list in no fixed
 * order, and a curator who kept The Thinker's foundry as *Cast by* against the run's
 * reading is not asked again when the same reading comes in another order.
 * COALESCE because a proposal can carry no value at all, which the answer
 * stores as a jsonb null.
 */
export function answeredValueSql(field: string, answered: string, proposed: string): string {
  const value = `COALESCE(${proposed}, 'null'::jsonb)`;
  return `(CASE WHEN ${field} = '${MAKERS_FIELD}' THEN maker_keys(${answered}) IS NOT DISTINCT FROM maker_keys(${value})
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
 * list the proposal names with its marks, or none where it names none. The
 * caller then accepts it of the record (`acceptReadings`), as it does a column.
 * Answers the list written.
 */
export async function writeTakenMakers(client: PoolClient, lock: LockedExperience, proposed: unknown): Promise<Maker[]> {
  const makers = makersOf(proposed) ?? [];
  await writeMakers(client, lock, makers);
  return makers;
}
