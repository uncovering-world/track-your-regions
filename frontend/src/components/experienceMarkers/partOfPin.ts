/**
 * The place a pin's click opens as a part of its object (#1271), or null
 * where the pin selects the object itself: a museum's one point is the
 * museum, and every cast of a work cast more than once is the work (ADR-0232
 * decision 4), so *Maman*'s pin in Bilbao opens *Maman*. A station of the
 * Struve Geodetic Arc opens that station's card with the Arc's.
 */
export function partOfPin<T extends { id?: number }>(places: readonly T[], locationId: number, castGroup: boolean): T | null {
  if (castGroup || places.length < 2) return null;
  return places.find(place => place.id === locationId) ?? null;
}
