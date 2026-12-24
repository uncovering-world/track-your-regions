import { useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from './ChunkBoundary';
import type { VisitOf } from '../../api/client.generated';
import { PastYearOffer } from './PastYearOffer';
import { noteLineOffer } from './pastYear';
import {
  dateLineAt, drawRemovalIn, handleTicks, isCurrentOrigin, useDateLine, useDateLineAt, useRemovedVisits, visitKey, type RowKey,
} from './visitRemovals';

/** The chunk once it has arrived, so forgetting a traveller reaches its offer without fetching it. */
let arrived: typeof import('./trips/visitTrips') | undefined;
const loadVisitTrips = () => import('./trips/visitTrips').then(chunk => { arrived = chunk; return chunk; });
const VisitTripsChunk = lazyChunk(loadVisitTrips);

/**
 * Tells the lists the year the date line saved (`noteLineOffer`, #2653), off
 * the offer the line shows (`useDateLine`): read here, in the list's chunk,
 * so the trips editor's carries nothing of it. A closed line unmounts this
 * before it reads the empty offer, so the year is forgotten on the way out,
 * and the next line's offer never opens on the last one's year. Only once the
 * line is gone: a place in two kinds has two rows in Discover's list, each
 * with the line, and one copy folded away leaves the other's offer standing.
 */
function LineYear() {
  const offer = useDateLine();
  useEffect(() => { noteLineOffer(offer); }, [offer]);
  useEffect(() => () => { if (dateLineAt() === null) noteLineOffer(null); }, []);
  return null;
}

/**
 * The trips of a visit (#2120, #2653): on a place's card, a ticked region's
 * row or a seen work's, fetched with the first opening by a signed-in
 * traveller. A work's names the venue whose list it stands in, which a trip
 * added there names. Keyed on the traveller and the visit, so what the
 * section holds of one (a removed trip's Undo, a date being changed) never
 * reaches the next one a card steps to, or another traveller.
 */
export function LazyTripsSection({ visitOf, venueId }: { visitOf: VisitOf; venueId?: number }) {
  const { user } = useAuth();
  return (
    <ChunkBoundary>
      <VisitTripsChunk key={`${user?.id}:${visitKey(visitOf)}`} part="trips" visitOf={visitOf} venueId={venueId} />
    </ChunkBoundary>
  );
}

/**
 * The Undo of the signed-in traveller's last untick that removed trips, drawn
 * where a list stands (`scope` names what it shows), fetched the first time
 * there is one. The list's region is given to the removal here, before the
 * chunk arrives, so a region opened while it loads still drops it.
 */
export function LazyVisitRemovedLine({ scope }: { scope: unknown }) {
  const { user } = useAuth();
  const visits = useRemovedVisits(user?.id);
  useEffect(() => { if (visits) drawRemovalIn(scope); }, [visits, scope]);
  return visits && <ChunkBoundary><VisitTripsChunk part="removed" visits={visits} /></ChunkBoundary>;
}

/**
 * The line offering a date after a tick (#2120), under the row that made it
 * (`RowKey`), and under it the offer to show the lists as of the year it saved
 * (#2653), which the list's chunk holds rather than the trips editor's.
 */
export function LazyVisitDateLine({ at }: { at: RowKey }) {
  const { user } = useAuth();
  return useDateLineAt(at, user?.id) && (
    <>
      <ChunkBoundary><VisitTripsChunk part="offer" /></ChunkBoundary>
      <LineYear />
      <PastYearOffer />
    </>
  );
}

// Every tick's answer: the places it gave a visit, handed to the offer of a
// date in the same chunk, fetched here the first time, to stand under the row
// `at`. Nothing waits on it: the tick is already written, and a chunk that
// does not arrive dates nothing. Handed over through the store, which the
// tick's hook reads, so the hook imports nothing the chunk imports back.
// Forgetting a traveller drops the offer on screen where the chunk is there,
// and an untick drops the dates the offer guessed on the visits it removed.
// A traveller forgotten while the chunk was on its way is not offered a date:
// the origin is checked again once it arrives, before anything is stored or
// written.
handleTicks((at, ticked, client, origin) => {
  loadVisitTrips().then(m => { if (isCurrentOrigin(origin)) m.offerDate(at, ticked, client, origin); }, () => {});
}, () => arrived?.forgetOffer(), visits => arrived?.forgetGuessesOn(visits));
