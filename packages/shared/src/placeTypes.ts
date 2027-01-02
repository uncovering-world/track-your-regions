/**
 * The types each kind files a place under, and the word a reader sees for each
 * (#2319).
 *
 * A type is a distinction inside a kind whose members a traveller still browses
 * together (ADR-0045): a tower is a pagoda, a minaret or a clock tower before a
 * tower; a square or a street is a stairway, a square, a promenade or a street.
 * The run writes the value onto a membership, and the reader filters by it and
 * names it. A kind's vocabulary is closed, and no two kinds share a value, so a
 * value alone says which kind's vocabulary it belongs to.
 *
 * One declaration for both sides, because the value and its word are one fact:
 * a type the run starts writing with no word beside it would reach a chip as its
 * raw spelling (`lock-flight`), and a word kept apart from the run's list drifts
 * from it with nothing to say so. Each entry carries both, so a type cannot be
 * declared without its word. The backend derives the type it writes from these
 * lists; the reader's options, labels and the review card's explanations read
 * them (`frontend/src/utils/experienceTypes.ts`).
 *
 * The order is the one a kind reads its types in where it reads them in order:
 * Towers, Bridges & engineering marvels, Squares & streets and Parks & gardens
 * file a place under the first type its classes name, so the Pont du Gard, an
 * aqueduct and a bridge, is an aqueduct. A curator's list of options shows the
 * same order. A kind that decides its type another way keeps the order a
 * curator reads best.
 */

/** A type a kind files a place under, and the word a reader sees for it. */
export interface PlaceTypeEntry {
  readonly value: string;
  readonly label: string;
}

/** Cultural, natural or mixed: which criteria a World Heritage site meets. */
export const WORLD_HERITAGE_TYPES = [
  { value: 'cultural', label: 'Cultural' },
  { value: 'natural', label: 'Natural' },
  { value: 'mixed', label: 'Mixed' },
] as const satisfies readonly PlaceTypeEntry[];

/**
 * What a work is (#2279): a religious statue shows a deity, Christ, Mary, the
 * Buddha, a bodhisattva or a saint; a roadside giant is an everyday thing
 * built huge to be stopped at; installation and land art is made of a place
 * or of things set out in it. A sculpture is everything else.
 */
export const PUBLIC_ART_TYPES = [
  { value: 'sculpture', label: 'Sculpture' },
  { value: 'religious-statue', label: 'Religious statue' },
  { value: 'equestrian-statue', label: 'Equestrian statue' },
  { value: 'fountain', label: 'Fountain' },
  { value: 'street-art', label: 'Street art' },
  { value: 'clock', label: 'Clock' },
  { value: 'installation', label: 'Installation and land art' },
  { value: 'roadside-giant', label: 'Roadside giant' },
] as const satisfies readonly PlaceTypeEntry[];

export const PLACES_OF_WORSHIP_TYPES = [
  { value: 'cathedral', label: 'Cathedral' },
  { value: 'church', label: 'Church' },
  { value: 'chapel', label: 'Chapel' },
  { value: 'baptistery', label: 'Baptistery' },
  { value: 'monastery', label: 'Monastery' },
  { value: 'mosque', label: 'Mosque' },
  { value: 'temple', label: 'Temple' },
  { value: 'shrine', label: 'Shrine' },
  { value: 'synagogue', label: 'Synagogue' },
  { value: 'sacred mountain', label: 'Sacred mountain' },
  { value: 'holy site', label: 'Holy site' },
] as const satisfies readonly PlaceTypeEntry[];

/** The dig a traveller stands in and the museum that shows what was dug up: one list (ADR-0058). */
export const ARCHAEOLOGY_TYPES = [
  { value: 'site', label: 'Site' },
  { value: 'museum', label: 'Museum' },
] as const satisfies readonly PlaceTypeEntry[];

export const MONUMENTS_TYPES = [
  { value: 'memorial', label: 'Memorial' },
  { value: 'arch', label: 'Arch' },
  { value: 'column', label: 'Column' },
  { value: 'obelisk', label: 'Obelisk' },
  { value: 'monument', label: 'Monument' },
] as const satisfies readonly PlaceTypeEntry[];

/**
 * Read in this order (`towerType`): a pagoda, a minaret or a clock tower before a bell tower, a guyed mast before
 * an observation tower, a tower otherwise. A mast the map tells from a tower people go up is filed `mast` once the
 * run has decided (#2275).
 */
export const TOWERS_TYPES = [
  { value: 'pagoda', label: 'Pagoda' },
  { value: 'minaret', label: 'Minaret' },
  { value: 'clock-tower', label: 'Clock tower' },
  { value: 'bell-tower', label: 'Bell tower' },
  { value: 'mast', label: 'Mast' },
  { value: 'observation-tower', label: 'Observation tower' },
  { value: 'fortified-tower', label: 'Fortified tower' },
  { value: 'tower', label: 'Tower' },
] as const satisfies readonly PlaceTypeEntry[];

/** Read in this order (`bridgeType`): an aqueduct before a bridge, a waterway's works before a dam, a tunnel last. */
export const BRIDGES_TYPES = [
  { value: 'aqueduct', label: 'Aqueduct' },
  { value: 'bridge', label: 'Bridge' },
  { value: 'inclined-plane', label: 'Inclined plane' },
  { value: 'boat-lift', label: 'Boat lift' },
  { value: 'lock-flight', label: 'Flight of locks' },
  { value: 'lock', label: 'Lock' },
  { value: 'dam', label: 'Dam' },
  { value: 'tunnel', label: 'Tunnel' },
] as const satisfies readonly PlaceTypeEntry[];

/** Read in this order (`squareType`): a stairway before a square, a promenade before a street. */
export const SQUARES_TYPES = [
  { value: 'stairway', label: 'Stairway' },
  { value: 'square', label: 'Square' },
  { value: 'promenade', label: 'Promenade' },
  { value: 'street', label: 'Street' },
] as const satisfies readonly PlaceTypeEntry[];

/**
 * A skyscraper is a sight from the street, climbed for its view, or both
 * (#3075): one with an observation deck open to visitors is filed so where a
 * witness says it has one (`skyscrapers/decks.ts`), a skyscraper otherwise. The
 * word names the building, never the deck, since a card says "as a …" and a
 * count says "12 …" of the places themselves.
 */
export const SKYSCRAPERS_TYPES = [
  { value: 'skyscraper', label: 'Skyscraper' },
  { value: 'observation-deck', label: 'Skyscraper with an observation deck' },
] as const satisfies readonly PlaceTypeEntry[];

/** Read in this order (`parkType`): Kew is a botanical garden though a garden too. A proposed kind, filled by a dry run (#2254). */
export const PARKS_TYPES = [
  { value: 'botanical-garden', label: 'Botanical garden' },
  { value: 'garden', label: 'Garden' },
  { value: 'park', label: 'Park' },
] as const satisfies readonly PlaceTypeEntry[];

/** A type of Famous people's places, with what the person did there (`LIFE_ACTS`, `commemorates.ts`) that files a place under it. */
export interface LifeTypeEntry extends PlaceTypeEntry {
  readonly act: string;
}

/**
 * What a place was in a famous person's life (ADR-0281), in the order of a
 * life. A place where two of them happened is found under both
 * (`typesOfActs`), and its membership holds the first.
 */
export const FAMOUS_PEOPLES_PLACES_TYPES = [
  { value: 'birthplace', label: 'Birthplace', act: 'born' },
  { value: 'residence', label: 'Residence', act: 'lived' },
  { value: 'place-of-study', label: 'Place of study', act: 'studied' },
  { value: 'workplace', label: 'Workplace', act: 'worked' },
  { value: 'place-of-imprisonment', label: 'Place of imprisonment', act: 'held' },
  { value: 'place-of-death', label: 'Place of death', act: 'died' },
] as const satisfies readonly LifeTypeEntry[];

/** Famous people's places' row id, as `experience_kinds` seeds it (`db/init/15-life-markers.sql`). */
export const FAMOUS_PEOPLES_PLACES_KIND_ID = 11;

/**
 * The types a place of Famous people's places is found under: one for each act
 * anyone is said to have done there, in the order of a life, and none where no
 * act is known. The run and a curator's correction store the first, and the
 * reader's filter asks all of them.
 */
export function typesOfActs(lives: readonly { readonly acts?: readonly string[] | null }[]): PlaceTypeOf<'famous-peoples-places'>[] {
  return FAMOUS_PEOPLES_PLACES_TYPES.filter(({ act }) => lives.some(({ acts }) => acts?.includes(act))).map(({ value }) => value);
}

/** Every kind's vocabulary, by the kind's slug in the coverage register (`db/catalogue-coverage/kinds.jsonl`). */
export const TYPE_VOCABULARIES = {
  'world-heritage': WORLD_HERITAGE_TYPES,
  'public-art': PUBLIC_ART_TYPES,
  'places-of-worship': PLACES_OF_WORSHIP_TYPES,
  archaeology: ARCHAEOLOGY_TYPES,
  'monuments-and-memorials': MONUMENTS_TYPES,
  towers: TOWERS_TYPES,
  'bridges-and-engineering': BRIDGES_TYPES,
  'squares-and-streets': SQUARES_TYPES,
  skyscrapers: SKYSCRAPERS_TYPES,
  'parks-and-gardens': PARKS_TYPES,
  'famous-peoples-places': FAMOUS_PEOPLES_PLACES_TYPES,
} as const;

/** A kind that files its places under types. */
export type TypedKindSlug = keyof typeof TYPE_VOCABULARIES;

/** The types a kind files a place under: `PlaceTypeOf<'towers'>` is `'pagoda' | … | 'tower'`. */
export type PlaceTypeOf<K extends TypedKindSlug> = (typeof TYPE_VOCABULARIES)[K][number]['value'];

/** A kind's types, in its order, as the values a run writes. */
export function typeValues<K extends TypedKindSlug>(kind: K): readonly PlaceTypeOf<K>[] {
  return TYPE_VOCABULARIES[kind].map((entry) => entry.value) as readonly PlaceTypeOf<K>[];
}

/** The kind whose vocabulary holds a type value, told from the value alone, or null for a value no kind declares. */
export function typeKindOf(value: string): TypedKindSlug | null {
  const kinds = Object.keys(TYPE_VOCABULARIES) as TypedKindSlug[];
  return kinds.find((kind) => TYPE_VOCABULARIES[kind].some((entry) => entry.value === value)) ?? null;
}

/** The word a reader sees for a type value, in sentence case ("Clock tower"), or null for a value no kind declares. */
export function typeLabelOf(value: string): string | null {
  const kind = typeKindOf(value);
  return kind ? TYPE_VOCABULARIES[kind].find((entry) => entry.value === value)?.label ?? null : null;
}

/**
 * What a curator may add a place's use as, beside the named uses a card
 * shows (#3133): the vocabularies of the kinds those uses are of, in each
 * kind's order. Hagia Sophia's mosque offers Cathedral … Holy site, never a
 * bridge, nor Archaeology's Site where its card asks Archaeology's end of use
 * beside the mosque. A span not in worship is no use but a condition of the
 * place, set in the Dates section (#3254, ADR-0274). The card's menu offers
 * these, and the server takes an added use only among them.
 */
export function addableUses(shown: readonly (string | null | undefined)[]): readonly PlaceTypeEntry[] {
  const kinds = [...new Set(shown.flatMap((what) => {
    const kind = what ? typeKindOf(what) : null;
    return kind ? [kind] : [];
  }))];
  return kinds.flatMap((kind): readonly PlaceTypeEntry[] => TYPE_VOCABULARIES[kind]);
}

/** Squares & streets, as `experience_kinds` seeds it (`db/init/`): what a kind is asked by, whatever name readers are shown. */
export const SQUARES_KIND_ID = 9;

/**
 * The kinds that file a place under types, by the kind's row id as
 * `experience_kinds` seeds them (`db/init/`). Parks & gardens is
 * a proposed kind with no row yet.
 */
const TYPED_KIND_IDS: Readonly<Record<number, TypedKindSlug>> = {
  1: 'world-heritage', 3: 'public-art', 4: 'places-of-worship', 5: 'archaeology', 6: 'monuments-and-memorials',
  7: 'towers', 8: 'bridges-and-engineering', [SQUARES_KIND_ID]: 'squares-and-streets', 10: 'skyscrapers',
  [FAMOUS_PEOPLES_PLACES_KIND_ID]: 'famous-peoples-places',
};

/** The kinds whose types say no use of a place: which criteria a site meets, and what happened there in a person's life. */
const KINDS_OF_NO_USE: ReadonlySet<TypedKindSlug> = new Set<TypedKindSlug>(['world-heritage', 'famous-peoples-places']);

/**
 * What a curator may name a place's use as by hand (#3133, ADR-0274 decision
 * 2): the types of the kinds the place is offered in, each kind's in its
 * order. World Heritage's types and Famous people's places' say nothing of what
 * a place was used as, so they are none (`KINDS_OF_NO_USE`). The Mosque-Cathedral of Córdoba, in
 * Places of worship alone, may be a mosque or a cathedral, never a bridge.
 * The Dates section's menu offers these, and the server takes a use only
 * among them.
 */
export function usesOfKinds(kindIds: readonly number[]): readonly PlaceTypeEntry[] {
  const kinds = [...new Set(kindIds.flatMap((id) => {
    const kind = TYPED_KIND_IDS[id];
    return kind && !KINDS_OF_NO_USE.has(kind) ? [kind] : [];
  }))];
  return kinds.flatMap((kind): readonly PlaceTypeEntry[] => TYPE_VOCABULARIES[kind]);
}
