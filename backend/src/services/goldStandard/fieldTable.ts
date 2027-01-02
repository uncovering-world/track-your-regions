/**
 * The gold's field table (#3249, ADR-0270 decision 2): one line per field of the
 * catalogue's model, which the gold standard is written in, checked by and
 * compared through. Nothing else lists the model's fields beside it: the
 * registry beside the gold files (`registry.generated.json`) is written from it,
 * the gold file's schema is built from it, and the comparison reads it.
 *
 * The target model's snapshot of 2026-11-28 (`docs/research/2026-11-28-catalogue-target-model/fields.ts`)
 * seeded it, and a model change updates the line of the field it changes (decision 6).
 * A line the snapshot does not hold, or holds otherwise, names the decision it
 * stands on.
 *
 * Each line gives the field's model shape (datatype, scope, many, timed, its
 * domain) and the gold's columns:
 * - `goldClass`: `strict`, stated whole, so a catalogue value beyond it or other
 *   than it is an extraction error; `acceptable`, several values equally right, so
 *   one the gold says nothing of goes to review; `machinery`, a means of the
 *   pipeline the gold never states (`docs/tech/gold-standard.md` § Field classes);
 * - `model`: whether the model stores the field or derives it from others;
 * - `gold`: whether the gold writes it in the model's shape or, where the model reads
 *   it from other facts, as an observation of what a traveller meets (decision 7);
 * - `version`: raised by a change of the field's meaning that keeps its name and
 *   shape, so a city that declared the old one is refused until its values are
 *   migrated or its declaration withdrawn (decision 6);
 * - `live`: how the live catalogue holds the field, its tables and columns, or
 *   null where it does not hold it yet, or where the field is machinery and
 *   nothing reads it; `note` says why a field the model names is not held.
 */

export const DATATYPES = [
  'text', 'code', 'number', 'place', 'work', 'item', 'geometry', 'picture', 'url', 'country', 'region', 'concept', 'none',
] as const;
export type Datatype = (typeof DATATYPES)[number];

export type Scope = 'place' | 'work' | 'any' | 'membership' | 'place_or_kind' | 'any_or_kind' | 'work_in_kind';

/** What bounds a value beyond its datatype, and the roles and reasons a statement may carry (the snapshot's `Domain`). */
export interface Domain {
  readonly codes?: readonly string[];
  readonly min?: number;
  readonly integer?: true;
  readonly geometry?: readonly string[];
  readonly pattern?: string;
  readonly kindTypes?: true;
  readonly kindKey?: number;
  readonly trimmed?: true;
  readonly textMatches?: readonly string[];
  readonly textRefuses?: readonly string[];
  readonly freeRole?: number;
  readonly rolePattern?: string;
  readonly roles?: readonly (string | null)[];
  readonly ordinalRoles?: readonly string[];
  readonly monthsRoles?: readonly (string | null)[];
  readonly reasons?: readonly string[];
  readonly readings?: string;
  readonly unnamedEnd?: true;
  /** a statement may say that its value is only probable: `attributed: true` (ADR-0320) */
  readonly attributable?: true;
  /** a work may name a place here: a museum's cast, the work it is one of several casts of (ADR-0145) */
  readonly placeToo?: true;
}

export interface FieldLine {
  readonly datatype: Datatype;
  readonly scope: Scope;
  readonly many: boolean;
  readonly timed: boolean;
  readonly roleIsKey?: true;
  readonly domain?: Domain;
  readonly goldClass: 'strict' | 'acceptable' | 'machinery';
  readonly model: 'stores' | 'derives';
  readonly gold: 'shape' | 'observation';
  readonly version: number;
  readonly live: string | null;
  readonly note?: string;
}

const MONTH_DAY = '(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?';
/** A window of the year: MM[-DD]/MM[-DD], `~` for one that shifts year to year. */
export const SEASON_WINDOW = `${MONTH_DAY}/${MONTH_DAY}~?`;

export const GOLD_FIELDS: Readonly<Record<string, FieldLine>> = {
  name: {
    datatype: 'text', scope: 'any', many: false, timed: true, domain: { trimmed: true, textRefuses: ['^Q[1-9][0-9]*$','^[0-9]+[a-z]*(-([0-9]{3}[A-Za-z]*|[0-9]+[A-Za-z]+)( [0-9]+)?(#[1-9][0-9]*)?|#[1-9][0-9]*)$','^(node|way|relation)/[1-9][0-9]*$','<[^>]*>'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'experiences.name, treasures.name; one name, held with no period',
  },
  alias: {
    datatype: 'text', scope: 'any', many: true, timed: true,
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'experiences.name_local holds names by language, which no reader is shown: no alias list',
  },
  description: {
    datatype: 'text', scope: 'place', many: false, timed: false, domain: { reasons: ['adapted-from-unesco','own'] },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'experiences.description; its reason from descriptionSourceSql and descriptionAdaptedSql',
  },
  subtitle: {
    datatype: 'text', scope: 'any', many: false, timed: false,
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'experiences.subtitle',
  },
  picture: {
    datatype: 'picture', scope: 'any', many: false, timed: false,
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'experiences.image_url, treasures.image_url: a Commons file',
  },
  wikipedia_url: {
    datatype: 'url', scope: 'any', many: false, timed: false, domain: { textMatches: ['^https://[a-z][a-z0-9-]*\\.(m\\.)?wikipedia\\.org/wiki/[^\\s]+$'] },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'experiences.metadata wikipediaUrl, treasures.wikipedia_url',
  },
  website: {
    datatype: 'url', scope: 'place', many: true, timed: false, domain: { textRefuses: ['^https?://whc\\.unesco\\.org(/|$)'] },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'experiences.metadata website: one value',
  },
  address: {
    datatype: 'text', scope: 'place', many: false, timed: false, domain: { trimmed: true },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  shape: {
    datatype: 'code', scope: 'place', many: false, timed: false, domain: { codes: ['point','area','line','none'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'experiences.shape',
  },
  location: {
    datatype: 'geometry', scope: 'place', many: false, timed: true, domain: { geometry: ['POINT'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'experiences.location: today\'s point; a past one is a place_periods row of says \'sited\'',
  },
  outline: {
    datatype: 'geometry', scope: 'place', many: false, timed: false, domain: { geometry: ['POLYGON','MULTIPOLYGON'] },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'record_geometries of role outline: the OpenStreetMap objects it was read from (object_refs)',
  },
  line: {
    datatype: 'geometry', scope: 'place', many: false, timed: false, domain: { geometry: ['LINESTRING','MULTILINESTRING'] },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'record_geometries of role line: the OpenStreetMap objects it was read from (object_refs)',
  },
  length_km: {
    datatype: 'number', scope: 'place', many: false, timed: false, domain: { min: 0 },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'source_records.reported_length_m exists and nothing writes it',
  },
  stop: {
    datatype: 'geometry', scope: 'place', many: true, timed: false, domain: { geometry: ['POINT'] },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  arrival_point: {
    datatype: 'geometry', scope: 'place', many: true, timed: false, domain: { geometry: ['POINT'], roles: ['entrance','visitor_centre','ticket_office','trailhead','landing'], trimmed: true, textRefuses: ['^$'] },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  country: {
    datatype: 'country', scope: 'any', many: true, timed: false,
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  placed_in: {
    datatype: 'region', scope: 'place', many: true, timed: true, domain: { monthsRoles: [null] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'experience_regions holds the regions a place\'s ground falls in, derived and named by a world view; no stated region',
  },
  hidden_in: {
    datatype: 'region', scope: 'place', many: true, timed: false,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  held_in: {
    datatype: 'region', scope: 'place', many: true, timed: true,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'experience_relations of relation held_at to a region exists and nothing writes it',
  },
  claimed_by: {
    datatype: 'country', scope: 'place', many: true, timed: true,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'derived only, from the attributions of a party\'s point of view',
  },
  osm_tag: {
    datatype: 'code', scope: 'place', many: true, timed: false,
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  stood: {
    datatype: 'none', scope: 'any_or_kind', many: false, timed: true, domain: { reasons: ['destroyed','demolished','removed','collapsed','closed'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'place_periods of says \'stood\', the place\'s (kind_id null) or a kind\'s, with its ending',
  },
  closure: {
    datatype: 'none', scope: 'place_or_kind', many: false, timed: true,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'place_periods of says \'closed\', the whole place\'s (part null)',
  },
  season: {
    datatype: 'code', scope: 'place_or_kind', many: true, timed: true, domain: { pattern: '^(open|held|closed):(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?/(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?~?$' },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'place_seasons: windows of months the whole place (part null) is open in, with no period',
  },
  season_rule: {
    datatype: 'text', scope: 'place_or_kind', many: false, timed: true,
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  occurrence: {
    datatype: 'none', scope: 'place', many: false, timed: true,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'place_periods of says \'held\'',
  },
  construction: {
    datatype: 'none', scope: 'place', many: false, timed: true,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'no period says construction',
  },
  use: {
    datatype: 'text', scope: 'place', many: true, timed: true, domain: { unnamedEnd: true },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'place_periods of says \'used\', the use named in what',
  },
  access: {
    datatype: 'code', scope: 'place', many: false, timed: true, domain: { codes: ['open','restricted','none'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  visible: {
    datatype: 'code', scope: 'place', many: false, timed: false, domain: { codes: ['something','unknown','nothing'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'source_records.visitor_finds exists and nothing writes it',
  },
  replaced_by: {
    datatype: 'place', scope: 'place', many: false, timed: false,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'a curator states it (experience_relations, ADR-0351); the comparison does not read it yet',
  },
  replica_of: {
    datatype: 'place', scope: 'place', many: false, timed: false,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'experience_relations exists and nothing writes it',
  },
  is_class: {
    datatype: 'none', scope: 'place', many: false, timed: false,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null, note: 'experiences.class_item exists and nothing writes it',
  },
  part_of: {
    datatype: 'place', scope: 'place', many: true, timed: true, domain: { roles: ['component','member','feature','section','copy','seen_here'], ordinalRoles: ['member'], monthsRoles: ['seen_here'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'experience_parts (whole_id, reason): the roles component, copy and section, with no period',
  },
  component_ref: {
    datatype: 'code', scope: 'place', many: false, timed: false, domain: { pattern: '^[0-9]+[a-z]*(-[0-9]+[A-Za-z]*( [0-9]+)?)?$' },
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  // no role only_inside: a place seen only inside another is its `feature` (#3181)
  within: {
    datatype: 'place', scope: 'place', many: true, timed: false,
    goldClass: 'strict', model: 'derives', gold: 'shape', version: 1,
    live: 'experience_lies_within: derived from ground, and from a stated within',
  },
  commemorates: {
    datatype: 'item', scope: 'any', many: true, timed: false, domain: { freeRole: 60, readings: 'commemorates' },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'experience_subjects of line \'commemorates\': a place\'s only',
  },
  depicts: {
    datatype: 'item', scope: 'any', many: true, timed: false, domain: { freeRole: 60, readings: 'depicts' },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'experience_subjects of line \'depicts\': a place\'s only',
  },
  dedicated_to: {
    datatype: 'item', scope: 'any', many: true, timed: false,
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  listed: {
    datatype: 'none', scope: 'membership', many: false, timed: true,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'record_listings of the membership',
  },
  danger: {
    datatype: 'none', scope: 'membership', many: false, timed: true, domain: { kindKey: 1 },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'record_danger_periods of the World Heritage membership',
  },
  criterion: {
    datatype: 'code', scope: 'membership', many: true, timed: false, domain: { kindKey: 1, codes: ['i','ii','iii','iv','v','vi','vii','viii','ix','x'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'record_heritage_inscriptions.criteria',
  },
  area_ha: {
    datatype: 'number', scope: 'membership', many: false, timed: false, domain: { kindKey: 1, min: 0 },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'record_heritage_inscriptions.area_ha',
  },
  buffer_ha: {
    datatype: 'number', scope: 'membership', many: false, timed: false, domain: { kindKey: 1, min: 0 },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  buffer_outline: {
    datatype: 'geometry', scope: 'membership', many: false, timed: false, domain: { kindKey: 1, geometry: ['POLYGON','MULTIPOLYGON'] },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'record_geometries of role buffer, of the World Heritage membership',
  },
  admission: {
    datatype: 'code', scope: 'membership', many: false, timed: false, domain: { codes: ['admitted','refused'] },
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  type: {
    datatype: 'code', scope: 'membership', many: false, timed: false, domain: { kindTypes: true },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'source_records.type of the membership',
  },
  tier: {
    datatype: 'code', scope: 'membership', many: false, timed: false, domain: { codes: ['world','surroundings','regional'] },
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  crowding: {
    datatype: 'code', scope: 'membership', many: false, timed: false, domain: { codes: ['list','shadow'] },
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  editions: {
    datatype: 'number', scope: 'any', many: false, timed: false, domain: { min: 0, integer: true },
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  readers: {
    datatype: 'number', scope: 'any', many: false, timed: false, domain: { min: 0 },
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  guide_editions: {
    datatype: 'number', scope: 'place', many: false, timed: false, domain: { min: 0, integer: true },
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  held_at: {
    datatype: 'place', scope: 'any', many: true, timed: true, domain: { roles: [null,'loan'], reasons: ['wikipedia-shelf'] },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'experience_treasures with experience_treasure_periods: no role loan',
  },
  // a maker held by attribution carries the mark `attributed` (ADR-0320 decision 1, #3645)
  maker: {
    datatype: 'text', scope: 'any', many: true, timed: false, domain: { roles: [null,'creator','architect','artist','builder','designer'], attributable: true },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 2,
    live: 'experience_makers (a place\'s, with roles, and its attributed); treasures.artists (a work\'s, names only) and attributed_artists',
  },
  work_type: {
    datatype: 'code', scope: 'work', many: false, timed: false,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'treasures.treasure_type: a Wikidata class\'s label',
  },
  copy_of: {
    datatype: 'work', scope: 'any', many: false, timed: false, domain: { roles: [null,'version'], placeToo: true },
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  iconic: {
    datatype: 'none', scope: 'work', many: false, timed: false,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'treasures.is_iconic',
  },
  kind_answer: {
    datatype: 'none', scope: 'work_in_kind', many: false, timed: false,
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  found_at: {
    datatype: 'place', scope: 'work', many: false, timed: false,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'find_site_links of state confirmed',
  },
  found_at_item: {
    datatype: 'item', scope: 'work', many: false, timed: false,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'treasures.found_at_item',
  },
  list_ordinal: {
    datatype: 'number', scope: 'place', many: false, timed: false, domain: { min: 1, integer: true },
    goldClass: 'machinery', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  classified_as: {
    datatype: 'concept', scope: 'any', many: true, timed: false, roleIsKey: true, domain: { rolePattern: '^P[1-9][0-9]*$' },
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: null,
  },
  // a ruin is a period of the place (ADR-0267 decision 1)
  ruined: {
    datatype: 'none', scope: 'place', many: true, timed: true,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'place_periods of says \'ruined\'',
  },
  // an institution's own beginning, apart from its house's (#3105); acceptable, since a museum's collection,
  // decree and first opening are each called its founding
  founded: {
    datatype: 'none', scope: 'place', many: false, timed: true,
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'place_periods of says \'founded\': one date, with no end',
  },
  // when a work was made (ADR-0306): `from` alone is one date, `from` and `until` the range its source gives;
  // acceptable, since a museum's label and Wikidata may each date one work their own way
  made: {
    datatype: 'none', scope: 'work', many: false, timed: true,
    goldClass: 'acceptable', model: 'stores', gold: 'shape', version: 1,
    live: 'treasures.made_*: one date, or a first and a last (made_until_*)',
  },
  // a period of a place of worship's condition, held like a ruin (#3133, ADR-0274 decision 1)
  not_in_worship: {
    datatype: 'none', scope: 'place', many: true, timed: true,
    goldClass: 'strict', model: 'stores', gold: 'shape', version: 1,
    live: 'place_periods of says \'secular\'', note: 'a curator sets it; the run of Places of worship sets none (#3254)',
  },
};

/**
 * A field the table renamed or removed, with what became of it, so a gold file or a city's declaration still
 * naming it is told where it went. A rename's migration of the gold files ships in the same change (decision 6).
 */
export const RETIRED_FIELDS: Readonly<Record<string, string>> = {};
