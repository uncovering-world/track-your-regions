/**
 * Why a museum Art Museums holds a record of is out, where no rule named it
 * (#3887): what the works of art the run places there lack. The Amsterdam
 * Museum keeps none the world knows well enough, and nothing points a rule at
 * a museum no famous work names.
 *
 * It speaks of the works this kind reads alone: a find on the same museum's
 * card, as the Dead Sea Scrolls at the Israel Museum, is Archaeology's.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import type { ReadershipDoor } from '../readershipDoor.js';
import type { PoolWork } from './queries.js';
import { ICONIC_SITELINKS, MAX_HOLDERS, placedUnderCap, type TierWork } from './tier1.js';

/** How many of a museum's works a refusal names. */
const NAMED_WORKS = 3;

/** What the run read of the works, for every venue it is asked about. */
export interface VenueReading {
  door: ReadershipDoor | null;
  /** The works as the tier was asked of them, by item. */
  tierWorks: ReadonlyMap<string, TierWork>;
}

/** The place other than `venue` that shows the work, where the world reads the work enough to admit it. */
function shownInstead(venue: string, work: PoolWork, door: ReadershipDoor | null): string | null {
  if (!door?.readEnough?.has(work.qid)) return null;
  return door.shownAt?.get(work.qid)?.find((place) => !place.items.includes(venue))?.name ?? null;
}

/** Why the run writes no museum at `venue`, given the works it places there. */
export function whyVenueOut(venue: string, works: readonly PoolWork[], { door, tierWorks }: VenueReading): AdmissionWhy {
  const readers = (work: PoolWork) => door?.views?.get(work.qid) ?? 0;
  const best = [...works].sort((a, b) => b.sitelinks - a.sitelinks || readers(b) - readers(a));
  for (const work of best) {
    const asked = tierWorks.get(work.qid);
    if (asked && (asked.sitelinks >= ICONIC_SITELINKS || asked.read) && !placedUnderCap(asked)) {
      return why('work-held-widely', { item: work.qid, work: work.label, holders: asked.venues.length, most: MAX_HOLDERS });
    }
    const at = shownInstead(venue, work, door);
    if (at) return why('work-shown-elsewhere', { item: work.qid, work: work.label, at, readers: Math.round(readers(work)) });
  }
  const named = best.slice(0, NAMED_WORKS);
  return why('no-famous-work', {
    works: named.map((work) => work.label),
    editions: named.map((work) => work.sitelinks),
    line: ICONIC_SITELINKS,
    ...(door ? { readers: named.map((work) => Math.round(readers(work))), bar: Math.round(door.bar) } : {}),
  });
}
