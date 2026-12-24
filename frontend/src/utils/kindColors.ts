/**
 * The colour of a kind on the one surface that tells kinds by it: the outlines
 * of a curator's point dialog (`PointPreviewOutlines`, #814). A traveller's map
 * draws no kind's colour (ADR-0314, `PIN` in `theme/tokens.ts`).
 */

const CULTURAL = '#8B5CF6';

/**
 * The types told apart by colour: World Heritage's three. Every other kind is
 * one colour whatever the type.
 */
const TYPE_COLORS: Record<string, string> = {
  cultural: CULTURAL,
  natural: '#10B981',
  mixed: '#F59E0B',
};

/**
 * The kinds' colours, by the id `experience_kinds` is seeded with in
 * `db/init/`. World Heritage's is its cultural sites' purple, for a row whose
 * type is not stored.
 */
const KIND_COLORS: Record<number, string> = {
  1: CULTURAL,
  2: '#2563EB', // Art Museums
  3: '#0d9488', // Public art
  4: '#BE185D', // Places of worship
  5: '#B45309', // Archaeology
  6: '#475569', // Monuments & memorials
  7: '#B91C1C', // Towers
  8: '#4D7C0F', // Bridges & engineering marvels
  9: '#C026D3', // Squares & streets
  10: '#0891B2', // Skyscrapers
  11: '#A8649F', // Famous people's places
};

/** A kind with no colour of its own. */
const UNKNOWN = '#6366F1';

/**
 * A place's colour: its type's where the kind's types are told apart (the
 * vocabularies are closed and disjoint, so a type names its kind), its kind's
 * otherwise, and a neutral indigo for a kind this file does not know, never
 * another kind's colour.
 */
export function experienceColor(kindId: number | null | undefined, type: string | null | undefined): string {
  if (type && TYPE_COLORS[type]) return TYPE_COLORS[type];
  return (kindId != null && KIND_COLORS[kindId]) || UNKNOWN;
}
