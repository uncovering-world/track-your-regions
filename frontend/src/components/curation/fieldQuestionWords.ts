/**
 * The words of one field's question on a held or conflict card (#2650): the
 * claim line, the question and the source a value was read from. Pure, so the
 * card's sentences are testable without rendering it.
 *
 * Aqua Virgo's proposed point reads: "Wikidata proposes moving it about 12 km
 * east, to near Salone." and asks "Should Aqua Virgo's location change?".
 */

import type { FieldEvidence, ProposedField } from '../../api/reviewQueue';
import type { FactKind, FactRow } from './factRows';

/** A card's rows by the field each answers, in order: one question per field. */
export function rowsByField(rows: readonly FactRow[]): Array<[string, FactRow[]]> {
  const fields = new Map<string, FactRow[]>();
  for (const row of rows) fields.set(row.field, [...(fields.get(row.field) ?? []), row]);
  return [...fields];
}

/** The queue's field a row group answers; a bare one where the queue sent the rows' field under another name. */
export function proposedOf(proposed: readonly ProposedField[], field: string): ProposedField {
  return proposed.find(f => f.field === field) ?? { field, old: undefined, new: undefined };
}

const DOOR_NAMES: Record<FieldEvidence['door'], string> = {
  wikidata: 'Wikidata',
  unesco: 'UNESCO',
  openstreetmap: 'OpenStreetMap',
};

/** Who proposes the value: the door it was read through, or the source where nothing says. */
export function proposerName(evidence: FieldEvidence | undefined): string {
  return evidence ? DOOR_NAMES[evidence.door] : 'The source';
}

interface Point { lat: number; lon: number }

function pointOf(value: unknown): Point | null {
  const point = value as { lat?: unknown; lon?: unknown } | null;
  return point && typeof point.lat === 'number' && typeof point.lon === 'number' ? { lat: point.lat, lon: point.lon } : null;
}

const EARTH_METRES = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The distance between two points on the ground, in metres. */
export function metresBetween(a: Point, b: Point): number {
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_METRES * Math.asin(Math.sqrt(h));
}

const DIRECTIONS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/** Which way from `a` to `b`, as one of the eight compass words. */
export function directionWord(a: Point, b: Point): string {
  const y = Math.sin(radians(b.lon - a.lon)) * Math.cos(radians(b.lat));
  const x = Math.cos(radians(a.lat)) * Math.sin(radians(b.lat))
    - Math.sin(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.cos(radians(b.lon - a.lon));
  const bearing = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return DIRECTIONS[Math.round(bearing / 45) % 8];
}

/** A distance as a person says it roughly: "about 40 m", "about 1.5 km", "about 12 km". */
export function distanceWords(metres: number): string {
  if (metres < 1000) return `about ${Math.max(10, Math.round(metres / 10) * 10)} m`;
  const km = metres / 1000;
  return `about ${km < 10 ? Math.round(km * 10) / 10 : Math.round(km)} km`;
}

/**
 * How a question names a field. A row's label is already said as in a sentence
 * ("subtitle", "Danger List stays"); two read better as a noun a traveller uses:
 * a place's point is its location, and its article a Wikipedia article.
 */
const QUESTION_NAMES: Record<string, string> = {
  location: 'location',
  'metadata.wikipediaUrl': 'Wikipedia article',
};

export function questionName(field: string, label: string): string {
  return QUESTION_NAMES[field] ?? label;
}

/** What the claim line adds after the claim: whose edit it is over, or that readers see nothing of it. */
export interface ClaimCircumstance {
  /** The curators whose edit the proposal is over, on a conflict card; [] for an edit nobody is named for. */
  over?: readonly string[];
  /** Every row arrives and is a fact no reader surface shows (`unseen`, `@tyr/shared/placeFields`). */
  unseen?: boolean;
}

function circumstance({ over, unseen }: ClaimCircumstance): string {
  if (over) return over.length > 0 ? `, over an edit claimed by ${over.join(', ')}` : ', over a curator’s edit';
  return unseen ? ', which readers do not see' : '';
}

/** The claim line: who proposes what, in one sentence. */
export function claimLine(field: ProposedField, label: string, kind: FactKind, after: ClaimCircumstance = {}): string {
  const who = proposerName(field.evidence);
  const from = pointOf(field.old);
  const to = pointOf(field.new);
  const tail = circumstance(after);
  if (field.field === 'location' && from && to) {
    const near = field.proposedNear ? `, to near ${field.proposedNear.name}` : '';
    return `${who} proposes moving it ${distanceWords(metresBetween(from, to))} ${directionWord(from, to)}${near}${tail}.`;
  }
  const name = questionName(field.field, label);
  if (kind === 'new') return `${who} proposes adding its ${name}${tail}.`;
  if (kind === 'removed') return `${who} proposes removing its ${name}${tail}.`;
  return `${who} proposes a new ${name}${tail}.`;
}

/** The question the answers under it settle. */
export function fieldQuestion(place: string, field: string, label: string, kind: FactKind): string {
  const name = questionName(field, label);
  if (kind === 'new') return `Should ${place} get this ${name}?`;
  if (kind === 'removed') return `Should ${place}’s ${name} be removed?`;
  return `Should ${place}’s ${name} change?`;
}

const WIKIDATA_ITEM = /^Q[1-9]\d*$/;
const WIKIDATA_PROPERTY = /^P[1-9]\d*$/;
const WHC_ID = /^[1-9]\d*(?:bis|ter)?$/;
const OSM_OBJECT = /^(node|way|relation)\/[1-9]\d*$/;

/** The page a value was read on and how the card names it, or null where the evidence names no page we can build. */
export function evidenceLink(evidence: FieldEvidence): { href: string; label: string } | null {
  if (evidence.door === 'wikidata' && WIKIDATA_ITEM.test(evidence.of)) {
    const property = WIKIDATA_PROPERTY.test(evidence.statement) ? evidence.statement : null;
    const anchor = property ? '#' + property : '';
    return {
      href: `https://www.wikidata.org/wiki/${evidence.of}${anchor}`,
      label: `Wikidata ${evidence.of}, ${property ?? evidence.statement}`,
    };
  }
  if (evidence.door === 'unesco' && WHC_ID.test(evidence.of)) {
    return { href: `https://whc.unesco.org/en/list/${evidence.of}`, label: `UNESCO, site ${evidence.of}` };
  }
  if (evidence.door === 'openstreetmap' && OSM_OBJECT.test(evidence.of)) {
    return { href: `https://www.openstreetmap.org/${evidence.of}`, label: `OpenStreetMap ${evidence.of}` };
  }
  return null;
}

/** "Read on 30 November 2026.", from the day the value was read. */
export function readOnLine(evidence: FieldEvidence): string {
  const day = new Date(`${evidence.readAt}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return '';
  return `Read on ${day.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}.`;
}
