/**
 * The words of a proposal's field rows on a held or conflict card (#2700): the
 * field's name, the note under a moved point, where the value was read and the
 * two answers. Pure, so the cells are testable without rendering the card.
 *
 * Aqua Virgo's proposed point reads "Location | 41.9004, 12.4841 |
 * 41.9102, 12.6269, about 12 km east, still in Lazio | Wikidata Q600139,
 * coordinates (P625) | Keep, Move".
 */

import {
  commemoratesOf, depictsOf, LIFE_HOUSE, subjectLineOf, type CommemoratedSubject, type CommemorationVia,
} from '@tyr/shared/commemorates';
import { isOsmObject } from '@tyr/shared/identifiers';
import { LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';
import type { FieldEvidence, ProposedField } from '../../api/reviewQueue';
import type { FactKind, FactRow } from './factRows';
import { placeInSentence } from '@tyr/shared/commemorates';

/** A card's rows by the field each answers, in order: one table row per field. */
export function rowsByField(rows: readonly FactRow[]): Array<[string, FactRow[]]> {
  const fields = new Map<string, FactRow[]>();
  for (const row of rows) fields.set(row.field, [...(fields.get(row.field) ?? []), row]);
  return [...fields];
}

/** The queue's field a row group answers; a bare one where the queue sent the rows' field under another name. */
export function proposedOf(proposed: readonly ProposedField[], field: string): ProposedField {
  return proposed.find(f => f.field === field) ?? { field, old: undefined, new: undefined };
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
 * Where a moved point goes, under its proposed value (#2696): how far and
 * which way, then what it is in or near. A region holds its points, so a point
 * is never "near" one: Aqua Virgo's two points are both in Lazio, and the note
 * says "about 12 km east, still in Lazio". A point placed in another region
 * names the one it enters, "into Umbria". "Near" belongs to a place of the
 * catalogue within 500 m of the point alone (`proposedNear`, `what: 'place'`).
 */
export function moveNote(field: Pick<ProposedField, 'old' | 'new' | 'proposedNear' | 'regionCrossings'>): string | null {
  const from = pointOf(field.old);
  const to = pointOf(field.new);
  if (!from || !to) return null;
  const metres = metresBetween(from, to);
  // The server pairs a point this close as the same one (ADR-0027): no move to describe.
  if (metres <= LOCATION_UNCHANGED_METERS) return `not a move: the same place, within ${LOCATION_UNCHANGED_METERS} m`;
  const move = `${distanceWords(metres)} ${directionWord(from, to)}`;
  const entered = field.regionCrossings?.find(crossing => crossing.to)?.to;
  if (entered) return `${move}, into ${entered}`;
  const near = field.proposedNear;
  if (near?.what === 'place') return `${move}, near ${placeInSentence(near.name)}`;
  if (near?.what === 'region' && !field.regionCrossings?.length) return `${move}, still in ${near.name}`;
  return move;
}

/**
 * Where a moved point stands now, under its current value, named as the proposed
 * side names where it goes (#2703): "near Kong Mosque" for a place of the
 * catalogue within 500 m, else "in Lazio", the smallest region holding it.
 * Nothing where the server named neither, or where the two points are one.
 */
export function standsNote(field: Pick<ProposedField, 'old' | 'new' | 'currentNear'>): string | null {
  const from = pointOf(field.old);
  const to = pointOf(field.new);
  const near = field.currentNear;
  if (!from || !to || !near || metresBetween(from, to) <= LOCATION_UNCHANGED_METERS) return null;
  return near.what === 'place' ? `near ${placeInSentence(near.name)}` : `in ${near.name}`;
}

/**
 * How the Field column names a field. A row's label is already said as in a
 * sentence ("subtitle", "Danger List stays"); two read better as a noun a
 * traveller uses: a place's point is its location, and its article a
 * Wikipedia article.
 */
const FIELD_NAMES: Record<string, string> = {
  location: 'location',
  'metadata.wikipediaUrl': 'Wikipedia article',
};

/** The Field column's name, in sentence case: "Commemorates", "Location", "Wikipedia article". */
export function fieldName(field: string, label: string): string {
  const name = FIELD_NAMES[field] ?? label;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/** A field whose value is a text a curator reads whole, answered "Use new text". */
const TEXT_FIELDS: ReadonlySet<string> = new Set(['description', 'subtitle']);

/**
 * The two answers of a row, current first (#2650): each says what it records,
 * and neither is coloured, since a wrong proposal reaches the card as often as
 * a right one. "Keep nothing" where the place holds no value yet.
 */
export function answerWords(field: string, kind: FactKind): { keep: string; take: string } {
  if (kind === 'new') return { keep: 'Keep nothing', take: 'Add' };
  if (kind === 'removed') return { keep: 'Keep', take: 'Remove' };
  if (field === 'location') return { keep: 'Keep', take: 'Move' };
  if (field === 'name' || field.startsWith('nameLocal.')) return { keep: 'Keep', take: 'Use new name' };
  if (field === 'imageUrl') return { keep: 'Keep', take: 'Use new picture' };
  if (TEXT_FIELDS.has(field)) return { keep: 'Keep', take: 'Use new text' };
  return { keep: 'Keep', take: 'Replace' };
}

/** One source a value was read from: the page, linked where it can be, and what of it was read. */
export interface ReadFrom {
  label: string;
  href: string | null;
  detail: string | null;
}

const WIKIDATA_ITEM = /^Q[1-9]\d*$/;
const WIKIDATA_PROPERTY = /^P[1-9]\d*$/;
const WHC_ID = /^[1-9]\d*(?:bis|ter)?$/;

/** A Wikidata property as the card says it: its English label, then its id. */
const PROPERTY_WORDS: Record<string, string> = {
  P17: 'country', P167: 'structure replaced by', P1398: 'structure replaces', P18: 'image', P31: 'instance of', P84: 'architect', P138: 'named after', P170: 'creator',
  P180: 'depicts', P195: 'collection', P276: 'location', P547: 'commemorates', P571: 'inception', P625: 'coordinates',
  P576: 'dissolved, abolished or demolished', P793: 'significant event', P3999: 'date of official closure', P582: 'end time',
  P856: 'official website', P921: 'main subject',
};

/** What else of an item a value is read from: its label, its description, its Wikipedia link. */
const ITEM_PARTS: Record<string, string> = {
  label: 'its label', description: 'its description', sitelink: 'its English Wikipedia link',
  item: 'the item itself',
};

/**
 * The properties a statement names: one (`P625`), or several read together
 * (`P170 and P84`, a place's makers); none where it names something else.
 */
function propertiesOf(statement: string): string[] {
  const parts = statement.split(' and ');
  return parts.every(part => WIKIDATA_PROPERTY.test(part)) ? parts : [];
}

/** A property as the card says it: "location (P276)", or its id where the card has no words for it. */
export function propertyWords(property: string): string {
  const words = PROPERTY_WORDS[property];
  return words ? `${words} (${property})` : property;
}

function statementWords(statement: string): string {
  const properties = propertiesOf(statement);
  if (properties.length > 0) return properties.map(propertyWords).join(' and ');
  return ITEM_PARTS[statement] ?? statement;
}

/** The text credit UNESCO's descriptions carry wherever they are shown (ADR-0149). */
const UNESCO_TEXT_CREDIT = 'UNESCO World Heritage Centre, CC BY-SA 4.0';

/** An item's Wikidata page, at the statement where one is named. */
export function wikidataPage(item: string, property: string | null | undefined): string {
  const page = `https://www.wikidata.org/wiki/${item}`;
  return property ? `${page}#${property}` : page;
}

/** The page a value was read on and how the card names it, or null where the evidence names no page we can build. */
export function evidenceSource(evidence: FieldEvidence): ReadFrom | null {
  if (evidence.door === 'wikidata' && WIKIDATA_ITEM.test(evidence.of)) {
    // The page opens at the first statement named: a place's makers at its creators.
    const property = propertiesOf(evidence.statement)[0] ?? null;
    return {
      label: `Wikidata ${evidence.of}`,
      href: wikidataPage(evidence.of, property),
      detail: statementWords(evidence.statement),
    };
  }
  if (evidence.door === 'unesco' && WHC_ID.test(evidence.of)) {
    return {
      label: `UNESCO, site ${evidence.of}`,
      href: `https://whc.unesco.org/en/list/${evidence.of}`,
      detail: evidence.statement === 'short_description_en' ? UNESCO_TEXT_CREDIT : null,
    };
  }
  if (evidence.door === 'openstreetmap' && isOsmObject(evidence.of)) {
    return { label: `OpenStreetMap ${evidence.of}`, href: `https://www.openstreetmap.org/${evidence.of}`, detail: '© OpenStreetMap contributors' };
  }
  return null;
}

/** The property each step of a subject reading reads a statement under. */
const STEP_PROPERTY: Partial<Record<CommemorationVia, string>> = {
  commemorates: 'P547', 'main-subject': 'P921', 'named-after': 'P138', depicts: 'P180',
  'war-narrowed-by-event': 'P793', 'war-narrowed-to-person': 'P180',
};

/** The place's item and English article, which a subject's source is read on. */
export interface ReadPlace {
  wikidataItem: string | null;
  wikipediaUrl: string | null;
}

const WIKIPEDIA_ENGLISH = 'Wikipedia (English)';

/**
 * Where one subject of a line was read, from what the subject itself says
 * (`readFrom`): the line's evidence names the line's usual statement, and a
 * subject the lead of the article named was not read from it. The Statue of
 * Liberty's Centennial Exposition was read by two language models from its
 * English article's opening, and the card says so rather than "Wikidata
 * Q9202, commemorates (P547)".
 */
function subjectSource(subject: CommemoratedSubject, via: CommemorationVia, place: ReadPlace): ReadFrom | null {
  const article = place.wikipediaUrl;
  if (subject.readFrom === 'lead-reading') {
    return {
      label: WIKIPEDIA_ENGLISH,
      href: article,
      detail: via === 'lead' ? 'opening paragraph, two readers agreed' : 'opening paragraph',
    };
  }
  if (subject.readFrom === 'category') return { label: WIKIPEDIA_ENGLISH, href: article, detail: 'a category of its article' };
  // A marker's people are read off its object on the map (ADR-0277).
  if (subject.readFrom === 'map-tag') return { label: 'OpenStreetMap', href: null, detail: '© OpenStreetMap contributors' };
  // What they did there is told by how a photo beside the marker is filed (ADR-0294); whose marker it is, by the map.
  if (subject.readFrom === 'photo') return {
    label: 'OpenStreetMap and Wikimedia Commons', href: null, detail: 'how a photo taken there is filed. © OpenStreetMap contributors',
  };
  if (subject.readFrom === 'article') return { label: 'Wikipedia', href: article, detail: 'the place’s article' };
  // The house's own article may say nothing of them (ADR-0336). Which of theirs was read is not kept, so none is linked.
  if (subject.readFrom === 'biography') return { label: 'Wikipedia', href: null, detail: `an article about ${subject.label}` };
  // A house's statement is the person's own: where they were born, lived, worked or died (ADR-0293).
  if (subject.readFrom === 'statement' && via === LIFE_HOUSE) {
    return { label: `Wikidata ${subject.item}`, href: wikidataPage(subject.item, undefined), detail: `a statement about ${subject.label}` };
  }
  if (subject.readFrom === 'statement' && place.wikidataItem && WIKIDATA_ITEM.test(place.wikidataItem)) {
    const property = STEP_PROPERTY[via];
    return {
      label: `Wikidata ${place.wikidataItem}`,
      href: wikidataPage(place.wikidataItem, property),
      detail: property ? statementWords(property) : null,
    };
  }
  return null;
}

/** A subject line's proposed value, read as its line reads it; null for any other field. */
function subjectValueOf(line: ReturnType<typeof subjectLineOf>, value: unknown) {
  if (line === 'commemorates') return commemoratesOf(value);
  if (line === 'depicts') return depictsOf(value);
  return null;
}

/**
 * Where a field's proposed value was read: one source, or one per kind of
 * source where a line's subjects were read in different places. Empty where
 * nothing says.
 */
export function readFromOf(field: Pick<ProposedField, 'field' | 'new' | 'evidence'>, place: ReadPlace): ReadFrom[] {
  const line = subjectLineOf(field.field);
  const value = subjectValueOf(line, field.new);
  if (value) {
    // The item the run read is the place's, where its evidence names one.
    const item = field.evidence?.door === 'wikidata' ? field.evidence.of : place.wikidataItem;
    const sources = new Map<string, ReadFrom>();
    for (const subject of value.subjects) {
      const source = subjectSource(subject, value.via, { ...place, wikidataItem: item });
      if (source) sources.set(`${source.label}\u0000${source.detail}`, source);
    }
    if (sources.size > 0) return [...sources.values()];
  }
  const fromEvidence = field.evidence ? evidenceSource(field.evidence) : null;
  return fromEvidence ? [fromEvidence] : [];
}

/** A day as the card's foot says it: "26 Oct 2026". */
function dayWords(isoDay: string): string | null {
  const day = new Date(`${isoDay.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return null;
  return day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * The line under a card's rows: the latest day a value was read, the day the
 * question was first asked where a later run asked it again, and what readers
 * see meanwhile. No run's number: the run stays in the place's history.
 */
export function footLine(fields: readonly Pick<ProposedField, 'evidence'>[], {
  firstAsked, readers,
}: { firstAsked?: string | null; readers: string }): string {
  const read = fields.map(f => f.evidence?.readAt).filter((day): day is string => Boolean(day)).sort().at(-1);
  const readDay = read ? dayWords(read) : null;
  const askedDay = firstAsked ? dayWords(firstAsked) : null;
  return [
    readDay ? `Read ${readDay}.` : '',
    askedDay && askedDay !== readDay ? `First asked ${askedDay}.` : '',
    readers,
  ].filter(Boolean).join(' ');
}
