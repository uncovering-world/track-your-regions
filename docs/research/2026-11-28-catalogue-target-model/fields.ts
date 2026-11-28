/**
 * The field registry (#2634): every fact a source or a curator states about a place, a work, or a place in
 * a kind, with the shape of its value. In the repository this is packages/shared/src/fields.ts (@tyr/shared/fields).
 *
 * One declaration for both sides. scripts/db-fields.mjs emits the `fields` rows and the value-domain CHECK of
 * `claim_versions` into db/init/01-schema.sql from this object, and the types below are mapped over the same object,
 * so the database refuses what the type would not allow and no second list is kept beside it (ADR-0065). A kind's type
 * words are @tyr/shared/placeTypes', which the generator joins in for the `type` field: a module of the package
 * imports nothing, not even a sibling.
 *
 * datatype names the value column a version fills. scope says whose fact it is: a place's, a work's, either's
 * ('any'), a place's in one kind ('membership', ADR-0153), or a place's that may also be stated in one kind
 * ('place_or_kind': the Frick's closure as a museum, the Pergamon Altar's as a whole place, ADR-0217 d5; 'any_or_kind' adds
 * a work's own, the Mona Lisa's 1503). many:
 * several values are shown at once, and combine says how two sources' sets meet: 'union' shows both, 'replace' shows
 * the better-ranked source's set alone; otherwise one value per record and day, and a single field's statement
 * key is a slot ('' or an ordinal). timed: a version may carry a period. shown: a reader sees it, so a gated source's
 * new value waits for a curator (ADR-0139). asked: every source's change waits for a curator, gated or not (a
 * place's use: Hagia Sophia's church, mosque, museum, mosque). curatorOnly: no source states it (a crowding pin, a
 * curation control). Every fact about a place or a work is one some source could propose (ADR-0218 d12);
 * the one curation control, crowding, is a curator's alone; and a curator may state any field by hand,
 * with no proposal behind it. reported: a traveller may report it, as a proposal to a
 * curator (the Travellers' reports source: is anything there at a part).
 * domain bounds the value further; a field with no roles takes none, and one with reasons takes only those.
 */

export const DATATYPES = [
  'text', 'code', 'number', 'place', 'work', 'item', 'geometry', 'picture', 'url', 'country', 'region', 'concept', 'none',
] as const;
export type Datatype = (typeof DATATYPES)[number];

// 'work_in_kind': a work's in one kind (a curator's kind answer on the work, #1753)
export const SCOPES = ['place', 'work', 'any', 'membership', 'place_or_kind', 'any_or_kind', 'work_in_kind'] as const;
export type Scope = (typeof SCOPES)[number];

export const COMBINES = ['union', 'replace'] as const;
export type Combine = (typeof COMBINES)[number];

type GeometryType = 'POINT' | 'POLYGON' | 'MULTIPOLYGON' | 'LINESTRING' | 'MULTILINESTRING';

/** What bounds a value beyond its datatype, and the roles and reasons a version may carry. */
export interface Domain {
  readonly codes?: readonly string[];
  readonly min?: number;
  readonly integer?: true;
  readonly geometry?: readonly GeometryType[];
  readonly pattern?: string;
  readonly kindTypes?: true;
  /** the kind the field may be stated in only (the World Heritage list's own facts, kind 1) */
  readonly kindKey?: number;
  /** a text held with its spaces collapsed and trimmed */
  readonly trimmed?: true;
  /** patterns the text must match, and patterns it may not match (case-insensitive) */
  readonly textMatches?: readonly string[];
  readonly textRefuses?: readonly string[];
  /** a free role of at most this many characters, or none (the reason a person or an event is commemorated) */
  readonly freeRole?: number;
  /** a role every version carries, of this pattern (a classification's property: P149) */
  readonly rolePattern?: string;
  readonly roles?: readonly (string | null)[];
  /** the roles whose values may carry an ordinal, their place in an order: an itinerary's stops (#1676) */
  readonly ordinalRoles?: readonly string[];
  /**
   * the roles whose values may carry months (null: a value with no role), when the subject is met there, a window of
   * SEASON_WINDOW's pattern: puffins placed in Iceland, 06/08; seen at Látrabjarg, 05-15/08-15~
   */
  readonly monthsRoles?: readonly (string | null)[];
  readonly reasons?: readonly string[];
  /**
   * the reasons are the steps of the reading that named the subject, its via in @tyr/shared/commemorates (a statement,
   * a category, the article's lead, a war narrowed, a curator's list), which the generator reads, since a module of the
   * package imports nothing
   */
  readonly readings?: 'commemorates' | 'depicts';
  /**
   * a version may name no value when it dates only an end, its start not known: a run's bare end of a use, which no
   * name or start of its own comes with (ADR-0214 d3, ADR-0217 d2)
   */
  readonly unnamedEnd?: true;
}

interface Single {
  readonly many: false;
  readonly combine?: never;
}
interface Many {
  readonly many: true;
  readonly combine: Combine;
}

export type FieldEntry = (Single | Many) & {
  readonly datatype: Datatype;
  readonly scope: Scope;
  readonly timed: boolean;
  readonly shown: boolean;
  readonly asked?: true;
  readonly curatorOnly?: true;
  readonly reported?: true;
  /** the role is part of the value: one item under two properties is two values (Baroque as P149 and as P135) */
  readonly roleIsKey?: true;
  readonly domain?: Domain;
};

export const CRITERIA = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'] as const;

/** Why a place stopped standing (ADR-0217 d2): the Bamiyan Buddhas destroyed, Penn Station demolished. */
export const ENDINGS = ['destroyed', 'demolished', 'removed', 'collapsed', 'closed'] as const;

// today's SOURCE_ID_SHAPES['whc-component']: 823-001B, 540-003a 1, a bare 775; a list line's id is it and the
// line's ordinal (the schema's whc_line scheme, which scripts/db-fields.mjs writes from it)
export const COMPONENT_REF = '^[0-9]+[a-z]*(-[0-9]+[A-Za-z]*( [0-9]+)?)?$';
// a component's reference or a list line's, written where a name goes (1187-005, 383bis-001, 1142-01bis, 540-003a 1,
// 775#1). A bare number or a span of years is a name a work or a memorial may carry (1984, 1914-1918), and stands
const REFERENCE_AS_NAME = '^[0-9]+[a-z]*(-([0-9]{3}[A-Za-z]*|[0-9]+[A-Za-z]+)( [0-9]+)?(#[1-9][0-9]*)?|#[1-9][0-9]*)$';
// a month, with its day where known (ADR-0217 d9: Sceilg Mhichíl from mid-May, 05-15, to September, 09)
const MONTH_DAY = '(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?';
// a window of the year (ADR-0217 d9): from a month, with a day where known, to another, which may wrap over the new
// year; a trailing '~' marks a window that shifts, read as "usually". A season states one, and so does a node of a map
// of the year (map_nodes.season, which scripts/db-fields.mjs writes from it), so the window is spelled once
export const SEASON_WINDOW = MONTH_DAY + '/' + MONTH_DAY + '~?';

/**
 * The shape a place's type gives it when nothing else decides (ADR-0218 d5, default_shape(), which scripts/db-fields.mjs
 * writes from here): a street or a promenade is a line; a bridge, tunnel, dam or aqueduct is a line when the line it
 * holds spans far enough end to end and a point when shorter (the Øresund Bridge; Charles Bridge's 503 m); a square is
 * an area. Each word is one of a kind's type words (@tyr/shared/placeTypes), and the generator refuses one no kind has.
 */
export const TYPE_SHAPES = {
  line: ['street', 'promenade'],
  lineWhenLong: ['bridge', 'tunnel', 'dam', 'aqueduct'],
  area: ['square'],
} as const;

export const FIELDS = {
  // the common fields
  // a name is a name: no id in its place, a Wikidata item's, a World Heritage reference or list line's (Struve Arc
  // 1187-005) or an OpenStreetMap object's (ADR-0210 d4), and no markup
  name: { datatype: 'text', scope: 'any', many: false, timed: true, shown: true, domain: { trimmed: true,
          textRefuses: ['^Q[1-9][0-9]*$', REFERENCE_AS_NAME, '^(node|way|relation)/[1-9][0-9]*$', '<[^>]*>'] } },
  alias: { datatype: 'text', scope: 'any', many: true, combine: 'union', timed: true, shown: true },
  description: { datatype: 'text', scope: 'place', many: false, timed: false, shown: true, domain: { reasons: ['adapted-from-unesco', 'own'] } },
  subtitle: { datatype: 'text', scope: 'any', many: false, timed: false, shown: true },
  picture: { datatype: 'picture', scope: 'any', many: false, timed: false, shown: true },
  wikipedia_url: { datatype: 'url', scope: 'any', many: false, timed: false, shown: true, domain: { textMatches: ['^https://[a-z][a-z0-9-]*\\.(m\\.)?wikipedia\\.org/wiki/[^\\s]+$'] } },
  // the World Heritage portal is linked from the site's card, built from its whc identifier (identifiers, scheme whc),
  // never a website of the place
  website: { datatype: 'url', scope: 'place', many: true, combine: 'union', timed: false, shown: true, domain: { textRefuses: ['^https?://whc\\.unesco\\.org(/|$)'] } },
  // the street address a guidebook prints under the name, without the town or country the card names already (#1193:
  // Groeningemuseum, Dijver 12): Wikidata's P6375, else P669 with P670, else OpenStreetMap's addr:* tags under its
  // credit, each in its language; stated by the runs of the kinds whose places have a door (an art museum, a museum of
  // finds, a place of worship; a monument's street or square), never by a World Heritage, an excavation's or a
  // natural site's run
  address: { datatype: 'text', scope: 'place', many: false, timed: false, shown: true, domain: { trimmed: true } },
  // the ground (ADR-0218)
  shape: { datatype: 'code', scope: 'place', many: false, timed: false, shown: true, domain: { codes: ['point', 'area', 'line', 'none'] } },
  location: { datatype: 'geometry', scope: 'place', many: false, timed: true, shown: true, domain: { geometry: ['POINT'] } },
  outline: { datatype: 'geometry', scope: 'place', many: false, timed: false, shown: true, domain: { geometry: ['POLYGON', 'MULTIPOLYGON'] } },
  line: { datatype: 'geometry', scope: 'place', many: false, timed: false, shown: true, domain: { geometry: ['LINESTRING', 'MULTILINESTRING'] } },
  // a line's length as its source states it, in km (the line is a drawing for the map, the length the source's):
  // a walk's kilometres are capped at it, and uncapped where no source states one (section_length_km)
  length_km: { datatype: 'number', scope: 'place', many: false, timed: false, shown: true, domain: { min: 0 } },
  stop: { datatype: 'geometry', scope: 'place', many: true, combine: 'replace', timed: false, shown: true, domain: { geometry: ['POINT'] } },
  // ADR-0218 d7: where a traveller arrives (Yellowstone's North Entrance), its role and its name (the version's text);
  // proposed by a source, answered by a curator, a confirmed one shown; the main one is the curators' rank (of two,
  // which a merge can leave, the older one: navigation_point()), and the pin never moves to one. Each
  // source's points are shown beside the others'
  arrival_point: { datatype: 'geometry', scope: 'place', many: true, combine: 'union', timed: false, shown: true, asked: true,
                   domain: { geometry: ['POINT'], roles: ['entrance', 'visitor_centre', 'ticket_office', 'trailhead', 'landing'],
                             trimmed: true, textRefuses: ['^$'] } },
  // a country a source names (Wikidata's P17, a list's state party): a statement placement reads, never a column of
  // the place, the region or the division (#2135). Its value is a key of the country registry; what
  // country the ground is in is the release's attribution under a point of view, and a named country the ground's
  // leaves are not given is asked (the Aras chapel). The datatype's CHECK holds the key's form (CountryKey below)
  country: { datatype: 'country', scope: 'any', many: true, combine: 'replace', timed: false, shown: true },
  // a placement may carry the months its subject is met there (a species: puffins in Iceland, June to August)
  placed_in: { datatype: 'region', scope: 'place', many: true, combine: 'union', timed: true, shown: true, domain: { monthsRoles: [null] } },
  hidden_in: { datatype: 'region', scope: 'place', many: true, combine: 'union', timed: false, shown: true },
  held_in: { datatype: 'region', scope: 'place', many: true, combine: 'union', timed: true, shown: true },
  // a country that claims the place, beside the one the release's attribution gives it (Olivenza, held by Spain since
  // 1801 and claimed by Portugal under the Congress of Vienna, 1815): a card says so, and a point of view of the
  // claimant reads it
  claimed_by: { datatype: 'country', scope: 'place', many: true, combine: 'union', timed: true, shown: true },
  osm_tag: { datatype: 'code', scope: 'place', many: true, combine: 'union', timed: false, shown: false },
  // time (ADR-0217)
  stood: { datatype: 'none', scope: 'any_or_kind', many: false, timed: true, shown: true, domain: { reasons: ENDINGS } },
  // a closure, a season and a use are proposals of every source (ADR-0217 d9, and its alternative refused: "write what
  // a source proposes for a use, a closure or a museum's closing without a curator")
  closure: { datatype: 'none', scope: 'place_or_kind', many: false, timed: true, shown: true, asked: true },
  // a window from one month, with a day where known, to another, which may wrap over the new year (ADR-0217 d9): open
  // (Sceilg Mhichíl, open:05-15/09), held (the Gion Matsuri, held:07-01/07-31) or closed (a pass shut over the
  // winter); '~' marks a window that shifts, read as "usually"
  season: { datatype: 'code', scope: 'place_or_kind', many: true, combine: 'replace', timed: true, shown: true, asked: true,
            domain: { pattern: '^(open|held|closed):' + SEASON_WINDOW + '$' } },
  season_rule: { datatype: 'text', scope: 'place_or_kind', many: false, timed: true, shown: true, asked: true },
  occurrence: { datatype: 'none', scope: 'place', many: false, timed: true, shown: true },
  // a place being built (#2008): the Sagrada Família since 1882
  construction: { datatype: 'none', scope: 'place', many: false, timed: true, shown: true },
  // a named use (Hagia Sophia's church, mosque, museum, mosque), or the end of one whose name and start a source does
  // not give (ADR-0217 d2), which a curator names, corrects or refuses
  use: { datatype: 'text', scope: 'place', many: true, combine: 'replace', timed: true, shown: true, asked: true, domain: { unnamedEnd: true } },
  access: { datatype: 'code', scope: 'place', many: false, timed: true, shown: true, domain: { codes: ['open', 'restricted', 'none'] } },
  visible: { datatype: 'code', scope: 'place', many: false, timed: false, shown: true, reported: true, domain: { codes: ['something', 'unknown', 'nothing'] } },
  replaced_by: { datatype: 'place', scope: 'place', many: false, timed: false, shown: true },
  // a copy is a curator's call (#2581): Wikidata's "based on" makes the Taj Mahal no copy of Humayun's Tomb
  replica_of: { datatype: 'place', scope: 'place', many: false, timed: false, shown: true, asked: true },
  // what a place is
  is_class: { datatype: 'none', scope: 'place', many: false, timed: false, shown: true },
  // a member may carry its ordinal: the Golden Triangle's stops, Delhi, Agra and Jaipur in that order (#1676). A route's
  // own stops are its stop geometries, never part_of (#1948). Toward a class object (ADR-0218 d9) two roles: member,
  // the place is one of them (Noratus, made of khachkars; Su Nuraxi, one nuraghe), so its tick is a sighting of the
  // class; seen_here, one can be seen here (a museum holding one khachkar; Látrabjarg's puffins), whose tick sees
  // nothing by itself and which answers "where?" for a tick on the class, with its months
  part_of: { datatype: 'place', scope: 'place', many: true, combine: 'union', timed: true, shown: true,
             domain: { roles: ['component', 'member', 'feature', 'section', 'copy', 'seen_here'], ordinalRoles: ['member'],
                       monthsRoles: ['seen_here'] } },
  component_ref: { datatype: 'code', scope: 'place', many: false, timed: false, shown: false, domain: { pattern: COMPONENT_REF } },
  // a place standing inside another that no outline shows it in, or that no point may put it in (the Praetorium
  // of Cologne, a component of the Lower German Limes, inside the Archaeological Zone); a "no value" is a curator's
  // refusal of a lies-within (#2125). Read by settle step 7 into lies_within (basis 'stated'). The role
  // only_inside: the place is seen only inside the other (the Praetorium, on the Zone's underground route), so a visit to
  // the other is a visit to it, and a World Heritage component carries the other into its kinds (settle step 4)
  within: { datatype: 'place', scope: 'place', many: true, combine: 'union', timed: false, shown: true,
            domain: { roles: [null, 'only_inside'] } },
  // the reason a subject was named is the step that read it (Shaheed Minar's language martyrs, read from the lead)
  commemorates: { datatype: 'item', scope: 'any', many: true, combine: 'union', timed: false, shown: true,
                  domain: { freeRole: 60, readings: 'commemorates' } },
  depicts: { datatype: 'item', scope: 'any', many: true, combine: 'union', timed: false, shown: true,
             domain: { freeRole: 60, readings: 'depicts' } },
  dedicated_to: { datatype: 'item', scope: 'any', many: true, combine: 'union', timed: false, shown: true },
  // a place in a kind
  // a list's dates, in whichever kind keeps one
  listed: { datatype: 'none', scope: 'membership', many: false, timed: true, shown: true },
  danger: { datatype: 'none', scope: 'membership', many: false, timed: true, shown: true, domain: { kindKey: 1 } },
  criterion: { datatype: 'code', scope: 'membership', many: true, combine: 'replace', timed: false, shown: true, domain: { kindKey: 1, codes: CRITERIA } },
  area_ha: { datatype: 'number', scope: 'membership', many: false, timed: false, shown: true, domain: { kindKey: 1, min: 0 } },
  buffer_ha: { datatype: 'number', scope: 'membership', many: false, timed: false, shown: true, domain: { kindKey: 1, min: 0 } },
  buffer_outline: { datatype: 'geometry', scope: 'membership', many: false, timed: false, shown: true, domain: { kindKey: 1, geometry: ['POLYGON', 'MULTIPOLYGON'] } },
  admission: { datatype: 'code', scope: 'membership', many: false, timed: false, shown: false, domain: { codes: ['admitted', 'refused'] } },
  type: { datatype: 'code', scope: 'membership', many: false, timed: false, shown: true, domain: { kindTypes: true } },
  tier: { datatype: 'code', scope: 'membership', many: false, timed: false, shown: false, domain: { codes: ['world', 'surroundings', 'regional'] } },
  crowding: { datatype: 'code', scope: 'membership', many: false, timed: false, shown: false, curatorOnly: true, domain: { codes: ['list', 'shadow'] } },
  // fame's signals (ADR-0172)
  editions: { datatype: 'number', scope: 'any', many: false, timed: false, shown: false, domain: { min: 0, integer: true } },
  readers: { datatype: 'number', scope: 'any', many: false, timed: false, shown: false, domain: { min: 0 } },
  guide_editions: { datatype: 'number', scope: 'place', many: false, timed: false, shown: false, domain: { min: 0, integer: true } },
  // works, and what is held where
  // reason 'wikipedia-shelf': placed by a Wikipedia list of the museum's works, which the work's own statements do not
  // name (ADR-0166 d3), and named so on the run's changeset; NULL when the work's statements place it
  held_at: { datatype: 'place', scope: 'any', many: true, combine: 'union', timed: true, shown: true, domain: { roles: [null, 'loan'], reasons: ['wikipedia-shelf'] } },
  maker: { datatype: 'text', scope: 'any', many: true, combine: 'replace', timed: false, shown: true,
           domain: { roles: [null, 'creator', 'architect', 'artist', 'builder', 'designer'] } },
  work_type: { datatype: 'code', scope: 'work', many: false, timed: false, shown: true },
  // a work of its own that copies another: by another hand (no role: the Prado's Mona Lisa), or 'version', a version by
  // its maker (Dance (I) and Dance II). Seeing one is not seeing the other. A cast or an impression of one
  // edition is no copy_of: at a venue it is the edition's one work (ADR-0225 d26), standing as a place a part_of of the
  // role copy of its cast group (ADR-0225 d24)
  copy_of: { datatype: 'work', scope: 'any', many: false, timed: false, shown: true, domain: { roles: [null, 'version'] } },
  iconic: { datatype: 'none', scope: 'work', many: false, timed: false, shown: true },
  // a curator's answer that a work is of a kind (#1753: Lucy, Science & nature museums): each venue holding it
  // is a member of that kind, through the work, wherever it moves; a planned kind's answer waits for the kind
  kind_answer: { datatype: 'none', scope: 'work_in_kind', many: false, timed: false, shown: false, curatorOnly: true },
  found_at: { datatype: 'place', scope: 'work', many: false, timed: false, shown: true },
  // a find site no catalogue place holds (a Wikidata item), until one does
  found_at_item: { datatype: 'item', scope: 'work', many: false, timed: false, shown: true },
  // a place's number in its source's list, where the list is numbered
  list_ordinal: { datatype: 'number', scope: 'place', many: false, timed: false, shown: false, domain: { min: 1, integer: true } },
  // every source's classification of a subject, whatever the property (the structural maps, #2634): its role
  // the property (P149 a style, P135 a movement, P2348 a period, P2596 a culture), its value the item, or a map's node
  // where it has none (a curator's Kerma architecture). A map reads the properties its feeds name; an item no map has
  // answered is asked of the map, never per place
  classified_as: { datatype: 'concept', scope: 'any', many: true, combine: 'union', timed: false, shown: true, roleIsKey: true,
                   domain: { rolePattern: '^P[1-9][0-9]*$' } },
} as const satisfies Record<string, FieldEntry>;

/**
 * The type words of a kind @tyr/shared/placeTypes holds no vocabulary for yet, under its kind id: the canon's special
 * places (kind 10, special_places.csv's kind column). Kind 10's are the kinds of the canon's register of disputed
 * areas (data/disputed-areas/UPDATING.md § Kinds) a special place can have: every one but unclaimed, which D054 makes a
 * region of its own. resolved_recently is a settled dispute that may stay a special place (D048), and de_facto_state
 * an entity the rules do not separate as a region yet that a traveller meets (D041; R023's note). In the repository
 * they move into placeTypes.
 */
export const MODEL_TYPE_VOCABULARIES: Readonly<Record<number, readonly string[]>> = {
  10: ['paper_claim', 'islets_for_maritime_zone', 'occupied_or_annexed', 'lease_or_base', 'no_agreed_boundary', 'line_position', 'own_regime',
       'de_facto_state', 'resolved_recently'],
};

/** A field the registry holds. */
export type FieldName = keyof typeof FIELDS;

/** A GeoJSON geometry, as the claim writer hands it to ST_GeomFromGeoJSON. */
export interface GeometryValue {
  readonly type: string;
  readonly coordinates: unknown;
}

/** An OpenStreetMap object, as the osm id scheme spells it. */
export type OsmObject = `${'node' | 'way' | 'relation'}/${number}`;

/**
 * What an OpenStreetMap version carries as its evidence, printed on the run's changeset and read by no rule: the door
 * that answered it, the layer cut from the planet at its replication timestamp or Overpass asked live at that instant
 * (ADR-0134 d5: one run may use both), and the objects and tags its value was read from (ADR-0059 d2), every way of a
 * line joined from several (ADR-0212 d2: the Øresund Bridge), so the part of the catalogue taken from OpenStreetMap can
 * be named and offered under ODbL. The record hangs on one of the objects.
 */
export interface OsmEvidence {
  readonly door: 'layer' | 'overpass';
  readonly at: string;
  readonly objects: readonly OsmObject[];
  readonly tags: readonly string[];
}

/**
 * The keys of a held picture's credit, read from Commons where the picture is taken (ADR-0043, ADR-0182): the
 * author, the licence's name and link and the file's page are always there (null where Commons says nothing), and
 * whether the licence asks for a credit at all is there once it was read. Declared once: scripts/db-fields.mjs emits
 * is_picture_credit() from these lists, PictureCredit is typed from them, and the backend's ImageCredit and the
 * response's Zod schema read the same declaration. It sits in this module, not in @tyr/shared/pictures, since a
 * module of the package imports nothing (ADR-0065 d2) and PictureValue below is typed from it.
 */
export const PICTURE_CREDIT_KEYS = ['author', 'license', 'licenseUrl', 'detailsUrl'] as const;
export const PICTURE_CREDIT_OPTIONAL_KEYS = ['attributionRequired'] as const;

export type PictureCredit = {
  readonly [K in (typeof PICTURE_CREDIT_KEYS)[number]]: string | null;
} & {
  readonly [K in (typeof PICTURE_CREDIT_OPTIONAL_KEYS)[number]]?: boolean | null;
};

/** A picture is one value with its credit (ADR-0043, ADR-0182). */
export interface PictureValue {
  readonly url: string;
  readonly credit: PictureCredit;
}

type Letter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M' | 'N' | 'O' | 'P' | 'Q' | 'R' | 'S'
  | 'T' | 'U' | 'V' | 'W' | 'X' | 'Y' | 'Z';

/**
 * A key of the country registry: an ISO 3166-1 alpha-2 code, or an x- key for an entry ISO gives none (a de facto
 * state, a retired code's state: x-northern-cyprus, x-czechoslovakia). Never a provider's own code: GADM's Z01 is the
 * loader's to translate, not a country.
 */
export type CountryKey = `${Letter}${Letter}` | `x-${string}`;

interface DatatypeValues {
  text: string;
  code: string;
  number: number;
  place: number;
  work: number;
  item: `Q${number}`;
  geometry: GeometryValue;
  picture: PictureValue;
  url: `http://${string}` | `https://${string}`;
  country: CountryKey;
  region: number;
  // an item, or a map's node (its id) where the concept has none: never both
  concept: `Q${number}` | number;
  none: null;
}

type Entry<F extends FieldName> = (typeof FIELDS)[F];
type CodesOf<F extends FieldName> = Entry<F> extends { readonly domain: { readonly codes: readonly (infer C)[] } } ? C : never;
type UnnamedOf<F extends FieldName> = Entry<F> extends { readonly domain: { readonly unnamedEnd: true } } ? null : never;

/**
 * The value a version of field F holds: the field's codes where its domain lists them, otherwise its datatype's
 * value, or none where the registry lets an end go unnamed. `type` is a string here; the run narrows it with
 * PlaceTypeOf<K> from @tyr/shared/placeTypes.
 */
export type FieldValue<F extends FieldName> = [CodesOf<F>] extends [never] ? DatatypeValues[Entry<F>['datatype']] | UnnamedOf<F> : CodesOf<F>;

/** The role a version of field F may carry: one its domain lists, a property where it takes one, otherwise none. */
export type FieldRole<F extends FieldName> =
  Entry<F> extends { readonly domain: { readonly roles: readonly (infer R)[] } } ? R
  : Entry<F> extends { readonly domain: { readonly rolePattern: string } } ? `P${number}` : null;

/** The role a version of field F may carry months on (null: its value with no role), never where its domain lists none. */
export type MonthsRole<F extends FieldName> =
  Entry<F> extends { readonly domain: { readonly monthsRoles: readonly (infer R)[] } } ? R : never;

/**
 * The reason a version of field F may carry: one its domain lists, otherwise a code of the field's writer (an
 * admission's rule, 'below-the-line', whose figures are the place's statements and whose bar is the run's), never a
 * sentence (claim_versions_reason_check); a curator's own words are the curation log's.
 */
export type FieldReason<F extends FieldName> =
  Entry<F> extends { readonly domain: { readonly reasons: readonly (infer R)[] } } ? R : string;

/** The fields a place in one kind holds. */
export type MembershipField = { [F in FieldName]: Entry<F>['scope'] extends 'membership' ? F : never }[FieldName];

/** The fields no source states. */
export type CuratorOnlyField = { [F in FieldName]: Entry<F> extends { readonly curatorOnly: true } ? F : never }[FieldName];
