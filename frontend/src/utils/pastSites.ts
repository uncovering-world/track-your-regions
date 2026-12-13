/**
 * A list read as of a past year draws a place that moved since where it stood
 * then (#2893): the Arch of Neutrality as of 2005 in central Ashgabat, 7 km
 * north of where it stands today. Its row carries that site (`stood_at`); the
 * row's own point becomes it, the region's batch of pins moves its pin there,
 * under its own row and under a whole that shows it, and today's ground no
 * longer speaks for it, so every surface that draws or flies to the place
 * reads the old site.
 */

/** What a row says of where it is drawn: its own point, and where it stood on the days read, if elsewhere. */
interface PlacedRow {
  id: number;
  longitude: number | null;
  latitude: number | null;
  stood_at?: { longitude: number; latitude: number };
}

/** The rows with each moved place's own point at the site it stood at. */
export function drawnWhereTheyStood<P extends PlacedRow>(rows: readonly P[]): P[] {
  return rows.map(row => (row.stood_at
    ? { ...row, longitude: row.stood_at.longitude, latitude: row.stood_at.latitude }
    : row));
}

/** What the region's batch holds by place, without the places the rows draw at a past site: their grounds, which stood elsewhere. */
export function withoutMovedPlaces<T>(
  byPlace: Readonly<Record<number, T>>, rows: readonly Pick<PlacedRow, 'id' | 'stood_at'>[],
): Readonly<Record<number, T>> {
  const moved = rows.filter(row => row.stood_at).map(row => row.id);
  if (moved.length === 0) return byPlace;
  const kept: Record<number, T> = { ...byPlace };
  for (const id of moved) delete kept[id];
  return kept;
}

/** A pin of the region's batch: the place whose pin it is, and where. */
interface BatchPin {
  id: number;
  longitude: number;
  latitude: number;
}

/**
 * The region's batch of pins with every pin of a moved place at the site it
 * stood at: under its own row, and under a whole that shows it among its
 * parts, each keeping the place's identity so the two are drawn as one pin.
 */
export function pinsWhereTheyStood<L extends BatchPin>(
  byPlace: Record<number, L[]>, rows: readonly Pick<PlacedRow, 'id' | 'stood_at'>[],
): Record<number, L[]> {
  const moved = new Map(rows.flatMap(row => (row.stood_at ? [[row.id, row.stood_at] as const] : [])));
  if (moved.size === 0) return byPlace;
  const placed = (pin: L): L => {
    const at = moved.get(pin.id);
    return at ? { ...pin, longitude: at.longitude, latitude: at.latitude } : pin;
  };
  return Object.fromEntries(Object.entries(byPlace).map(([place, pins]) => [place, pins.map(placed)]));
}

/** The places the rows draw at a past site: their outline today stood elsewhere, so none is drawn for them. */
export function movedPlaceIds(rows: readonly Pick<PlacedRow, 'id' | 'stood_at'>[]): ReadonlySet<number> {
  return new Set(rows.flatMap(row => (row.stood_at ? [row.id] : [])));
}
