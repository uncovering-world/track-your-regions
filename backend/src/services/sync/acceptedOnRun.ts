/**
 * Which readings of a run are accepted as the run writes them (ADR-0287
 * decision 2), and so stand on the run's record as `accepted_*`
 * (`db/acceptedReadings.ts`) beside what it reports.
 *
 * A run the gate does not hold has every reading accepted. A held run, whose
 * source is gated on a place readers see, has a reading accepted where nobody
 * is left to ask about it:
 * - the place shows the value, one it just took because its rewrite passes the
 *   gate (`GATE_PASSES`) included, or, for a coordinate no gate held, stands
 *   closer to it than two sources are asked about (`SHORT_MOVE_METERS`);
 * - the place stands elsewhere by a rule that asks nobody: an anchor (ADR-0095),
 *   or a part on its own object (`partNamedGround.ts`);
 * - the place holds no coordinate, so a moved one changes nothing a reader sees;
 * - it is the reading already accepted, which the record's twins take too.
 *
 * Every other reading waits: one the gate held, whose card publishes it, one a
 * curator's claim refused, and one another source of the place contradicts. The
 * last is written as the place holds it and is filed nowhere (`sourceView.ts`), so
 * it is judged against the record's own accepted reading instead: a rewrite
 * that passes the gate by itself, a corrected dash or a short move, is
 * accepted, and any other waits for the choice between the sources
 * (`viewChoiceController.ts`). Archaeology calling Nemrut Dağ "Mount Nemrut" beside the
 * World Heritage list's name is not accepted by the run that brought it.
 */

import { jsonEquals } from '@tyr/shared/equality';
import { LOCATION_UNCHANGED_METERS, SHORT_MOVE_METERS, distanceMeters } from '@tyr/shared/moves';
import { VIEW_FIELDS, type ViewField } from '../../db/sourceViews.js';
import { acceptedFieldsOf, type AcceptedField } from '../../db/acceptedReadings.js';
import { metadataPassesTheGate, type ChangeSetResult, type RefusedValues } from './changeSet.js';

/** One reading of the view fields: a source's, or what the place shows. */
export interface Reading {
  name: string | null;
  subtitle: string | null;
  imageUrl: string | null;
  imageCredit: unknown;
  wikipediaUrl: string | null;
  lon: number | null;
  lat: number | null;
}

export interface RunReading {
  /** The gate holds the run (`PLACE_HELD`). */
  held: boolean;
  /** What the run reports, as its record takes it. */
  reported: Reading;
  /** What is accepted of the record's source so far; every field null on a new record. */
  accepted: Reading;
  /** What the place shows once the run has written it. */
  shown: Reading;
  /** What the gate holds of the run. */
  heldFields: ChangeSetResult['heldFields'];
  /** The fields whose rewrite of the accepted reading passes the gate by itself. */
  passes: readonly string[];
  /** The fields a curator claimed on the place (`curated_fields`). */
  claims?: readonly string[] | null;
  /** The values a curator said no to, by the change set's field. */
  refused?: RefusedValues | null;
}

/** The claim that holds each field on the place. */
const CLAIM: Record<ViewField, string> = {
  name: 'name', subtitle: 'subtitle', imageUrl: 'image_url', location: 'location', wikipediaUrl: 'metadata.wikipediaUrl',
};

/**
 * Whether a curator's claim keeps the run's value off the place: the field is
 * theirs, and what they wrote there is another value. The claim is asked
 * rather than what the change set filed, since a claimed field another source
 * contradicts is filed nowhere.
 */
function isKeptByClaim(field: ViewField, run: RunReading): boolean {
  const { reported, shown, claims } = run;
  if (!claims?.includes(CLAIM[field])) return false;
  if (field !== 'location') return reported[field] !== shown[field];
  const apart = metresApart(shown, reported);
  return apart === null || apart >= LOCATION_UNCHANGED_METERS;
}

/**
 * Whether a curator said no to a value the run brings again, of the field or of
 * its picture's credit. A value another source contradicts is filed nowhere, so
 * the refusal is read here: a held one is kept out by the gate already.
 */
function isRefused(field: ViewField, { reported, refused }: RunReading): boolean {
  if (!refused) return false;
  const again = (changed: string, value: unknown) => Object.hasOwn(refused, changed) && jsonEquals(refused[changed], value);
  switch (field) {
    case 'location': return again('location', { lon: reported.lon, lat: reported.lat });
    case 'imageUrl': return again('imageUrl', reported.imageUrl) || again('metadata.imageCredit', reported.imageCredit);
    case 'wikipediaUrl': return again('metadata.wikipediaUrl', reported.wikipediaUrl);
    default: return again(field, reported[field]);
  }
}

/** Metres between two readings' coordinates, or null where one holds none. */
function metresApart(a: Reading, b: Reading): number | null {
  if (a.lon === null || a.lat === null || b.lon === null || b.lat === null) return null;
  return distanceMeters(a.lon, a.lat, b.lon, b.lat);
}

/** Whether a coordinate no gate held is accepted. */
function acceptsLocation({ reported, accepted, shown }: RunReading): boolean {
  if (shown.lon === null) return true;
  const moved = metresApart(accepted, reported);
  // One spot written again: the accepted writing stays, as the place's does (ADR-0027).
  if (moved !== null && moved < LOCATION_UNCHANGED_METERS) return moved === 0;
  return metresApart(shown, reported)! < SHORT_MOVE_METERS;
}

/**
 * Whether the run's picture is one already seen, on the place or accepted of
 * the source, under the credit it has there or one that passes the gate beside
 * the same file. A picture is accepted with its credit, so a credit that waits
 * keeps both waiting.
 */
function acceptsPicture({ reported, accepted, shown }: RunReading): boolean {
  if (reported.imageUrl === null) return false;
  return [accepted, shown].some(seen => seen.imageUrl === reported.imageUrl
    && (jsonEquals(seen.imageCredit, reported.imageCredit)
      || metadataPassesTheGate('imageCredit', seen.imageCredit, reported.imageCredit, true) !== null));
}

/** The view fields of the run's reading that are accepted as it writes them. */
export function acceptedOnRun(run: RunReading): readonly AcceptedField[] {
  if (!run.held) return VIEW_FIELDS;
  const held = new Set(acceptedFieldsOf(run.heldFields.map(change => change.field)));
  const { reported, accepted, shown } = run;
  return VIEW_FIELDS.filter(field => {
    if (held.has(field) || isRefused(field, run) || isKeptByClaim(field, run)) return false;
    // A source that reports no coordinate says nothing of where the place stands (#3068).
    if (field === 'location' && reported.lon === null) return false;
    if (run.passes.includes(field)) return true;
    if (field === 'location') return acceptsLocation(run);
    if (field === 'imageUrl') return acceptsPicture(run);
    return reported[field] !== null && (reported[field] === shown[field] || reported[field] === accepted[field]);
  });
}
