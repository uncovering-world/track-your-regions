/**
 * The held-proposal half of publishing, one level down: the fields of an
 * object's parts a gated run recorded rather than wrote (ADR-0037).
 *
 * `publishHeldFields.ts` answers "which columns does publishing assign from
 * the run's field rows" for the object itself. This answers the same question for
 * the entries of `contents.<kind>.changed[]` — a place's name, a work's
 * attribution, picture and credit — and adds the two things a part needs that
 * the object does not: the row has to be *found*, since the record names a
 * part and never identifies it (`partRecord.ts` is the one rule, shared with
 * the card), and a part the record names that no row answers to any more — or
 * that more than one row answers to and nothing tells apart — is reported rather than
 * refused, because 409ing over a place the source has since withdrawn would
 * leave a card no answer can clear.
 *
 * Two phases, and the split is the same as the object's. `planHeldPartWrites`
 * resolves and locks the rows and decides what each write would be — reads
 * only, so the caller can still refuse the whole call over an unwritable field
 * or a stale pointer with nothing to roll back but locks. `applyHeldPartWrites`
 * runs the statements the plan produced. Both take the client inside the
 * caller's transaction, under the object lock it already holds; the part row
 * is locked after it, which is `OBJECT_LOCK`'s order (`db/locks.ts`).
 */

import type { PoolClient } from 'pg';
import { recordedLocationSql, recordedTreasureSql } from './partRecord.js';
import { pointOfComponentSql } from '../../db/placePoints.js';
import { tidyLabel } from '@tyr/shared/labels';
import { heldRowKey, tidyNameValue, type HeldAnswer, type HeldRowRef } from './heldDecisions.js';
import { namedRowReached, selectedFilter, type HeldSelection } from './heldSelection.js';
import type { ContentKind, ContentsByKind, ContentItemChange } from '../../services/sync/types.js';
// The part a publish wrote to and the part it could not reach are the response's
// own shapes, and the audit row records the same ones (ADR-0066).
import type { AppliedPart, PartNotFound } from '../../api/responses/curation.js';
import { isHeldPointField, writeHeldPointFields, HELD_POINT_FIELDS, type HeldPointField } from './experienceLocationWriter.js';
import { HELD_WORK_FIELDS, isHeldWorkField, writeHeldWorkFields, type HeldWorkField } from './workWriter.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { LINK_PERIODS_FIELD } from '@tyr/shared/lifetime';
import { linkPeriodsOfValue, writeLinkPeriods, type LinkPeriod } from '../../db/linkPeriodsWriter.js';

/**
 * One write the plan will make, with the part it is about: a point's held
 * fields or a work's, as data. Each goes through its writer under the
 * object's token (`experienceLocationWriter.ts`, `workWriter.ts`). Empty where
 * every held field was claimed since.
 */
interface PlannedWrite {
  part: AppliedPart;
  point?: { id: number; fields: Array<{ field: HeldPointField; value: unknown }> };
  work?: { id: number; fields: Array<{ field: HeldWorkField; value: unknown }> };
  /** A work's time at the place (#2622): the periods the card showed, written onto the link as the proposing source's. */
  link?: { id: number; sourceId: number; periods: LinkPeriod[] };
}

export interface HeldPartPlan {
  writes: PlannedWrite[];
  notFound: PartNotFound[];
  /** Held part fields this writer cannot produce, named with their part. Any at all refuses the call. */
  unwritable: string[];
  /**
   * Whether the record holds anything unanswered on a part at all, found or not
   * — the staleness check's question, which has to be asked of the proposal
   * rather than of the writes, or a proposal whose every part has since been
   * withdrawn would be published under a pointer nobody checked.
   */
  heldAny: boolean;
  /**
   * What this call writes, as the answer record names it (#722) — so a card that
   * keeps its pointer stops offering an attribution it has already applied.
   */
  written: Array<{ row: HeldRowRef; value: unknown }>;
  /** Open part rows this call does not answer. They are what keeps the pointer. */
  leftOpen: HeldRowRef[];
  /** Part rows the caller named that carry no open held proposal. Any at all refuses the call. */
  unmatched: string[];
}

/** The columns publishing may write on each kind of part, per its `curated_fields` vocabulary. */
const WRITABLE: Record<ContentKind, ReadonlySet<string>> = {
  // `location` is deliberately absent: a held coordinate cannot occur — a kept
  // row is within ten metres of the source's point, and a claimed one is the
  // claim's to refuse — so a record carrying one is a shape this code has never
  // seen, and refusing it is the safety net the object's own writer has.
  locations: HELD_POINT_FIELDS,
  // A work's own columns, and its time at this place, which is the link's (#2622).
  treasures: new Set([...HELD_WORK_FIELDS, LINK_PERIODS_FIELD]),
};

/** The claim a field answers to: the credit is the picture's, as `accept-source` releases them together. */
function claimKeyOf(field: string): string {
  return field === 'metadata.imageCredit' ? 'image_url' : field;
}

/** What the record calls the part, for a person: the name, or the source's handle where it has none. */
function labelOf(entry: ContentItemChange): string {
  return entry.item.name ?? entry.item.ref ?? 'an unnamed part';
}

/** How the answer record names one field of one part. */
function partRow(kind: ContentKind, entry: ContentItemChange, field: string): HeldRowRef {
  return { kind, ref: entry.item.ref, name: entry.item.name, field };
}

/**
 * The entries of one kind that carry a held field nobody has answered, with only
 * those fields.
 *
 * Answered rows are dropped here rather than filtered downstream so that every
 * count this plan reports — what is open, what the staleness check has to be
 * about, what a not-found part is holding — is taken from the same list the
 * card's own query builds (#722).
 */
function heldEntries(
  contents: ContentsByKind | null, kind: ContentKind, answered: ReadonlyMap<string, HeldAnswer>,
): ContentItemChange[] {
  return (contents?.[kind]?.changed ?? [])
    .map(entry => ({
      ...entry,
      fields: entry.fields.filter(field => field.held
        && !answered.has(heldRowKey(partRow(kind, entry, field.field)))),
    }))
    .filter(entry => entry.fields.length > 0);
}

/**
 * The stored row a record entry names, locked for the write, or the reason
 * there is none to write to.
 *
 * Locked here and not merely read: the value is written by id in the next
 * phase, and a claim landing on the part between the read and the write would
 * otherwise be overwritten — the same window `correctPlace` closes by locking
 * the place it corrects. `FOR UPDATE OF el` for a place, because the row comes
 * through a subquery that reads window functions and a locking clause
 * reaching it is refused. A place the rule cannot tell from its sibling is
 * returned by that rule with `identified` false (#833) and is `ambiguous`
 * here — the row is held for the rest of the transaction, which writes
 * nothing to it, rather than looked up twice to avoid a lock on a refusal.
 */
async function lockPart(
  client: PoolClient, experienceId: number, kind: ContentKind, entry: ContentItemChange,
): Promise<{ id: number; curated_fields: string[] } | PartNotFound['reason']> {
  const found = kind === 'locations'
    ? await client.query(
      `${recordedLocationSql({ experienceId: '$1', ref: '$2', name: '$3' })} FOR UPDATE OF el`,
      [experienceId, entry.item.ref, entry.item.name],
    )
    : await client.query(
      `${recordedTreasureSql({ experienceId: '$1', ref: '$2' })} FOR UPDATE`,
      [experienceId, entry.item.ref],
    );
  const row = found.rows[0] as
    { id: number; curated_fields: string[] | null; identified?: boolean } | undefined;
  if (!row) return 'withdrawn';
  if (kind === 'locations' && row.identified !== true) return 'ambiguous';
  if (kind === 'locations') {
    // A held name is written on the point, the run's record of what the list
    // calls the component, so only the point's own claim on it counts; a
    // curator's name for the part is a claim on the part's row, which the part
    // keeps however the point is renamed (`followTheirPoints`). The rest is
    // claimed on the part's own row (ADR-0156 decision 3), which the site's lock
    // this transaction holds guards for every writer of it.
    const part = await client.query<{ claims: string[] | null; own_claims: string[] }>(
      `SELECT CASE WHEN ${pointOfComponentSql('el')} THEN part.curated_fields END AS claims, el.curated_fields AS own_claims
         FROM experience_locations el JOIN experiences part ON part.id = el.experience_id
        WHERE el.id = $1`,
      [row.id],
    );
    const found = part.rows[0];
    if (found?.claims == null) {
      // A point that is no part's keeps its own claims: its name and its
      // coordinate, since it holds no picture or text of its own (#2117).
      return { id: row.id, curated_fields: found?.own_claims ?? [] };
    }
    const pointClaims = (row.curated_fields ?? []).filter(claim => claim === 'name');
    return { id: row.id, curated_fields: [...pointClaims, ...found.claims.filter(claim => claim !== 'name')] };
  }
  return { id: row.id, curated_fields: row.curated_fields ?? [] };
}

/**
 * The write of the held fields of one part, or null where every one of them was
 * claimed since — nothing to write, and the part is reported with its skipped
 * fields so the curator sees why.
 */
function writeFor(
  kind: ContentKind, rowId: number, writable: ContentItemChange['fields'],
): Pick<PlannedWrite, 'point' | 'work'> | null {
  if (writable.length === 0) return null;

  if (kind === 'locations') {
    // A name tidied at the write (#835): a rename recorded before the writers
    // tidied carries the run of spaces the run saw, and publishing it verbatim
    // would put back into the column what migration 047 took out. The picture,
    // its credit and the description are values as recorded (#1270).
    return {
      point: {
        id: rowId,
        fields: writable.flatMap(field => (isHeldPointField(field.field)
          ? [{
            field: field.field,
            value: field.field === 'name' && typeof field.new === 'string' ? tidyLabel(field.new) : field.new ?? null,
          }]
          : [])),
      },
    };
  }

  // A title and the makers as a person would type them (`tidyNameValue`,
  // #835), for the reason the point's name above is: a record written by a
  // backend that did not tidy must not put a run of spaces back into the
  // columns migration 047 cleaned. The credit is a value like the rest; the
  // writer turns the list into assignments (`writeHeldWorkFields`).
  return {
    work: {
      id: rowId,
      // Every field here passed `WRITABLE`, which is the writer's own list; the
      // guard is what tells the compiler so.
      fields: writable.flatMap(field => (isHeldWorkField(field.field)
        ? [{
          field: field.field,
          value: field.field === 'metadata.imageCredit' ? field.new ?? null : tidyNameValue(field.field, field.new ?? null),
        }]
        : [])),
    },
  };
}

/**
 * Split one part's held fields into what this call answers and what it leaves.
 *
 * Done before anything is looked up: a part none of whose fields this call names
 * is not a part it should lock, refuse over, or report.
 */
function splitBySelection(
  kind: ContentKind, entry: ContentItemChange, names: (row: HeldRowRef) => boolean,
): { selected: ContentItemChange['fields']; leftOpen: HeldRowRef[] } {
  const selected = entry.fields.filter(field => names(partRow(kind, entry, field.field)));
  const leftOpen = entry.fields
    .filter(field => !selected.includes(field))
    .map(field => partRow(kind, entry, field.field));
  return { selected, leftOpen };
}

/** What this call comes to for one part it answers: a write, a miss, or a refusal. */
interface PartPlan {
  write?: PlannedWrite;
  written?: Array<{ row: HeldRowRef; value: unknown }>;
  notFound?: PartNotFound;
  unwritable?: string[];
  /**
   * Rows this call named and could not answer, which stay open. An ambiguous
   * part's (#833): the outcome line sends the curator back to the card for a
   * look at the siblings, and a call that counted the part as answered would
   * clear the pointer and take that card away. A withdrawn part's are not
   * here — that is the case ADR-0037 clears deliberately, a card no answer
   * could ever clear.
   */
  leftOpen?: HeldRowRef[];
}

/**
 * Resolve one part the call answers, lock it, and decide its write.
 *
 * Unwritable first, before any row is looked for: a field this writer cannot
 * produce refuses the whole call, and a lock taken for a call about to be
 * refused is a lock for nothing.
 */
async function planOnePart(
  client: PoolClient,
  experienceId: number,
  kind: ContentKind,
  entry: ContentItemChange,
  selected: ContentItemChange['fields'],
  proposingSourceId: number | null,
): Promise<PartPlan> {
  const name = labelOf(entry);
  const unwritable = selected.filter(field => !WRITABLE[kind].has(field.field));
  if (unwritable.length > 0) {
    return { unwritable: unwritable.map(field => `${field.field} of ${name}`) };
  }

  const answering = { ...entry, fields: selected };
  const row = await lockPart(client, experienceId, kind, answering);
  if (typeof row === 'string') {
    return {
      notFound: { kind, name, reason: row },
      ...(row === 'ambiguous'
        ? { leftOpen: selected.map(field => partRow(kind, entry, field.field)) }
        : {}),
    };
  }

  // A claim made since the run is an answer someone already gave about whose
  // value this is; publishing answers a different question, so a claimed field
  // is skipped rather than a reason to refuse.
  const claimed = selected.filter(field => row.curated_fields.includes(claimKeyOf(field.field)));
  const writable = selected.filter(field => !claimed.includes(field));
  const part: AppliedPart = {
    kind, name,
    fields: writable.map(field => field.field),
    claimedFieldsSkipped: claimed.map(field => field.field),
  };
  const write = writeFor(kind, row.id, writable);
  const periods = writable.find(field => field.field === LINK_PERIODS_FIELD);
  const link = kind === 'treasures' && periods
    ? await linkOf(client, experienceId, row.id, proposingSourceId, linkPeriodsOfValue(periods.new))
    : undefined;
  if (link === null) return { notFound: { kind, name, reason: 'withdrawn' } };
  return {
    write: { part, point: write?.point, work: write?.work, link },
    written: writable.map(field => ({ row: partRow(kind, entry, field.field), value: field.new })),
  };
}

/**
 * The link a held time of a work is written onto, locked, with the source
 * whose view it writes: the run's that proposed it. Null where the place no
 * longer links the work, or no run is named.
 */
async function linkOf(
  client: PoolClient, experienceId: number, treasureId: number, proposingSourceId: number | null, periods: LinkPeriod[],
): Promise<{ id: number; sourceId: number; periods: LinkPeriod[] } | null> {
  if (proposingSourceId === null) return null;
  const { rows: [link] } = await client.query<{ id: number }>(
    'SELECT id FROM experience_treasures WHERE experience_id = $1 AND treasure_id = $2 FOR UPDATE',
    [experienceId, treasureId],
  );
  return link ? { id: link.id, sourceId: proposingSourceId, periods } : null;
}

/**
 * Rows the caller named that no open held proposal answers to.
 *
 * Reported rather than ignored, for the reason the object's half reports its
 * own: a click that answered nothing must not come back as success.
 */
function unmatchedParts(selection: HeldSelection | null, reached: ReadonlySet<string>): string[] {
  const unmatched: string[] = [];
  for (const part of selection?.parts ?? []) {
    for (const field of part.fields) {
      const row: HeldRowRef = {
        kind: part.kind, ref: part.ref ?? null, name: part.name ?? null, field,
      };
      // The matcher widens across the picture/credit pair, so this asks the
      // same question through the same function rather than a second copy of
      // it: naming a work's picture where the run held only its credit (or the
      // other way about) reaches a row, and reporting the partner unmatched
      // would refuse the whole call.
      if (!namedRowReached(reached, row)) {
        unmatched.push(`${field} of ${part.name ?? part.ref ?? 'an unnamed part'}`);
      }
    }
  }
  return unmatched;
}

/**
 * The works this call answers held fields of, by `external_id`: the set a
 * publish locks, ascending, before it plans any of them (`lockWorksToPublish`,
 * #1095). Narrowed by the selection exactly as `planHeldPartWrites` narrows
 * what it locks, since a lock on a work the call does not answer would hold its
 * row for the length of an unrelated write.
 */
export function heldWorkRefs(
  contents: ContentsByKind | null,
  answered: ReadonlyMap<string, HeldAnswer>,
  selection: HeldSelection | null,
): string[] {
  const names = selectedFilter(selection);
  return heldEntries(contents, 'treasures', answered)
    .filter(entry => entry.item.ref !== null && splitBySelection('treasures', entry, names).selected.length > 0)
    .map(entry => entry.item.ref as string);
}

/** Every held, unanswered entry of the record, paired with the kind it was filed under. */
function heldEntriesByKind(
  contents: ContentsByKind | null, answered: ReadonlyMap<string, HeldAnswer>,
): Array<{ kind: ContentKind; entry: ContentItemChange }> {
  return (['locations', 'treasures'] as const).flatMap(kind =>
    heldEntries(contents, kind, answered).map(entry => ({ kind, entry })));
}

/** Fold one part's plan into the whole: the five arms are independent and all optional. */
function merge(plan: HeldPartPlan, one: PartPlan): void {
  if (one.unwritable) plan.unwritable.push(...one.unwritable);
  if (one.notFound) plan.notFound.push(one.notFound);
  if (one.write) plan.writes.push(one.write);
  if (one.written) plan.written.push(...one.written);
  if (one.leftOpen) plan.leftOpen.push(...one.leftOpen);
}

/**
 * Resolve every open held part of the proposal to its row, lock it, and decide
 * the writes — without running one.
 *
 * `answered` is what the curator has already settled at this level, and
 * `selection` is what this call answers, or null for the whole card (#722). A
 * selection narrows the same three things it narrows one level up: what is
 * written, what an unwritable field may refuse the call over, and what is left
 * open for the pointer.
 */
export async function planHeldPartWrites(
  client: PoolClient,
  experienceId: number,
  contents: ContentsByKind | null,
  answered: ReadonlyMap<string, HeldAnswer> = new Map(),
  selection: HeldSelection | null = null,
  pointer: number | null = null,
): Promise<HeldPartPlan> {
  const plan: HeldPartPlan = {
    writes: [], notFound: [], unwritable: [], heldAny: false,
    written: [], leftOpen: [], unmatched: [],
  };
  const names = selectedFilter(selection);
  const reached = new Set<string>();
  // The source whose view a held time of a work is: the proposing run's.
  const proposingSourceId = pointer === null ? null : (await client.query<{ source_id: number }>(
    'SELECT source_id FROM experience_sync_logs WHERE id = $1', [pointer],
  )).rows[0]?.source_id ?? null;

  for (const { kind, entry } of heldEntriesByKind(contents, answered)) {
    plan.heldAny = true;
    const { selected, leftOpen } = splitBySelection(kind, entry, names);
    plan.leftOpen.push(...leftOpen);
    if (selected.length === 0) continue;
    for (const field of selected) reached.add(heldRowKey(partRow(kind, entry, field.field)));
    merge(plan, await planOnePart(client, experienceId, kind, entry, selected, proposingSourceId));
  }

  plan.unmatched = unmatchedParts(selection, reached);
  return plan;
}

/**
 * Make the plan's writes, under the object's lock, and say which parts were
 * written to.
 */
export async function applyHeldPartWrites(
  client: PoolClient, lock: LockedExperience, plan: HeldPartPlan, decidedBy: number,
): Promise<AppliedPart[]> {
  const applied: AppliedPart[] = [];
  for (const write of plan.writes) {
    if (write.point) await writeHeldPointFields(client, lock, write.point.id, write.point.fields);
    else if (write.work) await writeHeldWorkFields(client, lock, write.work.id, write.work.fields);
    // The periods the curator was shown, decided by them, which the runs then keep (`linkPeriodWrites.ts`).
    if (write.link) {
      await writeLinkPeriods(client, lock, write.link.id, write.link.periods, { sourceId: write.link.sourceId, decidedBy });
    }
    applied.push(write.part);
  }
  return applied;
}
