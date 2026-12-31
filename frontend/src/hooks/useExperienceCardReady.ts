/**
 * Whether an experience card can be opened at the size it will keep.
 *
 * A card's height is measured by the virtualiser, so anything that arrives after
 * it opens moves every row below it. Three things arrive late: the details query
 * (a line of metadata, measured at 32 px, 337 ms after the click), the contents
 * query (an artworks list, which can be twenty rows), and the picture (250 px,
 * measured at 1.3 s). Opening first and filling in afterwards is what makes the
 * list shuffle under a reader.
 *
 * So the card waits until all three have settled and then opens once. Settled,
 * not succeeded: a card whose object has no picture — the World Heritage sites
 * Commons has no photograph of, since ADR-0043 took the portal's own off the
 * catalogue (#557) — answers as quickly as one whose picture arrives, so waiting
 * for the answer costs nothing where there is nothing to show.
 *
 * The wait is capped — including for the locations batch, which is why that term
 * belongs here rather than beside the condition that mounts the card. A request
 * that hangs must not leave a reader clicking a row that never opens, so past the
 * cap the card opens with whatever it has. A picture landing after that finds its
 * room kept (`PlacePicture`); a list landing after that still appends.
 *
 * A hovered row shortens the wait rather than removing it: the row warms the
 * picture alone, so the two queries still have to answer — about 150 ms against
 * the picture's 1.3 s. Warming the queries too was tried and removed, because they
 * share `publicReadLimiter` with the reads that draw the list itself.
 */

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cardPlacesQuery, experienceContentsQuery, experienceDetailsQuery, siteFindsQuery } from '../api/experienceCardQueries';
import { cardImageUrl, isImageSettled, preloadImage } from '../utils/imagePreload';

/** How long a card may wait for its parts before opening incomplete. */
const READY_CAP_MS = 1500;

export function useExperienceCardReady(
  experienceId: number,
  rawImageUrl: string | null | undefined,
  enabled: boolean,
  /**
   * The region's locations batch, which decides a fourth part of the height: the
   * points panel, the `n/N in region` chip and the visited button are all absent
   * until it lands. One request serves the whole region, so a reader who opens a
   * multi-location row while it is still in flight would otherwise get a card that
   * looks complete and then grows a list of points.
   */
  locationsSettled = true,
  /**
   * Whether this row's card has a fifth part: the finds of the place and where
   * they are shown (#894, #2242). Decided off the loaded row (`cardAsksFinds`:
   * a site, or a row whose `finds_count` is above zero), never by asking — a
   * card that opened before the read answered would grow a list of finds under
   * the reader, which is the shuffle this hook exists to prevent.
   */
  asksFinds = false,
  /**
   * The region a card that lists its places asks its places' read about
   * (`cardPlacesQuery`, #657), or undefined for a card that lists none
   * (`cardListsPlaces`): the region paths, claims and articles its list writes
   * beside each pin arrive with it, and a list that filled in after opening
   * would grow lines under the reader.
   */
  asksPlacesIn?: number | null,
  /** The row's own line and picture are still being read (ADR-0342), so its picture is not known to be none, or the code of its list of parts is on its way. */
  cardWaits = false,
): boolean {
  // Same keys the card itself reads, so this starts the requests rather than
  // duplicating them, and the card finds them done.
  const details = useQuery({ ...experienceDetailsQuery(experienceId), enabled });
  const contents = useQuery({ ...experienceContentsQuery(experienceId), enabled });
  const finds = useQuery({ ...siteFindsQuery(experienceId), enabled: enabled && asksFinds });
  const asksPlaces = asksPlacesIn !== undefined;
  const places = useQuery({ ...cardPlacesQuery(experienceId, asksPlacesIn ?? null), enabled: enabled && asksPlaces });
  // A query never asked is pending for ever in TanStack's vocabulary, so the
  // question is asked only of a row that asks it.
  const findsSettled = !asksFinds || !finds.isPending;
  const placesSettled = !asksPlaces || !places.isPending;

  const imageUrl = cardImageUrl(rawImageUrl);

  // Both answers below are *derived* from the card being asked about, never
  // stored as a bare yes. Today that is belt and braces: there is one instance per
  // mounted row, each with `enabled = isSelected`, so moving from one card to
  // another is one instance going false and another going true, and there is no
  // previous answer to carry anywhere. Deriving costs nothing and survives a
  // caller that adds a second instance for "the selection", where a latch keyed
  // to `enabled` would carry one card's answer into the next.
  const [settledUrl, setSettledUrl] = useState<string | null>(null);
  const imageSettled = !imageUrl || settledUrl === imageUrl || isImageSettled(imageUrl);
  useEffect(() => {
    if (!imageUrl || isImageSettled(imageUrl)) return;
    // The fetch waits for the page to be asked for: starting it here regardless
    // would read a picture nobody may look at.
    if (!enabled) return;
    let cancelled = false;
    preloadImage(imageUrl).finally(() => { if (!cancelled) setSettledUrl(imageUrl); });
    return () => { cancelled = true; };
  }, [enabled, imageUrl]);

  // The cap belongs to one experience, not to "a card is open": a reader who
  // waited out a slow card and then chose another must not have the second one
  // declared ready on the first one's expired patience.
  const [cappedFor, setCappedFor] = useState<number | null>(null);
  const capReached = cappedFor === experienceId;
  useEffect(() => {
    // Cleared on close, not merely ignored: a closed card must not carry its
    // expired patience back into its next opening and be declared ready before
    // anything about it has been asked.
    if (!enabled) { setCappedFor(null); return; }
    const timer = setTimeout(() => setCappedFor(experienceId), READY_CAP_MS);
    return () => clearTimeout(timer);
  }, [enabled, experienceId]);

  if (!enabled) return false;
  if (capReached) return true;
  return !cardWaits && !details.isPending && !contents.isPending && findsSettled && placesSettled && imageSettled && locationsSettled;
}
