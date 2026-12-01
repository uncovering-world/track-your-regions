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
 * (`metadata.osm`, ADR-0059 decision 2); every other field of a place a
 * Wikidata run reads is the item's statement for it. A field with no known
 * statement carries none, and the card shows a dash.
 */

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
  countryCodes: 'P17',
  countryNames: 'P17',
  stood: 'P571',
  'metadata.imageCredit': 'P18',
  'metadata.website': 'P856',
  'metadata.wikipediaUrl': 'sitelink',
  'subjects.commemorates': 'P547',
  'subjects.depicts': 'P180',
  'metadata.year': 'P571',
  'metadata.creators': 'P170',
};

/** The field of UNESCO's `whc001` each field the World Heritage run takes from it is read from. */
const WHC001_FIELDS: Readonly<Record<string, string>> = {
  name: 'name_en',
  description: 'short_description_en',
  type: 'category',
  location: 'geo_point_2d',
  countryCodes: 'iso_codes',
  countryNames: 'states_names',
  'heritage.listing': 'date_inscribed',
  'heritage.danger': 'danger_list',
  'heritage.criteria': 'criteria_txt',
  'heritage.area': 'area_hectares',
  'metadata.unescoUrl': 'id_no',
};

const WIKIDATA_ITEM = /^Q[1-9]\d*$/;

/** The run's record of the place, as much of it as says where a field came from. */
export interface EvidenceRecord {
  sourceId: number;
  externalId: string;
  metadata: Record<string, unknown> | null;
}

interface UnescoMark { id?: unknown; readAt?: unknown; facts?: unknown; text?: unknown }
interface OsmMark { extentFrom?: unknown; object?: unknown; readAt?: unknown; extentReadAt?: unknown }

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

/**
 * Where the run read `field` of the place it recorded, or null where nothing
 * says. `wikidataReadAt` is the day the run read its Wikidata answers.
 */
export function fieldEvidence(field: string, record: EvidenceRecord, wikidataReadAt: string): FieldEvidence | null {
  const metadata = record.metadata ?? {};
  if (field === 'boundary') return outlineEvidence(metadata.osm as OsmMark | undefined);
  if (record.sourceId === UNESCO_SOURCE_ID) {
    const fromUnesco = unescoEvidence(field, metadata.unesco as UnescoMark | undefined);
    if (fromUnesco) return fromUnesco;
  }
  const item = WIKIDATA_ITEM.test(record.externalId) ? record.externalId : metadata.wikidataQid;
  const statement = statementOf(WIKIDATA_STATEMENTS, field);
  if (typeof item !== 'string' || !WIKIDATA_ITEM.test(item) || !statement) return null;
  return { door: 'wikidata', of: item, statement, readAt: wikidataReadAt };
}

/** The fields of a change set, each with where it was read. */
export function withEvidence<T extends { field: string; evidence?: FieldEvidence }>(
  fields: T[], record: EvidenceRecord, wikidataReadAt: string,
): T[] {
  return fields.map(change => {
    const evidence = fieldEvidence(change.field, record, wikidataReadAt);
    return evidence ? { ...change, evidence } : change;
  });
}

type Evidenced = { field: string; evidence?: FieldEvidence };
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
