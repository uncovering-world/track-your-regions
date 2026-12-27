/**
 * The visit meaning shared by the API and the cards (#2120): a place is
 * visited once it or any place below it has a visit (ADR-0206 decision 1),
 * which the backend reads in SQL (`visitedPlacesCtesSql`). One station visits
 * the Struve Geodetic Arc, and how much of it is left is its count
 * (`wholeProgress`), never a lesser state.
 */
/**
 * The first year a visit can be recorded in (ADR-0225 decision 44): a place
 * that ended before it, as Old St. Peter's Basilica in 1505, takes no tick.
 * The server answers it as `tickable`, and the web says why the box is gone.
 */
export const FIRST_VISIT_YEAR = 1900;

/**
 * This year as the server counts it, in UTC: the last year the lists can be
 * read as of (#2653), so the web never offers one the read refuses. `now`
 * stands in for the clock in a spec.
 */
export const thisListYear = (now = Date.now()): number => new Date(now).getUTCFullYear();

/**
 * Whether the lists can be read as of `year` (#2653, ADR-0217 decision 6): an
 * integer from the first year a visit can be recorded in to this year, the
 * rule the past-list reads hold their body to and the year field takes.
 */
export function isListYear(year: number, now = Date.now()): boolean {
  return Number.isInteger(year) && year >= FIRST_VISIT_YEAR && year <= thisListYear(now);
}

export const VISITED_STATUSES = ['not_visited', 'visited'] as const;
export type VisitedStatus = typeof VISITED_STATUSES[number];

/** How far through a whole's offered leaves the traveller is: `visited` of `total`, `visited` null for "Some of N places". */
export interface WholeProgress {
  visited: number | null;
  total: number;
}

/**
 * A whole's count (ADR-0206): `visited` of its `total` offered leaves, a leaf
 * being a place with no parts of its own reached down the part relations at
 * any depth. `visited` is the offered leaves the traveller visited, and null
 * when they visited none and the whole is still `touched`, ticked
 * itself or visited below: a tick "not sure which part", a tick on a whole
 * nested in it, or a visit to a leaf since withdrawn, which the traveller never
 * sees as "0 of 33". A whole with no offered leaf, as Wudang's 45 parts that
 * all wait for a curator, has no count (null). The Struve Geodetic Arc after
 * one station reads 1 of 34.
 */
export function wholeProgress(visited: number, total: number, touched: boolean): WholeProgress | null {
  if (total === 0) return null;
  if (visited > 0) return { visited, total };
  return { visited: touched ? null : 0, total };
}

/**
 * What a visit is on (ADR-0219 decision 1, #2653): a place of the catalogue
 * (the Uffizi; a station of the Struve Geodetic Arc), a work seen in a museum
 * (the Mona Lisa), or a region of a world view (Toscana), exactly one. A trip
 * hangs under a visit of any of the three the same way (ADR-0219 decision 2).
 */
export const VISIT_REFERENTS = ['place', 'work', 'region'] as const;
export type VisitReferent = typeof VISIT_REFERENTS[number];

/**
 * How a region of the view on screen reads visited (ADR-0219 decisions 3 to 5
 * and 9, #2653), read and never stored. `counted`: a visit counts there, a
 * tick on a region of the counting layer or a place in it, and every region
 * above holds it (Toscana, Italy, Europe). `somewhere`: the traveller was in
 * it and has not said where on the layer, a tick above the layer (France) or a
 * place in two counted regions whose side is not said (the Øresund Bridge,
 * painting the region that holds both), drawn lighter and counting no region.
 * `closed`: the traveller's own tick on a region that no longer exists
 * (Artsakh, until 1 January 2024), kept and listed, painting and counting
 * nothing (ADR-0219 decision 6, #2891).
 */
export const REGION_VISIT_HOWS = ['counted', 'somewhere', 'closed'] as const;
export type RegionVisitHow = typeof REGION_VISIT_HOWS[number];
