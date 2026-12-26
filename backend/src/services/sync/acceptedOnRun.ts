/**
 * Which readings of a run are accepted as the run writes them (ADR-0287
 * decisions 2 and 5), and so stand on the run's record as `accepted_*`
 * (`db/acceptedReadings.ts`) beside what it reports.
 *
 * A run the gate does not hold has every reading accepted, but for a coordinate
 * its source does not report, which says nothing of the place (#3068), and makers it
 * does not read. A held run, whose
 * source is gated on a place readers see, has every reading accepted but these:
 * - one that would change what the place shows and that the gate held
 *   (`computeChangeSet`, over `asThePlaceWouldShow`), whose card publishes it;
 * - one a curator said no to;
 * - one of a field a curator claimed, where the place holds another value;
 * - a coordinate read again within ten metres, whose accepted writing stands as
 *   the place's does (ADR-0027).
 *
 * A reading that changes nothing shown leaves nobody to ask: Archaeology calling
 * Nemrut Dağ "Mount Nemrut" is accepted, and the place goes on showing the World
 * Heritage list's name, which comes first.
 */

import { jsonEquals } from '@tyr/shared/equality';
import { LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';
import { acceptedFieldsOf, type AcceptedField } from '../../db/acceptedReadings.js';
import type { Reading } from '../../db/shownReading.js';
import { SHOWN_FIELDS, type ShownField } from '../../db/sourceViews.js';
import type { ChangeSetResult, RefusedValues } from './changeSet.js';
import { refusedMakers } from './makerWrites.js';
import { CLAIM_OF, metresApart, sameValue, type Spot } from './sourceView.js';

export interface RunReading {
  /** The gate holds the run (`PLACE_HELD`). */
  held: boolean;
  /** What the run reports, as its record takes it. */
  reported: Reading;
  /** The coordinate accepted of the record's source so far; null on a new record. */
  accepted: Spot;
  /** What the place shows as the run finds it. */
  holds: Reading;
  /** What the place would show with the run's reading accepted. */
  would: Reading;
  /** What the gate holds of the run. */
  heldFields: ChangeSetResult['heldFields'];
  /** The fields a curator claimed on the place (`curated_fields`). */
  claims?: readonly string[] | null;
  /** The values a curator said no to, by the change set's field. */
  refused?: RefusedValues | null;
}

/** Whether a curator said no to the field's value in `reading`, or to its picture's credit. */
function isRefused(field: ShownField, reading: Reading, refused: RefusedValues | null | undefined): boolean {
  if (!refused) return false;
  const again = (changed: string, value: unknown) => Object.hasOwn(refused, changed) && jsonEquals(refused[changed], value);
  switch (field) {
    case 'location': return again('location', { lon: reading.lon, lat: reading.lat });
    case 'imageUrl': return again('imageUrl', reading.imageUrl) || again('metadata.imageCredit', reading.imageCredit);
    case 'makers': return refusedMakers(refused, reading.makers ?? []);
    case 'wikipediaUrl':
    case 'website': return again(`metadata.${field}`, reading[field]);
    default: return again(field, reading[field]);
  }
}

/** Whether the run's coordinate is another spot than the accepted one, or its very writing. */
function isNewSpot({ reported, accepted }: RunReading): boolean {
  const moved = metresApart(accepted, reported);
  return moved === null || moved === 0 || moved >= LOCATION_UNCHANGED_METERS;
}

/** The fields of the run's reading that are accepted as it writes them. */
export function acceptedOnRun(run: RunReading): readonly AcceptedField[] {
  const brought = SHOWN_FIELDS.filter(field => (
    field === 'location' ? run.reported.lon !== null : field !== 'makers' || run.reported.makers !== null));
  if (!run.held) return brought;
  // A picture is accepted with its credit, so a credit that waits keeps both waiting.
  const held = new Set(acceptedFieldsOf(run.heldFields.map(change => change.field))
    .map(field => (field === 'imageCredit' ? 'imageUrl' : field)));
  return brought.filter(field => {
    if (held.has(field) || isRefused(field, run.reported, run.refused) || isRefused(field, run.would, run.refused)) return false;
    if (run.claims?.includes(CLAIM_OF[field]) && !sameValue(field, run.reported, run.holds)) return false;
    return field !== 'location' || isNewSpot(run);
  });
}
