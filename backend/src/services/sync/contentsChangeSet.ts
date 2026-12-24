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
import { filedAs, gateVerdict, type StatedChange } from './gate.js';
import { foldLabel, sameLabel } from '@tyr/shared/labels';
import { sameLabelSet } from './labelFold.js';
import { comparePlaceDates, sameMadeDate, type MadeDate } from '@tyr/shared/lifetime';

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
  /** The names of `artists` held by attribution alone (ADR-0320); absent where nobody is in doubt. */
  attributedArtists?: readonly string[];
  /** When it was made, as precisely as the source states it (`treasures.made_*`, #2651). */
  made: MadeDate | null;
  imageUrl: string | null;
}

const plain = (field: string, before: unknown, after: unknown, significance: FieldChange['significance']): StatedChange =>
  ({ field, old: before, new: after, significance });

/**
 * Mark the changes a curator's claim refused, and the ones the gate held.
 *
 * The claim keys are the column names a part's `experiences.curated_fields` and
 * `treasures.curated_fields` hold (ADR-0029), and the field names below are those
 * columns — so unlike the object's diff, which maps `imageUrl` to `image_url` and
 * `metadata.website` to `metadata`, there is nothing to translate here.
 *
 * `held` says whether a reader sees the row under a source that holds its
 * changes, read under the lock the write is made under. The gate holds a contents
 * *row* by writing it invisible (ADR-0025 decision 5) and, since ADR-0037, holds a
 * *field* of a row readers can already see exactly as it holds the object's own
 * fields. The claim wins where both are true, for the reason `changeSet.ts`
 * gives: the two are answered by different endpoints, and a field carrying both
 * would raise two contradictory cards over one value.
 *
 * Asked before the write, which keeps what this answers (`heldIn`,
 * `keptOfWork`): a field marked held that was written is a proposal publishing
 * cannot apply, and the card that carries it can never be cleared.
 */
function underClaims(
  changes: StatedChange[], curatedFields: readonly string[], held: boolean, passes: Readonly<Record<string, GatePass | undefined>> = {},
): FieldChange[] {
  const claimed = new Set(curatedFields);
  return changes.map((change) => {
    const pass = passes[change.field];
    return filedAs(gateVerdict({ claimed: claimed.has(change.field), held, pass }), change, pass);
  });
}

/** Whether the gate held `field` of a row for a curator, by the changes it filed. */
export const heldIn = (changes: readonly FieldChange[], field: string): boolean =>
  changes.some(change => change.field === field && change.held);

/**
 * What a run would change about one list line of a serial site it already
 * holds (`componentLineWriter.ts`).
 *
 * `location` carries the object's own thresholds, and for the same reasons:
 * under ten metres is the source rewriting a coordinate more precisely
 * (ADR-0027), and a kilometre is a traveller in the wrong place. A rename is
 * minor. `held` says whether the part is visible under a gated source
 * (ADR-0037), and `passes` which rewrite the gate lets through all the same: a
 * qualifier added to the name (#1353) or its typesetting alone (#1834), and a
 * short move (ADR-0140). `claims` are the part's, a curator's name or
 * coordinate for it.
 */
export function lineChanges(
  before: LineSnapshot,
  after: LineSnapshot,
  claims: readonly string[],
  held: boolean,
  passes: { name?: Extract<GatePass, 'qualifier' | 'typography'>; location?: Extract<GatePass, 'short-move'> } = {},
): FieldChange[] {
  const changes: StatedChange[] = [];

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

  return underClaims(changes, claims, held, passes);
}

/**
 * The class a work's date passes the gate by (`first-date`, ADR-0306 decision
 * 9), where a range only adds a last date to the one date shown: that date lies
 * in the range or meets it at its own precision, so the *Mona Lisa*'s "about
 * 1503" becomes 1503 to 1506 unasked. A range the shown date does not meet, a
 * range in place of a range or of a last date taken away is a curator's
 * question, and so is any date of a work whose date one has answered.
 */
function madePass(before: MadeDate | null, after: MadeDate | null, answered: boolean): Extract<GatePass, 'first-date'> | undefined {
  if (answered || !before || before.until || !after?.until) return undefined;
  return comparePlaceDates(before, after) >= 0 && comparePlaceDates(before, after.until) <= 0 ? 'first-date' : undefined;
}

/** The names of `artists` that `attributed` holds by attribution, spelled as `artists` spells them. */
function attributedAmong(artists: readonly string[], attributed: readonly string[] = []): string[] {
  const doubted = new Set(attributed.map(foldLabel));
  return artists.filter((name) => doubted.has(foldLabel(name)));
}

/** A work's makers and those of them held by attribution, as its two columns are written together. */
export type WorkMakers = Required<Pick<WorkSnapshot, 'artists' | 'attributedArtists'>>;

/**
 * The makers the run writes of a work whose list it may write: the source's
 * offer, or, where the source names the same people, the stored names in their
 * stored order (#720) with the marks the source gives them (ADR-0320).
 */
export function makersToWrite(before: WorkSnapshot | null, after: WorkSnapshot): WorkMakers {
  const artists = before && sameLabelSet(before.artists, after.artists) ? before.artists : after.artists;
  return { artists, attributedArtists: attributedAmong(artists, after.attributedArtists) };
}

/**
 * What the run would change of a work's makers, or null for nothing: the names
 * (`major`), or how sure the same names are, which is no curator's question
 * (`maker-attribution`) and no change of a list a curator claimed.
 */
function makersChange(before: WorkSnapshot, after: WorkSnapshot, claimed: boolean): StatedChange | null {
  const marked = attributedAmong(before.artists, before.attributedArtists);
  const next = makersToWrite(before, after);
  const renamed = !sameLabelSet(before.artists, after.artists);
  if (!renamed && (claimed || sameLabelSet(marked, next.attributedArtists))) return null;
  return {
    ...plain('artists', before.artists, next.artists, renamed ? 'major' : 'minor'),
    ...(marked.length > 0 || next.attributedArtists.length > 0 ? { attributed: { old: marked, new: [...next.attributedArtists] } } : {}),
  };
}

/**
 * What a run would change about one work it already holds.
 *
 * `artists` is the major one, and it is the only field here a traveller plans
 * around: a work whose attribution changed is a different reason to stand in front
 * of it. A title is usually a translation settling down, and a made date and a
 * photograph are description. The made date is compared whole, its precision
 * included (`sameMadeDate`): a work restated from its century to 1503 moved.
 *
 * The makers are compared as a **set** (#720). The source states them in an order
 * and can restate them in another, and a run that reordered co-authors has changed
 * nothing about the work — asking a curator which of "Shishkin and Savitsky" or
 * "Savitsky and Shishkin" is right is a card about nothing. A name added or
 * dropped is a real change and is reported. The writer's guard asks the same
 * question of the same pair, so the row cannot move while the record says it did.
 * How sure the same names are is written unasked and filed as passed
 * (`makersChange`, ADR-0320).
 *
 * `held` as on `lineChanges`: whether a reader sees the work under a gated source.
 * `madeAnswered`: a curator answered a proposed date of it (`madePass`).
 */
export function workChanges(
  before: WorkSnapshot,
  after: WorkSnapshot,
  curatedFields: readonly string[] = [],
  held = false,
  madeAnswered = false,
): FieldChange[] {
  const changes: StatedChange[] = [];

  if (!sameLabel(before.name, after.name)) {
    changes.push(plain('name', before.name, after.name, 'minor'));
  }
  const makers = makersChange(before, after, curatedFields.includes('artists'));
  if (makers) changes.push(makers);
  if (!sameMadeDate(before.made ?? null, after.made ?? null)) {
    changes.push(plain('made', before.made ?? null, after.made ?? null, 'minor'));
  }
  if ((before.imageUrl ?? null) !== (after.imageUrl ?? null)) {
    changes.push(plain('image_url', before.imageUrl, after.imageUrl, 'minor'));
  }

  return underClaims(changes, curatedFields, held, {
    made: madePass(before.made, after.made, madeAnswered),
    artists: makers && sameLabelSet(before.artists, after.artists) ? 'maker-attribution' : undefined,
  });
}

/**
 * The columns a work keeps of its own when the run's offer is written: what a
 * curator claimed, and what the gate held (`changes`). Its makers, marks
 * included, stay too where the source names the same people in another order
 * (#720), so that the row does not move while the record says it did not.
 */
export function keptOfWork(changes: readonly FieldChange[], curatedFields: readonly string[]): string[] {
  const moved = changes.some(change => change.field === 'artists');
  return [...new Set([
    ...curatedFields, ...changes.filter(change => change.held || change.curatedConflict).map(change => change.field), ...(moved ? [] : ['artists']),
  ])];
}
