/**
 * A traveller's visits as a table for a spreadsheet (#591): one row a tick, the
 * same entries as the JSON file's `visits`, as CSV (RFC 4180) with a byte-order
 * mark, without which Excel reads *Тоскана* and *Übersee* as mojibake.
 *
 * A note is free text and a name comes from an outside source, and a
 * spreadsheet runs a cell that begins like a formula (OWASP, CSV injection;
 * ASVS V1.2.10). So every text cell that does is prefixed with an apostrophe,
 * which a spreadsheet reads as "this is text". A number the export wrote
 * itself is a number and is left alone: -33.8 is a latitude.
 */

import type { ExportedVisit } from '../../api/responses/myExport.js';

const BYTE_ORDER_MARK = '\uFEFF';

/** The characters a spreadsheet starts a formula by, the full-width ones a Japanese Excel reads alike among them. */
const FORMULA_START = /^[=+\-@\t\r\n＝＋－＠]/;

type Cell = string | number | null;

function cellText(value: Cell): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const HOW_WORDS = { counted: 'visited', somewhere: 'somewhere in', closed: 'the region no longer exists' } as const;

/** What the column "How it counts" says. */
function howOf(visit: ExportedVisit): string {
  if (visit.on === 'region') return HOW_WORDS[visit.how];
  return visit.on === 'work' ? 'seen' : 'visited';
}

/** What the column "In" says: the regions above a region, the site a place is a part of, the places a work was seen at. */
function whereOf(visit: ExportedVisit): string | null {
  if (visit.on === 'region') return visit.within.join(' > ');
  if (visit.on === 'place') return visit.partOf;
  return [...new Set(visit.trips.flatMap(trip => trip.seenAt ?? []))].join('; ');
}

/** What the column "Kind or world view" says; a work has neither. */
function groupOf(visit: ExportedVisit): string | null {
  if (visit.on === 'region') return visit.worldView;
  return visit.on === 'place' ? visit.kinds.join('; ') : null;
}

const COLUMNS: readonly (readonly [heading: string, cell: (visit: ExportedVisit) => Cell])[] = [
  ['On', visit => visit.on],
  ['Name', visit => visit.name],
  ['Kind or world view', groupOf],
  ['In', whereOf],
  ['Latitude', visit => (visit.on === 'place' ? visit.latitude : null)],
  ['Longitude', visit => (visit.on === 'place' ? visit.longitude : null)],
  ['Wikidata item', visit => (visit.on === 'region' ? null : visit.wikidata)],
  ['Marked on', visit => visit.markedAt.slice(0, 10)],
  ['How it counts', howOf],
  ['Trips', visit => visit.trips.map(trip => trip.date ?? 'no date').join('; ')],
  ['Rating', visit => visit.rating],
  ['Notes', visit => visit.notes],
  ['Credit', visit => (visit.on === 'work' ? null : visit.credit)],
];

/** The whole table, its heading row first. */
export function visitsCsv(visits: readonly ExportedVisit[]): string {
  const rows = [COLUMNS.map(([heading]) => heading), ...visits.map(visit => COLUMNS.map(([, cell]) => cell(visit)))];
  return BYTE_ORDER_MARK + rows.map(row => `${row.map(cellText).join(',')}\r\n`).join('');
}
