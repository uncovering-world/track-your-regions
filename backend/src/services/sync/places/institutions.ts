/**
 * The items whose dates are an institution's (#3105): a museum's item most
 * often describes the museum, and its inception or opening is the day the
 * collection was founded, wherever it was kept then, not the day the building
 * at its coordinate opened. The Gemäldegalerie states 1830, when it opened in
 * the Altes Museum; it has stood at the Kulturforum since 1998. The
 * Gemäldegalerie Alte Meister in Dresden states 1560, the electors' collection;
 * the Semper Gallery opened in 1855.
 *
 * Such an item reports its beginning as a founding (`PLACE_FOUNDED`), which the
 * card names as one, and keeps it as the start of the place's standing, since a
 * museum was nowhere before it was founded: Tate Modern, founded in 2000, is
 * not offered as of 1990, when Bankside was a closed power station. No item
 * dates the present building (measured on #3105, 2026-12-18), so a building
 * date comes from a curator.
 *
 * An item is an institution's where a class of it is a museum's and no class
 * of it names a place of its own (`isPlaceClass`): a building outside the
 * museum tree (a palace, a castle, a church, a villa), a garden, a park, an
 * archaeological site, or a house museum, whose building is the museum. The
 * Uffizi is a palace, Windsor Castle a castle, the Scrovegni Chapel a chapel,
 * and each keeps the beginning of its building; Park Güell is a sculpture
 * garden and Selinunte an archaeological site. *Museum building* and
 * *architectural landmark* name no place of their own: the Guggenheim's item
 * carries the first and the Tretyakov Gallery's both, and their 1937 and 1856
 * are the foundings of the institutions.
 */

import { fetchRootsOfClasses } from '../publicArt/streetArtQueries.js';
import { HOUSE_MUSEUM_CLASSES } from '../museum/venueTest.js';
import type { StandingFacts } from '../subset/standing.js';
import { MUSEUM_ROOT, type SparqlFn } from '../wikidataQueries.js';

/** Wikidata's *built structure*. */
const BUILT = 'Q811979';

/** *Museum building*: a building whose class says only that it houses a museum. */
const MUSEUM_BUILDING = 'Q24699794';

/** Classes under built structure that name no place of their own: a mark of heritage, not a kind of building. */
const NO_PLACE_OF_ITS_OWN: ReadonlySet<string> = new Set(['Q2319498']);

/** The grounds a museum class can also be, a garden, a park or an archaeological site, whose start is the ground's. */
const GROUND_ROOTS: readonly string[] = ['Q1107656', 'Q22698', 'Q839954'];

const ROOTS: readonly string[] = [MUSEUM_ROOT, MUSEUM_BUILDING, BUILT, ...GROUND_ROOTS, ...Object.keys(HOUSE_MUSEUM_CLASSES)];

/** Whether a class, by the roots it lies under, names a place of its own rather than a museum. */
function isPlaceClass(cls: string, roots: readonly string[]): boolean {
  if (roots.some((root) => GROUND_ROOTS.includes(root) || Object.hasOwn(HOUSE_MUSEUM_CLASSES, root))) return true;
  return roots.includes(BUILT) && !roots.includes(MUSEUM_ROOT) && !roots.includes(MUSEUM_BUILDING) && !NO_PLACE_OF_ITS_OWN.has(cls);
}

/**
 * The items among `facts` whose dates are an institution's: a museum class and
 * no class that names a place of its own. Asked of the classes the items
 * carry, in one question.
 */
export async function institutionsOf(sparql: SparqlFn, facts: ReadonlyMap<string, StandingFacts>): Promise<ReadonlySet<string>> {
  const roots = await fetchRootsOfClasses(sparql, [...facts.values()].flatMap((known) => known.classes), ROOTS);
  const rootsOf = (cls: string) => roots.get(cls) ?? [];
  const institutions = new Set<string>();
  for (const [qid, known] of facts) {
    const museum = known.classes.some((cls) => rootsOf(cls).includes(MUSEUM_ROOT));
    if (museum && !known.classes.some((cls) => isPlaceClass(cls, rootsOf(cls)))) institutions.add(qid);
  }
  return institutions;
}
