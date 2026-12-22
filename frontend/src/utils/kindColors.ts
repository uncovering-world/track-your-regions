/**
 * The colour an object is drawn in — its pin, its row, its card's edge, its
 * type chip — decided once (#814).
 *
 * A colour says which *kind* of place this is: a World Heritage site, an art
 * museum, a monument (ADR-0045). World Heritage is the one kind whose types a
 * traveller tells apart on the map — a natural site is green where a cultural
 * one is purple — so there the type refines the colour; every other kind is one
 * colour. Keyed on the type value alone, as this file was, a museum's blue hung
 * on the literal `art` every museum row carried, and a monument — whose types
 * no map knew — fell into the cultural purple in the list while its pin was the
 * map's teal fallback: the same object two colours depending on where you
 * looked at it.
 *
 * Used across ExperienceList, ExperienceCard, ExperienceDetailPanel, the two
 * marker layers and the Discover pages.
 */

import type { ExpressionSpecification } from 'maplibre-gl';

export interface KindColorSet {
  /** Primary/border color */
  primary: string;
  /** Light background */
  bg: string;
  /** Text color (darker shade) */
  text: string;
}

const CULTURAL: KindColorSet = { primary: '#8B5CF6', bg: '#EDE9FE', text: '#7C3AED' };
const NATURAL: KindColorSet = { primary: '#10B981', bg: '#D1FAE5', text: '#059669' };
const MIXED: KindColorSet = { primary: '#F59E0B', bg: '#FEF3C7', text: '#D97706' };
/** Art museums: blue from `KIND_PALETTE`, so a museum and a monument are never one colour. */
const ART_MUSEUMS: KindColorSet = { primary: '#2563EB', bg: '#DBEAFE', text: '#1D4ED8' };
/** Public art: the teal the map's fallback always drew it in, now a colour of its own. */
const PUBLIC_ART: KindColorSet = { primary: '#0d9488', bg: '#CCFBF1', text: '#0F766E' };
/**
 * Monuments & memorials: slate, the stone and bronze a memorial is raised in,
 * and far from public art's teal — the two kinds share a gather and often a
 * square, and a traveller tells the column from the fountain at a glance.
 */
const MONUMENTS: KindColorSet = { primary: '#475569', bg: '#E2E8F0', text: '#334155' };
/** Places of worship: rose, beside the museums' blue and public art's teal. */
const PLACES_OF_WORSHIP: KindColorSet = { primary: '#BE185D', bg: '#FCE7F3', text: '#9D174D' };
/**
 * Archaeology: amber-brown, deliberately far from the art museums' blue. Its two
 * types share it — a dig and the museum showing what came out of it are one kind
 * (ADR-0058) — so what the colour has to separate is an archaeology museum from
 * an art museum, the two rows a traveller is likeliest to confuse.
 *
 * The background is orange-100 rather than the amber-100 the primary would pair
 * with: `bg` and `text` draw the type chip on the cards and the detail panel,
 * and amber-100 is the tint a *mixed* World Heritage site's chip already sits
 * on — a "Museum" chip on it would read as the same family of thing.
 */
const ARCHAEOLOGY: KindColorSet = { primary: '#B45309', bg: '#FFEDD5', text: '#92400E' };
/**
 * Towers: brick red, the campanile's and the minaret's, far from worship's
 * rose — a bell tower often stands beside the church it rings for, and a
 * traveller tells the two pins apart.
 */
const TOWERS: KindColorSet = { primary: '#B91C1C', bg: '#FEE2E2', text: '#991B1B' };
/**
 * Bridges & engineering marvels: olive, a colour no other kind's pins come
 * near — a bridge stands among the monuments, towers and churches of a river
 * front, and the eye has to find it among them.
 */
const BRIDGES: KindColorSet = { primary: '#4D7C0F', bg: '#ECFCCB', text: '#3F6212' };
/**
 * Squares & streets: a bright fuchsia. A square shares the map with the
 * cathedral on it and with a World Heritage pin, so its hue sits between
 * worship's crimson and World Heritage's violet, lighter than the one and
 * redder than the other, and the three were told apart side by side at marker
 * size; a darker fuchsia, #A21CAF, read as worship's.
 */
const SQUARES: KindColorSet = { primary: '#C026D3', bg: '#FAE8FF', text: '#86198F' };
/**
 * Skyscrapers: a glass cyan. A skyscraper shares a skyline with the towers'
 * red, the art museums' blue and the public art's teal, so its hue sits between
 * the blue and the teal, lighter than either.
 */
const SKYSCRAPERS: KindColorSet = { primary: '#0891B2', bg: '#CFFAFE', text: '#0E7490' };
/**
 * Famous people's places: a dusty mauve. Every saturated hue is another kind's,
 * and this one is told from them all by being faded. It is also the text of the
 * kind's count chip, on both themes' paper: a lighter mauve is not read on the
 * light one, and a darker one, or a sepia, is lost on the dark one, where the
 * list's pin has no outline.
 */
const FAMOUS_PEOPLES_PLACES: KindColorSet = { primary: '#A8649F', bg: '#F7EEF5', text: '#7A3F70' };
/** A kind with no palette of its own, and a World Heritage row with no type. */
const UNKNOWN: KindColorSet = { primary: '#6366F1', bg: '#E0E7FF', text: '#4F46E5' };

/**
 * The types a traveller tells apart by colour: World Heritage's three. No other
 * kind's types are coloured — a fountain and a sculpture are one kind and one
 * pin, an arch and a memorial another, and so are an excavation and the museum
 * that shows what came out of it (ADR-0058) — and an art museum has no type at
 * all.
 */
export const TYPE_COLORS: Record<string, KindColorSet> = {
  cultural: CULTURAL,
  natural: NATURAL,
  mixed: MIXED,
};

/**
 * The kinds with a colour of their own, by the id `experience_kinds` is
 * seeded with in `db/init/` (1 World Heritage Sites, 2 Art
 * Museums, 3 Public art, 4 Places of worship, 5 Archaeology, 6 Monuments &
 * memorials, 7 Towers, 8 Bridges & engineering marvels, 9 Squares & streets,
 * 10 Skyscrapers, 11 Famous people's places)
 * — the id a list row carries as `kind_id`, off its membership (#819). World
 * Heritage's is the purple of its cultural sites, which is what the kind reads
 * as where no type refines it — a count chip, a row whose type is not stored.
 */
const KIND_COLORS: Record<number, KindColorSet> = {
  1: CULTURAL,
  2: ART_MUSEUMS,
  3: PUBLIC_ART,
  4: PLACES_OF_WORSHIP,
  5: ARCHAEOLOGY,
  6: MONUMENTS,
  7: TOWERS,
  8: BRIDGES,
  9: SQUARES,
  10: SKYSCRAPERS,
  11: FAMOUS_PEOPLES_PLACES,
};

/**
 * The colour set an object is drawn in: its type's where the kind's types are
 * told apart (World Heritage's three — the vocabularies are closed and
 * disjoint, so a type value names its kind), its kind's otherwise, and a
 * neutral indigo for a kind this file does not know — never another kind's
 * colour.
 */
export function experienceColors(
  kindId: number | null | undefined,
  type: string | null | undefined,
): KindColorSet {
  if (type && TYPE_COLORS[type]) return TYPE_COLORS[type];
  if (kindId != null && KIND_COLORS[kindId]) return KIND_COLORS[kindId];
  return UNKNOWN;
}

/** The one colour of `experienceColors` — what a pin, a row stripe or a card edge takes. */
export function experienceColor(
  kindId: number | null | undefined,
  type: string | null | undefined,
): string {
  return experienceColors(kindId, type).primary;
}

/**
 * The same rule as a MapLibre expression, for a layer whose features carry the
 * kind and the type rather than a colour (#910).
 *
 * The map's region markers are built in JavaScript, so each one is given
 * `experienceColor`'s answer as a property. The world layer's features carry
 * the kind and the type instead — `GET /api/experiences/points` answers those
 * and never a colour — so what decides their colour has to be something
 * MapLibre can evaluate. Answering the colour server-side would put a second
 * answer to "what colour is a monument" outside this file, which is the failure
 * #814 was: a museum's blue hung on a literal every museum row carried, and the
 * same object read two colours depending on where you looked at it. So the
 * expression is *generated* from the two tables above, and
 * `kindColors.test.ts` evaluates it against `experienceColor` for every pair.
 *
 * Typed through a cast for the reason `clusterRadiusExpression` is: the style
 * spec's types cannot describe a `case` or a `match` whose arms are computed,
 * and writing the colours out again here is the duplication this exists to
 * remove.
 */
export function kindColorExpression(): ExpressionSpecification {
  const byKind = [
    'match', ['coalesce', ['get', 'kindId'], -1],
    ...Object.entries(KIND_COLORS).flatMap(([id, set]) => [Number(id), set.primary]),
    UNKNOWN.primary,
  ];
  // Type first, kind second — `experienceColors`' own order, and the reason it
  // has one: World Heritage's three types are told apart on the map, and every
  // other kind is one colour.
  const expr = [
    'case',
    ...Object.entries(TYPE_COLORS).flatMap(
      ([type, set]) => [['==', ['get', 'type'], type], set.primary]),
    byKind,
  ];
  return expr as unknown as ExpressionSpecification;
}

// =============================================================================
// Kind Palette (for a kind this file gives no colour of its own)
// =============================================================================

/** Deterministic palette for auto-colouring kinds by id */
export const KIND_PALETTE = [
  '#0d9488', // teal
  '#7C3AED', // purple
  '#D97706', // amber
  '#2563EB', // blue
  '#DC2626', // red
  '#059669', // emerald
  '#9333EA', // violet
  '#CA8A04', // yellow
  '#0891B2', // cyan
  '#BE185D', // pink
  '#4F46E5', // indigo
  '#EA580C', // orange
];

/**
 * A kind's colour for a surface that shows the kind and not one object — the
 * count chips of Discover — which is the same colour its objects are drawn in:
 * `experienceColors` with no type, so "Art Museums 12" is the blue of the
 * museum cards under it and "Art 40" the teal of the public-art pins, rather
 * than the palette's amber and blue over them. The palette answers only for a
 * kind this file gives no colour of its own.
 */
export function kindColor(kindId: number): string {
  const own = experienceColors(kindId, null);
  return own === UNKNOWN ? KIND_PALETTE[kindId % KIND_PALETTE.length] : own.primary;
}

/**
 * Shorten a kind's display name for compact UI (chips, badges).
 *
 * The names are the kinds' (`experience_kinds.name`, #819), never a source's.
 * "Art Museums" is the row's own name (#818) and is left whole:
 * archaeology and history museums are kinds of their own, so the short form
 * has to keep the word that tells them apart or two chips will read the same.
 */
export function shortKindName(name: string): string {
  return name
    .replace('World Heritage Sites', 'World Heritage')
    .replace('Public art', 'Art')
    .replace('Monuments & memorials', 'Monuments')
    .replace('Places of worship', 'Worship')
    .replace('Bridges & engineering marvels', 'Bridges')
    .replace('Squares & streets', 'Squares')
    .replace('Famous people\'s places', 'Famous people');
}
