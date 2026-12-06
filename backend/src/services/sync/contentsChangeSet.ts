/**
 * What changed about one list line or one work — the object's change set, a level down.
 *
 * Pure: no database, no network. `changeSet.ts` answers this for an experience and
 * this answers it for what an experience is made of, deliberately in the same
 * vocabulary (`FieldChange`, `FieldSignificance`, a claim key per field), because
 * ADR-0029 decided contents are curated the way objects are rather than through a
 * second mechanism beside it.
 *
 * The normalisation is the point, as it is upstairs, and the measurement that sets
 * it is small enough to state. Across 6264 stored UNESCO components re-compared
 * against the live source on 2026-08-20, exactly two had been renamed: one dropped a
 * subtitle, and the other replaced a hyphen with an en dash. Reporting the second as
 * a question a curator must answer is how a queue teaches people to stop reading it.
 */

import { distanceMeters, LOCATION_MAJOR_METERS, LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';
import type { FieldChange, GatePass } from './changeSet.js';
import { sameLabel } from '@tyr/shared/labels';
import { sameLabelSet } from './labelFold.js';
import { samePlaceDate, type PlaceDate } from '@tyr/shared/lifetime';

/** A list line as the diff sees it. `ref` and `ordinal` are identity, so neither is here. */
export interface LineSnapshot {
  name: string | null;
  lon: number;
  lat: number;
}

/** A work as the diff sees it. `externalId` is identity; the counts are measurements. */
export interface WorkSnapshot {
  name: string | null;
  /** Every maker the source names, in no asserted order. Empty where none is recorded (#720). */
  artists: string[];
  /** When it was made, as precisely as the source states it (`treasures.made_*`, #2651). */
  made: PlaceDate | null;
  imageUrl: string | null;
}

/** A change with no claim and no hold, which is what most of them are. */
function plain(field: string, before: unknown, after: unknown,
  significance: FieldChange['significance']): FieldChange {
  return { field, old: before, new: after, significance, curatedConflict: false, held: false };
}

/**
 * Mark the changes a curator's claim refused, and the ones the gate held.
 *
 * The claim keys are the column names a part's `experiences.curated_fields` and
 * `treasures.curated_fields` hold (ADR-0029), and the field names below are those
 * columns — so unlike the object's diff, which maps `imageUrl` to `image_url` and
 * `metadata.website` to `metadata`, there is nothing to translate here.
 *
 * `heldFields` is the writer's own answer about the row, not a rule re-applied here
 * — the same arrangement `computeChangeSet` has with `experienceUpsert.ts`: the hold is
 * decided in SQL against the stored row as the write locked it, and the diff takes
 * the answer as given. The gate holds a contents *row* by writing it invisible
 * (ADR-0025 decision 5) and, since ADR-0037, holds a *field* of a row readers can
 * already see exactly as it holds the object's own fields. The claim wins where
 * both are true, for the reason `changeSet.ts` gives: the two are answered by
 * different endpoints, and a field carrying both would raise two contradictory
 * cards over one value.
 *
 * Stamped per field rather than per row, because the writers' guards are per
 * column and the two do not always coincide — see `lineChanges`. A field marked
 * held that the writer wrote is a proposal publishing cannot apply, and the card
 * that carries it can never be cleared.
 */
function underClaims(
  changes: FieldChange[], curatedFields: readonly string[], heldFields: ReadonlySet<string>,
): FieldChange[] {
  const claimed = new Set(curatedFields);
  return changes.map(change => (claimed.has(change.field)
    ? { ...change, curatedConflict: true }
    : { ...change, held: heldFields.has(change.field) }));
}

/** What the treasures upsert's guard covers: every field the diff reports. */
const WORK_HELD_FIELDS: ReadonlySet<string> = new Set(['name', 'artists', 'made', 'image_url']);

const NONE_HELD: ReadonlySet<string> = new Set();

/**
 * What a run would change about one list line of a serial site it already
 * holds (`componentLineWriter.ts`).
 *
 * `location` carries the object's own thresholds, and for the same reasons:
 * under ten metres is the source rewriting a coordinate more precisely
 * (ADR-0027), and a kilometre is a traveller in the wrong place. A rename is
 * minor. `held` says which fields the writer kept on the record because the
 * part is visible under a gated source (ADR-0037); the writer knows, this does
 * not. `claims` are the part's, a curator's name or coordinate for it.
 */
export function lineChanges(
  before: LineSnapshot,
  after: LineSnapshot,
  claims: readonly string[],
  held: { name: boolean; location: boolean },
  namePass?: Extract<GatePass, 'qualifier' | 'typography'>,
): FieldChange[] {
  const changes: FieldChange[] = [];

  // A source that offers a line without a name has said nothing about its
  // label, and a claimed name must not be reported as an argument with silence.
  const noNameOffered = (after.name ?? '') === '' && claims.includes('name');
  if (!noNameOffered && !sameLabel(before.name, after.name)) {
    changes.push(plain('name', before.name, after.name, 'minor'));
  }

  const moved = distanceMeters(before.lon, before.lat, after.lon, after.lat);
  if (moved >= LOCATION_UNCHANGED_METERS) {
    changes.push(plain(
      'location',
      { lon: before.lon, lat: before.lat },
      { lon: after.lon, lat: after.lat },
      moved > LOCATION_MAJOR_METERS ? 'major' : 'minor',
    ));
  }

  const heldFields = new Set<string>([...(held.name ? ['name'] : []), ...(held.location ? ['location'] : [])]);
  const out = underClaims(changes, claims, heldFields);
  // A name the gate let through says why: a qualifier added (#1353), or its
  // typesetting alone (#1834).
  return namePass
    ? out.map(f => (f.field === 'name' && !f.curatedConflict ? { ...f, passedTheGate: namePass } : f))
    : out;
}

/**
 * What a run would change about one work it already holds.
 *
 * `artists` is the major one, and it is the only field here a traveller plans
 * around: a work whose attribution changed is a different reason to stand in front
 * of it. A title is usually a translation settling down, and a made date and a
 * photograph are description. The made date is compared whole, its precision
 * included (`samePlaceDate`): a work restated from its century to 1503 moved.
 *
 * The makers are compared as a **set** (#720). The source states them in an order
 * and can restate them in another, and a run that reordered co-authors has changed
 * nothing about the work — asking a curator which of "Shishkin and Savitsky" or
 * "Savitsky and Shishkin" is right is a card about nothing. A name added or
 * dropped is a real change and is reported. The writer's guard asks the same
 * question of the same pair, so the row cannot move while the record says it did.
 *
 * `held` as on `lineChanges`: the writer's answer about the row, taken as given.
 */
export function workChanges(
  before: WorkSnapshot,
  after: WorkSnapshot,
  curatedFields: readonly string[] = [],
  held = false,
): FieldChange[] {
  const changes: FieldChange[] = [];

  if (!sameLabel(before.name, after.name)) {
    changes.push(plain('name', before.name, after.name, 'minor'));
  }
  if (!sameLabelSet(before.artists, after.artists)) {
    changes.push(plain('artists', before.artists, after.artists, 'major'));
  }
  if (!samePlaceDate(before.made ?? null, after.made ?? null)) {
    changes.push(plain('made', before.made ?? null, after.made ?? null, 'minor'));
  }
  if ((before.imageUrl ?? null) !== (after.imageUrl ?? null)) {
    changes.push(plain('image_url', before.imageUrl, after.imageUrl, 'minor'));
  }

  return underClaims(changes, curatedFields, held ? WORK_HELD_FIELDS : NONE_HELD);
}
