/**
 * What a run read a proposed field from (#2650 requirement 3): the door, the
 * item, dataset row or object, the statement, and the day it was read. Kept on
 * each field of the changeset (`experience_sync_change_fields.evidence`) and
 * printed on the curator's card under "What we read about it, and where", so a
 * curator weighing Aqua Virgo's proposed point reads that it is Wikidata
 * Q600139's coordinate (P625), read on 30 November, and can open the
 * statement.
 *
 * Printed, never filtered into: no reader decides anything by it.
 *
 * Built from the run's record of the place, at the border where the run
 * already knows which source said what: the World Heritage run's dataset mark
 * (`metadata.unesco`, ADR-0149) names the fields it took from UNESCO's
 * `whc001`; an outline names the OpenStreetMap object it was drawn from
 * (`metadata.osm`, ADR-0059 decision 2); every field of a place known by its
 * OpenStreetMap object, a marker of a famous person's life (ADR-0277), is that
 * object's tag or its point; every other field of a place a
 * Wikidata run reads is the item's statement for it. A run whose record does
 * not say which item a field was read off names it itself (`readFrom`): the
 * World Heritage run reads a site's picture and article off the item that
 * carries its World Heritage id, which its record of the site does not hold
 * (#2695). A value proposed as cleared, with no statement of its own,
 * carries the record that no longer holds it: Beijing Central Axis's subtitle
 * going to none was read off UNESCO's site 1714. A field with no known
 * statement carries none, and the card shows a dash.
 */

import { isOsmObject } from '@tyr/shared/identifiers';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';

/** The doors a field is read through. */
export const EVIDENCE_DOORS = ['wikidata', 'unesco', 'openstreetmap'] as const;
export type EvidenceDoor = (typeof EVIDENCE_DOORS)[number];

export interface FieldEvidence {
  door: EvidenceDoor;
  /** The Wikidata item (`Q600139`), UNESCO's id of the property (`15`), the OpenStreetMap object (`way/4567`). */
  of: string;
  /** What was read of it: a property (`P625`), the item's label or description, a dataset field, an outline. */
  statement: string;
  /** The day it was read, `YYYY-MM-DD`: a Wikidata subset's dump day where the run read the subset. */
  readAt: string;
}

/** The statement a Wikidata run reads each field of a place from. */
const WIKIDATA_STATEMENTS: Readonly<Record<string, string>> = {
  name: 'label',
  subtitle: 'description',
  type: 'P31',
  imageUrl: 'P18',
  location: 'P625',
  stood: 'P571',
  // A use ends at the latest end the item states that no start follows
  // (`places/lifetime.ts`), or at an end time where it states no lifetime:
  // Malpasset Dam's, read where those ends are stated.
  used: 'P576 and P3999 and P582',
  // An institution's founding: its earliest inception or opening (#3105), or
  // its start time where it states neither.
  founded: 'P571 and P1619 and P580',
  'metadata.imageCredit': 'P18',
  'metadata.website': 'P856',
  'metadata.wikipediaUrl': 'sitelink',
  'subjects.commemorates': 'P547',
  'subjects.depicts': 'P180',
  makers: 'P170 and P84',
  // The item a Wikidata kind's record is: Piazza del Duomo's Places of worship
  // record moving from Q750245 to Q1754247 was read off that record's item.
  'metadata.wikidataQid': 'item',
};

/** The field of UNESCO's `whc001` each field the World Heritage run takes from it is read from. */
const WHC001_FIELDS: Readonly<Record<string, string>> = {
  name: 'name_en',
  description: 'short_description_en',
  type: 'category',
  location: 'geo_point_2d',
  'heritage.listing': 'date_inscribed',
  'heritage.danger': 'danger_list',
  'heritage.criteria': 'criteria_txt',
  'heritage.area': 'area_hectares',
  'metadata.unescoUrl': 'id_no',
};

/** The tag of a marker's OpenStreetMap object each field Famous people's markers write is read from. */
const MARKER_TAGS: Readonly<Record<string, string>> = {
  // Made of whose life it was and what the inscription says they did there (ADR-0281).
  name: 'subject:wikidata and inscription',
  type: 'inscription',
  // Whichever of the two names a file on Commons (`lifeMarkers/picture.ts`).
  imageUrl: 'wikimedia_commons or image',
  location: 'geometry',
  'metadata.imageCredit': 'wikimedia_commons or image',
  'metadata.inscription': 'inscription',
  'subjects.commemorates': 'subject:wikidata',
};

const WIKIDATA_ITEM = /^Q[1-9]\d*$/;

/**
 * Where a Wikidata run read a field, as the run itself names it: the item and
 * the statement, and the day where it is not the run's own (a value offered
 * back from what an earlier run read).
 */
export type WikidataReading = Pick<FieldEvidence, 'of' | 'statement'> & { readAt?: string };

/** The run's record of the place, as much of it as says where a field came from. */
export interface EvidenceRecord {
  sourceId: number;
  externalId: string;
  metadata: Record<string, unknown> | null;
  /** The Wikidata item and statement of each field the run read off an item its record does not hold. */
  readFrom?: Readonly<Record<string, WikidataReading>>;
  /** What the rule read, the photo of Commons it gave the place among it. */
  ruleReads?: { photo?: string } | null;
}

interface UnescoMark { id?: unknown; readAt?: unknown; facts?: unknown; text?: unknown }
interface OsmMark { extentFrom?: unknown; object?: unknown; readAt?: unknown; extentReadAt?: unknown; photo?: unknown }

/** The statement a field is read from by its name, the local names under their language. */
function statementOf(table: Readonly<Record<string, string>>, field: string): string | undefined {
  if (field.startsWith('nameLocal.')) return table === WHC001_FIELDS ? `name_${field.slice('nameLocal.'.length)}` : 'label';
  return Object.hasOwn(table, field) ? table[field] : undefined;
}

/** The outline's object, where OpenStreetMap drew it. */
function outlineEvidence(osm: OsmMark | undefined): FieldEvidence | null {
  const of = typeof osm?.extentFrom === 'string' ? osm.extentFrom : null;
  const readAt = typeof osm?.extentReadAt === 'string' ? osm.extentReadAt : osm?.readAt;
  if (!of || typeof readAt !== 'string') return null;
  return { door: 'openstreetmap', of, statement: 'outline', readAt: readAt.slice(0, 10) };
}

/** A field the World Heritage run took from UNESCO's dataset, by its mark. */
function unescoEvidence(field: string, mark: UnescoMark | undefined): FieldEvidence | null {
  if (!mark || typeof mark.id !== 'string' || typeof mark.readAt !== 'string') return null;
  const taken = [...(Array.isArray(mark.facts) ? mark.facts : []), ...(Array.isArray(mark.text) ? mark.text : [])];
  const base = field.startsWith('nameLocal.') ? 'nameLocal' : field;
  const statement = statementOf(WHC001_FIELDS, field);
  if (!taken.includes(base) || !statement) return null;
  return { door: 'unesco', of: mark.id, statement, readAt: mark.readAt.slice(0, 10) };
}

/** What a marker with no words is told by a photo instead (ADR-0294), which is no tag of its object. */
const TOLD_BY_PHOTO: ReadonlySet<string> = new Set(['name', 'type']);

/** What comes of the picture, which no source names where the run took it from the copy of Commons (`lifeMarkers/placePhotos.ts`). */
const OF_THE_PICTURE: ReadonlySet<string> = new Set(['imageUrl', 'metadata.imageCredit']);

/** A field of a place known by its OpenStreetMap object: the object's tag, as of the day the layer read is current to. */
function markerEvidence(field: string, of: string, mark: OsmMark | undefined): FieldEvidence | null {
  if (!Object.hasOwn(MARKER_TAGS, field) || typeof mark?.readAt !== 'string') return null;
  if (mark.photo !== undefined && TOLD_BY_PHOTO.has(field)) return null;
  return { door: 'openstreetmap', of, statement: MARKER_TAGS[field], readAt: mark.readAt.slice(0, 10) };
}

/**
 * Where the run read `field` of the place it recorded, or null where nothing
 * says. `wikidataReadAt` is the day the run read its Wikidata answers.
 */
export function fieldEvidence(field: string, record: EvidenceRecord, wikidataReadAt: string): FieldEvidence | null {
  const metadata = record.metadata ?? {};
  if (field === 'boundary') return outlineEvidence(metadata.osm as OsmMark | undefined);
  if (record.ruleReads?.photo !== undefined && OF_THE_PICTURE.has(field)) return null;
  const named = record.readFrom && Object.hasOwn(record.readFrom, field) ? record.readFrom[field] : undefined;
  if (named && WIKIDATA_ITEM.test(named.of)) {
    return { door: 'wikidata', of: named.of, statement: named.statement, readAt: named.readAt ?? wikidataReadAt };
  }
  if (record.sourceId === UNESCO_SOURCE_ID) {
    const fromUnesco = unescoEvidence(field, metadata.unesco as UnescoMark | undefined);
    if (fromUnesco) return fromUnesco;
  }
  if (isOsmObject(record.externalId)) return markerEvidence(field, record.externalId, metadata.markerObject as OsmMark | undefined);
  const item = WIKIDATA_ITEM.test(record.externalId) ? record.externalId : metadata.wikidataQid;
  const statement = statementOf(WIKIDATA_STATEMENTS, field);
  if (typeof item !== 'string' || !WIKIDATA_ITEM.test(item) || !statement) return null;
  return { door: 'wikidata', of: item, statement, readAt: wikidataReadAt };
}

/** A field of a change set: its name, the value proposed, and where it was read. */
type Evidenced = { field: string; new?: unknown; evidence?: FieldEvidence };

/**
 * The record itself, as what a cleared value was read off: UNESCO's site by its
 * mark, or the Wikidata item the record is. Null where the record names neither.
 */
function recordEvidence(record: EvidenceRecord, wikidataReadAt: string): FieldEvidence | null {
  const mark = record.metadata?.unesco as UnescoMark | undefined;
  if (record.sourceId === UNESCO_SOURCE_ID && typeof mark?.id === 'string' && typeof mark.readAt === 'string') {
    return { door: 'unesco', of: mark.id, statement: 'id_no', readAt: mark.readAt.slice(0, 10) };
  }
  const item = WIKIDATA_ITEM.test(record.externalId) ? record.externalId : record.metadata?.wikidataQid;
  if (typeof item !== 'string' || !WIKIDATA_ITEM.test(item)) return null;
  return { door: 'wikidata', of: item, statement: 'item', readAt: wikidataReadAt };
}

/** The fields of a change set, each with where it was read. */
export function withEvidence<T extends Evidenced>(
  fields: T[], record: EvidenceRecord, wikidataReadAt: string,
): T[] {
  return fields.map(change => {
    // A side that holds none of a value leaves it out (`changeRecorder.ts`).
    const cleared = 'new' in change && (change.new === null || change.new === undefined);
    const evidence = fieldEvidence(change.field, record, wikidataReadAt)
      ?? (cleared ? recordEvidence(record, wikidataReadAt) : null);
    return evidence ? { ...change, evidence } : change;
  });
}

type EvidencedChangeSet = { changedFields: Evidenced[]; curatedConflicts: Evidenced[]; heldFields: Evidenced[] };

/**
 * A run's outcome for a place with every field its change set proposes,
 * conflicts and holds carrying what it was read from. `readAt` is the day the
 * run read its Wikidata answers (`SyncRunContext.readAt`); absent, today.
 */
export function withReadings<O extends { changeSet: EvidencedChangeSet }>(
  outcome: O, record: EvidenceRecord, readAt: string | undefined,
): O {
  const day = readAt ?? new Date().toISOString().slice(0, 10);
  const { changeSet } = outcome;
  return {
    ...outcome,
    changeSet: {
      ...changeSet,
      changedFields: withEvidence(changeSet.changedFields, record, day),
      curatedConflicts: withEvidence(changeSet.curatedConflicts, record, day),
      heldFields: withEvidence(changeSet.heldFields, record, day),
    },
  };
}
