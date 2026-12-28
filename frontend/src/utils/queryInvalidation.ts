/**
 * Shared query invalidation helpers for TanStack Query.
 *
 * Each helper names what a write changed — an object, a batch of them, a
 * caller's visits — and derives the caches that answer about it from the key
 * factory (`api/queryKeys.ts`, #790), so the keys a helper reaches are the
 * keys the reads were built with rather than a second spelling of them.
 */

import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';

/**
 * Invalidate experience list caches after creating, editing, assigning,
 * or rejecting an experience. Optionally scoped to a region.
 */
export function invalidateExperiences(
  queryClient: QueryClient,
  opts?: { regionId?: number | null; experienceId?: number },
) {
  if (opts?.regionId) {
    queryClient.invalidateQueries({ queryKey: queryKeys.experiences.inRegion(opts.regionId) });
    // The location batch answers for the rows the list is showing, so anything
    // that changes which rows those are — a rejection, a lifecycle verdict or
    // its correction — leaves it stale. The full key is region and
    // `includeChildren`, and each is a separate entry; this prefix match reaches
    // both, where naming more of the key would clear one and leave the other to
    // answer the next question with the old set.
    queryClient.invalidateQueries({ queryKey: queryKeys.experiences.regionLocationsIn(opts.regionId) });
  }
  queryClient.invalidateQueries({ queryKey: queryKeys.discover.experiencesAll });
  queryClient.invalidateQueries({ queryKey: queryKeys.discover.regionCountsAll });
  queryClient.invalidateQueries({ queryKey: queryKeys.experiences.all });
  // The traveller's visit read holds each whole's count (`wholeProgress`), whose
  // N is the whole's offered leaves: a part taken out, published or refused
  // changes it. One request per signed-in reader, and only on a curator's write,
  // never on a tick (`invalidateVisitedStatus` is that one).
  queryClient.invalidateQueries({ queryKey: queryKeys.visited.experiencesAll });
  // Manual curation can change the current side of a pending proposal, its
  // claims, or which questions remain. Refresh the list and map together.
  queryClient.invalidateQueries({ queryKey: queryKeys.curation.reviewQueueAll });
  // A place taken out of a kind or put back, from any screen, changes what a
  // crowded city shows and shadows: its list of cities and its window.
  queryClient.invalidateQueries({ queryKey: queryKeys.curation.crowdedGroups });
  queryClient.invalidateQueries({ queryKey: queryKeys.curation.crowdingWindowAll });
  // The map's world layer (#910), unscoped on purpose: it is keyed on the kind,
  // the tier and the box, and a curator's verdict is not. Any of the
  // writes that reach this helper can change what it draws — a refused
  // arrival, a lost place, a withdrawn point — and there is no region in that
  // key to narrow by.
  //
  // This is the whole reason the layer reads an endpoint rather than a tile
  // source. Martin kept an in-process cache under the tile URL with no headers
  // and no way in: a place marked lost was measured still being drawn until the
  // server restarted. One line here is what that cost.
  queryClient.invalidateQueries({ queryKey: queryKeys.experiences.worldPointsAll });
  if (opts?.experienceId) {
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.one(opts.experienceId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLog(opts.experienceId) });
    // Where the place stands in each of its kinds, which a review card's head names (#2187):
    // the queue opens the same place's next question first, and its head must not say
    // "waiting for a curator" of the arrival just let in.
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeKinds(opts.experienceId) });
    // Its kinds decide what a dated fact of it may be: a use is a type of one, a span not in worship a place of worship's.
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.datedFacts(opts.experienceId) });
    // The object's own points and works, which are the two things a publication
    // actually releases (ADR-0025) and the two caches this helper did not reach.
    // `experience-contents` holds them for five minutes (`staleTime: 300000`), so
    // without these a curator who published twelve paintings is told they are
    // visible and then shown the list from before on the object's own screens.
    // Every object's points and not its own alone: a part's card reads the part off its whole's.
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.locationsAll });
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.contents(opts.experienceId) });
    // The region batch holds the same points, keyed by region instead of by
    // object — and the curation queue that publishes them is not region-scoped,
    // so it cannot name the region to invalidate. Stopping at the prefix is
    // therefore the only reach it has.
    //
    // Without this the two caches disagree in the way that shows: `queryKeys.experiences.all`
    // above prefix-matches the by-region list, so the list refetches and the
    // just-published museum appears in it, while the batch that draws its pin is
    // held for five minutes (the `staleTime` in `useRegionLocations.ts`) — an object in the list
    // with nothing on the map and the `0 locations` count that hook's own
    // docblock warns about.
    if (!opts.regionId) queryClient.invalidateQueries({ queryKey: queryKeys.experiences.regionLocationsAll });
  }
}

/**
 * The batch counterpart: many objects changed and naming them is pointless.
 *
 * `invalidateExperiences(qc)` with nothing named deliberately reaches no object
 * keys — that is what its own "leaves it alone when nothing is named" test pins,
 * because a caller who changed one object should say which. A batch publication is
 * the other case: it changed a whole source's worth, and the object keys are
 * `queryKeys.experience.one(id)`, `.locations(id)`, `.contents(id)` and
 * `.curationLog(id)` — all four the object form reaches — so their prefixes
 * cover exactly the objects that changed plus some cheap extras, cheaper than
 * enumerating 1272 ids and unable to miss one.
 *
 * `queryKeys.experience.curationLogAll` is not an afterthought in that list:
 * **one audit row per object, never one for the batch** is this endpoint's
 * headline decision, and that cache is where those rows are read (`CurationDialog`). A batch that wrote forty of them and
 * left the log showing none would contradict its own promise on the first object a
 * curator opened.
 *
 * `queryKeys.experiences.regionLocationsAll` is here for the reason the object
 * form documents: the list refetches on its own because `queryKeys.experiences.all`
 * prefix-matches the by-region key, while the batch that draws the pins is held
 * for five minutes. Without it the curator releases forty museums and opens Map
 * mode onto forty rows with no pins.
 *
 * `queryKeys.curation.reviewQueueAll` is here because this is the one publication path
 * that does not start on that page. Every verdict taken *in* the queue invalidates
 * it, for the reason `ReviewQueue.tsx` writes down — a card left up lets the next
 * click repeat a refusal, and with `staleTime: 60000` and no refetch-on-focus
 * nothing recovers it short of a reload. A batch removes those cards in bulk from a
 * different screen, so it has to say so.
 */
export function invalidateAfterBatchPublication(queryClient: QueryClient) {
  invalidateExperiences(queryClient);
  for (const prefix of [
    queryKeys.experience.all, queryKeys.experience.locationsAll, queryKeys.experience.contentsAll,
    queryKeys.experience.curationLogAll, queryKeys.experiences.regionLocationsAll,
    queryKeys.curation.reviewQueueAll,
  ]) {
    queryClient.invalidateQueries({ queryKey: prefix });
  }
}

/**
 * Invalidate visited status caches after marking/unmarking visits.
 * Used by the place, pin and treasure view mutations, the trips and the Undo.
 */
export function invalidateVisitedStatus(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: queryKeys.visited.experiencesAll });
  // A tick or an untick makes or takes a visit, and its trips with it (#2120).
  queryClient.invalidateQueries({ queryKey: queryKeys.visited.tripsAll });
  // An Undo puts back what an untick removed, a region's tick or a work seen
  // among them (#2653), so the rows that read those ticks read them again.
  queryClient.invalidateQueries({ queryKey: queryKeys.visited.regionsAll });
  queryClient.invalidateQueries({ queryKey: queryKeys.visited.treasuresAll });
}

/**
 * After a curator's answer on where a find comes from (#2242): the site's finds
 * and its questions (one prefix, `site-finds`), the museums' works lists whose
 * rows name the site, and the region lists whose rows count the site's finds.
 */
export function invalidateFindSiteLink(queryClient: QueryClient, siteId: number, venueIds: number[]) {
  queryClient.invalidateQueries({ queryKey: queryKeys.experience.siteFinds(siteId) });
  for (const venueId of venueIds) {
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.contents(venueId) });
  }
  queryClient.invalidateQueries({ queryKey: queryKeys.experiences.all });
  queryClient.invalidateQueries({ queryKey: queryKeys.discover.experiencesAll });
}
