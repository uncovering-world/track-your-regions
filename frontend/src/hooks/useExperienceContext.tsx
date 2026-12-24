/**
 * Experience Context - Shared state for experiences display
 *
 * Provides:
 * - experiences: fetched when regionId changes
 * - selectedExperienceId: the open card — what the address names (#644), so a
 *   card is a place a reader can send, refresh and come back to
 * - what the map is showing, so the list can answer about the view (#553)
 *
 * Hover is deliberately *not* here: what the pointer is over changes on every
 * mouse move, and a context value is one object, so keeping it here re-rendered
 * every consumer — the map included — for each event. It lives in
 * `useHoverContext`, whose provider this one nests.
 *
 * Pictures are not preloaded here; `utils/imagePreload.ts` records why, and
 * where it happens instead.
 */

import { createContext, useContext, useState, useMemo, useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  type Experience, type DrawnGround, type ImageCredit, type ExperienceLocation, type PersonPortrait,
} from '../api/experiences';
import { sectionRows } from '../components/shared/sectionMarks';
import { usePastYear } from '../components/shared/pastYear';
import { useAppAddress } from './useAppAddress';
import { useCardPastTheCut } from './useCardPastTheCut';
import { useRegionList } from './useRegionList';
import { useFoldedCard } from './useFoldedCard';
import { HoverProvider } from './useHoverContext';
import { useRegionTail, type RegionTail } from './useRegionTail';
import { useNoLonger, type RegionNoLonger } from './useNoLonger';
import { useTailLocations } from './useTailLocations';
import type { MapView } from '../utils/viewBounds';
import { effectiveNarrowings, kindTypeIndex, type KindTypeEntry } from '../utils/kindTypeIndex';
import type { Narrowing } from '../utils/typeChoices';

// Re-export image utilities from their canonical location for backward compatibility
export { toThumbnailUrl, extractImageUrl } from '../utils/imageUrl';


interface ExperienceContextType {
  // Experiences for current region
  experiences: Experience[];
  experiencesLoading: boolean;
  /** Asks again for the region's list; null unless the read failed and there is no list to show. */
  retryExperiences: (() => void) | null;
  /** Whether the caller may curate the region itself — add to it, see what it rejected (#613). */
  curatesRegion: boolean;
  totalExperiences: number;
  /** Where the list ends before the region does and the map shows more than it holds: how much of the region is here. */
  listCut: { shown: number; total: number; zoomReads: boolean } | null;
  /** The region has more places than its list holds. */
  regionCut: boolean;
  /**
   * Each kind's section (ADR-0217 decision 7): the places that no longer stand
   * here or are no longer listed, the kinds whose section is open, and the
   * places the map draws while it is (`useNoLonger`).
   */
  noLonger: RegionNoLonger;

  // Current region ID (for filtering locations)
  regionId: number | null;

  // Exploration mode (right panel open)
  isExploring: boolean;

  /**
   * What the map is showing, published on `moveend` (#553).
   *
   * Null until the map has moved once, and null when there is no map at all —
   * WebGL missing, or a surface that never mounts one. Null means "no view to
   * answer about", which the list reads as the whole region rather than as an
   * empty one: a reader without a map must not lose their list.
   */
  viewBounds: MapView | null;
  setViewBounds: (bounds: MapView | null) => void;
  /** A view the list asks the map to go back to, until the map has taken it (#3637). */
  viewToShow: MapView | null;
  showView: (view: MapView | null) => void;

  /** The address names another region, or none, and the map still shows this one. */
  isLeavingRegion: boolean;

  // The open card: read from the address, written into it. Opening and closing
  // are steps the visitor took, so Back undoes them.
  selectedExperienceId: number | null;
  setSelectedExperienceId: (id: number | null) => void;
  toggleSelectedExperience: (id: number) => void;

  /**
   * The part of the open card's object whose own card replaces the object's
   * (#1271), from the address like the card itself. Opening and closing one are
   * steps; dropping one the object does not hold is a correction.
   */
  selectedPointId: number | null;
  openPoint: (experienceId: number, pointId: number, pointName: string) => void;
  closePoint: () => void;
  dropPoint: () => void;

  // Map fly-to trigger (set by a click in the list or by the address, consumed by the map)
  flyToExperienceId: number | null;
  /** The place came with the address, so the map frames its region first and then goes to it. */
  fliesOnArrival: boolean;
  /** Of a whole, the part the list or a link opened, by its pin's id: the map goes to that one. */
  flyToPointId: number | null;
  triggerFlyTo: (id: number, pointId?: number) => void;
  clearFlyTo: () => void;

  /** A place by id: one the list holds, or one a tail read holds (`useRegionTail`). */
  getExperienceById: (id: number) => Experience | undefined;

  /** What of the region's places the list and the map show; `useShownPlaces` applies it. */
  placeFilter: PlaceFilter;
  setPlaceFilter: (change: Partial<PlaceFilter>) => void;

  /** What each kind is narrowed to, by kind name (#589, #3361), only while the kind still offers it; a kind absent from it shows every place. */
  kindNarrowings: ReadonlyMap<string, Narrowing>;
  /** Per kind name, its id, what its places offer to narrow by and how many places it holds (`kindTypeIndex`). */
  kindTypeIndex: ReadonlyMap<string, KindTypeEntry>;
  /** Change what one kind is narrowed to: its type, or whether only people known worldwide are left. */
  narrowKind: (kindName: string, to: Narrowing) => void;

  /**
   * What a crowded city leaves out of the region's list (ADR-0172, #2201): the
   * counts, the kinds whose tail is open and their places, and the open card
   * where only a tail holds it (`useRegionTail`).
   */
  tail: RegionTail;
  /**
   * By place id, the points of the tail's cards opened in this region, which the
   * region's batch leaves out (`useTailLocations`): what a tail's row is read
   * over, and what the map draws a tail's place made of parts by.
   */
  tailPoints: Readonly<Record<number, ExperienceLocation[]>>;
  /** By place id, the ground of an opened tail card's place that stands on its own outline or line (#2652). */
  tailGrounds: Readonly<Record<number, DrawnGround>>;
  /** Whether where the open place of a tail stands has been read, as `locationsSettled` says it of the region's. */
  isCardSettled: boolean;

  /** The portraits of the people the list names, by their Wikidata item (ADR-0313): a person without one has no key. */
  portraits: Readonly<Record<string, PersonPortrait>>;

  /**
   * The artwork the pointer is over, shown as an overlay on the map.
   *
   * The credit rides with the URL rather than being looked up where the overlay
   * is drawn, for the same reason the hover store carries one: the map has no
   * work in scope, and a 500 px photograph with nobody named under it is exactly
   * what the licence forbids.
   */
  artworkPreview: ArtworkPreview | null;
  setArtworkPreview: (preview: ArtworkPreview | null) => void;
}

/** A work's picture as the map's overlay needs it: the image, and whose it is. */
export interface ArtworkPreview {
  url: string;
  credit?: ImageCredit | null;
}

/** Which of a region's places are shown: one kind or every one, and what is left out of them. */
export interface PlaceFilter {
  kindId: number | null;
  /** Only the places the traveller has not been to. */
  notSeen: boolean;
  /** Only those that arrived since the traveller was last here. */
  onlyNew: boolean;
  /** Only those whose name holds what was typed. */
  name: string;
}

const EVERY_PLACE: PlaceFilter = { kindId: null, notSeen: false, onlyNew: false, name: '' };

/** No kind narrowed: one shared instance, so an unchanged choice keeps its identity. */
const NO_NARROWINGS: ReadonlyMap<string, Narrowing> = new Map();

const ExperienceContext = createContext<ExperienceContextType | null>(null);


interface ExperienceProviderProps {
  regionId: number | null;
  isExploring: boolean;
  children: ReactNode;
}

export function ExperienceProvider({ regionId, isExploring, children }: ExperienceProviderProps) {
  const { address, go } = useAppAddress();
  // The open card is what the address names — and only while this provider is
  // on the region the address names. During a restore the region arrives after
  // the address, and this provider is still on the previous region, or on none:
  // its list must not be asked about a card of the region that is on its way.
  const onAddressedRegion = address !== null && address.regionId === regionId;
  const isLeavingRegion = address !== null && !onAddressedRegion;
  const selectedExperienceId = onAddressedRegion ? address.experienceId : null;
  const selectedPointId = selectedExperienceId !== null ? (address?.pointId ?? null) : null;
  const [viewToShow, showView] = useState<MapView | null>(null);
  const [flight, setFlight] = useState<{ to: number; point?: number; onArrival: boolean } | null>(null);
  // Held for the region it was set in, as the narrowings under it are.
  const [filterFor, setFilterFor] = useState<{ regionId: number | null; filter: PlaceFilter } | null>(null);
  const placeFilter = filterFor !== null && filterFor.regionId === regionId ? filterFor.filter : EVERY_PLACE;
  // Held for the region it was chosen in, as the view below is: a type chosen in
  // Lazio says nothing about Toscana's list, and carrying it over would narrow the
  // new list for the render before anything reset it.
  const [narrowedFor, setNarrowedFor] = useState<{ regionId: number | null; kinds: ReadonlyMap<string, Narrowing> } | null>(null);
  const chosenNarrowings = narrowedFor !== null && narrowedFor.regionId === regionId ? narrowedFor.kinds : NO_NARROWINGS;
  const narrowKind = useCallback((kindName: string, to: Narrowing) => {
    setNarrowedFor(prev => {
      const next = new Map(prev !== null && prev.regionId === regionId ? prev.kinds : NO_NARROWINGS);
      next.set(kindName, to);
      return { regionId, kinds: next };
    });
  }, [regionId]);
  const setPlaceFilter = useCallback((change: Partial<PlaceFilter>) => {
    setFilterFor(prev => ({
      regionId, filter: { ...(prev !== null && prev.regionId === regionId ? prev.filter : EVERY_PLACE), ...change },
    }));
    // A type is chosen within the one kind on screen, and is not kept once that kind is left: nothing would show it.
    if (change.kindId !== undefined && change.kindId !== placeFilter.kindId) {
      setNarrowedFor(prev => prev && { ...prev, kinds: new Map([...prev.kinds].map(([name, by]) => [name, { ...by, type: null }])) });
    }
  }, [regionId, placeFilter.kindId]);
  const [artworkPreview, setArtworkPreview] = useState<ArtworkPreview | null>(null);
  // Held for the region it was measured in: a view belongs to the map that was
  // showing that region, and carrying it into the next one would filter the new
  // list by the old camera for the render before the map moves.
  const [boundsFor, setBoundsFor] = useState<{ regionId: number | null; bounds: MapView } | null>(null);
  const viewBounds = boundsFor !== null && boundsFor.regionId === regionId ? boundsFor.bounds : null;
  const setViewBounds = useCallback(
    (bounds: MapView | null) => setBoundsFor(bounds ? { regionId, bounds } : null),
    [regionId],
  );

  // Fetch experiences for the selected region, with each kind's section:
  // today's, or as of the year the traveller set (#2653), whose sections add
  // what was not yet listed.
  const listYear = usePastYear();
  const { data, isLoading, retry: retryExperiences, listed, portraits, regionCut, listCut } = useRegionList(regionId, viewBounds);
  const sections = useMemo(() => (data ? sectionRows(data) : undefined), [data]);


  // A card this list does not hold — hidden, rejected, in another region, or
  // not there at all — is dropped from the address once the list has answered,
  // in place and in silence: one answer for all four, as the list itself gives.
  //
  // Only a *successful* answer counts. Not the empty list that stands in while
  // the real one loads, and not a failed read either: a read that did not
  // arrive says nothing about what the region holds, and treating it as "no
  // such card" would let one 500 rewrite a link somebody shared — and not give
  // it back when the API recovered, since the card would be gone from the
  // address the retry reads.
  //
  // Except a card a merge folded into another place (#1247): its address opens
  // the surviving place's card, which the list holds where it held the folded
  // one, so the `e` segment moves to the survivor rather than being dropped.
  //
  // And except a card the region's tail holds (ADR-0172, #2201): a crowded-out
  // place search found, which the list leaves out by design. The tail is asked
  // before the card is called missing (`useRegionTail`).
  //
  // And except a card a kind's section holds (ADR-0217 decision 7): Nelson's
  // Pillar, found by search, opens in Dublin's Monuments & memorials section.
  //
  // And except a card past the end of a list the limit cuts: it is one of the
  // region's places, so its row joins the list while its card is open
  // (`useCardPastTheCut`).
  const listHoldsSelected = selectedExperienceId !== null && listed.some(e => e.id === selectedExperienceId);
  const tail = useRegionTail({
    regionId, counts: data?.crowdedOut, selectedExperienceId, listHoldsSelected,
  });
  const noLonger = useNoLonger({ regionId, rows: sections, selectedExperienceId, listHoldsSelected });
  const sectionCard = selectedExperienceId === null || listHoldsSelected ? undefined : noLonger.find(selectedExperienceId);
  const { points: tailPoints, grounds: tailGrounds, isCardSettled } = useTailLocations(regionId, tail.card?.id ?? null);
  const past = useCardPastTheCut({
    regionId, year: listYear, id: selectedExperienceId,
    asked: regionCut && !listHoldsSelected && sectionCard === undefined
      && tail.settled && tail.card === null,
  });
  const pastCard = past.card;
  const experiences = useMemo(() => (pastCard === null ? listed : [...listed, pastCard]), [listed, pastCard]);
  // What each kind offers to narrow by, off the region's whole list, and the choices
  // that still hold against it: the list and the map read the one answer (#589).
  // A curator's answer also carries rejected places, which the list folds away:
  // they offer nothing to narrow by and count toward no kind.
  const typeIndex = useMemo(
    () => kindTypeIndex(experiences.filter(exp => !exp.is_rejected), chosenNarrowings), [experiences, chosenNarrowings],
  );
  const kindNarrowings = useMemo(() => effectiveNarrowings(typeIndex), [typeIndex]);
  const cardMissing = address !== null && onAddressedRegion && data !== undefined
    && selectedExperienceId !== null && !listHoldsSelected && sectionCard === undefined
    && tail.settled && tail.card === null && past.settled && past.card === null;
  const foldedInto = useFoldedCard(selectedExperienceId, cardMissing);
  useEffect(() => {
    if (address === null || !cardMissing || foldedInto === undefined) return;
    go(
      { ...address, experienceId: foldedInto?.id ?? null, pointId: foldedInto?.pointId ?? null },
      { replace: true, names: { experience: foldedInto?.name, point: foldedInto?.pointName } },
    );
  }, [address, cardMissing, foldedInto, go]);

  // Bring the card's slug up to date once the list names it. A deep link
  // carries whatever slug it was made with, or none — which is the shape the
  // region's own canonicalisation leaves behind, since that write knows the
  // region's name and not the card's. In place: a correction, not a step.
  // Written on the latest address, not the one this render holds: a part's
  // card drops a part its object does not hold from an effect that runs before
  // this one, in the commit that brings the list, and the rendered address
  // still names that part.
  const openCard = selectedExperienceId === null
    ? undefined
    : experiences.find(e => e.id === selectedExperienceId) ?? sectionCard ?? tail.card ?? undefined;
  useEffect(() => {
    if (address === null || !openCard?.name) return;
    const name = openCard.name;
    go(at => (at.experienceId === openCard.id ? at : null), { replace: true, names: { experience: name } });
  }, [address, openCard, go]);

  // Written through refs so the two setters keep one identity across
  // addresses and lists: ExperienceMarkers and the list build their handlers
  // on them, and rebuild everything they draw when those change.
  const addressRef = useRef(address);
  addressRef.current = address;
  // A place by id: the list's, or one a section or a tail read holds — never
  // added to the list, so it counts toward nothing the list counts.
  // Keyed once per list: the pin batch asks for every place it holds, which on
  // Europe is about 8,000 asks against 5,000 rows.
  const listedById = useMemo(() => new Map(experiences.map(exp => [exp.id, exp])), [experiences]);
  const placeById = useCallback(
    (id: number): Experience | undefined => listedById.get(id) ?? noLonger.find(id) ?? tail.find(id),
    [listedById, noLonger, tail],
  );
  const placeByIdRef = useRef(placeById);
  placeByIdRef.current = placeById;
  /** The place, and the part of it, the map has been taken to, or that was opened on it. */
  const shownRef = useRef<{ id: number; part: number | null } | null>(null);
  const selectedRef = useRef(selectedExperienceId);
  selectedRef.current = selectedExperienceId;

  // Opening and closing a card are steps the visitor took: pushed, so Back
  // closes what was opened and reopens what was closed. The name rides along
  // as the slug.
  const setSelectedExperienceId = useCallback((id: number | null) => {
    const at = addressRef.current;
    if (at === null) return;
    const name = id === null ? undefined : placeByIdRef.current(id)?.name;
    shownRef.current = id === null ? null : { id, part: null };
    go(at2 => ({ ...at2, experienceId: id }), { names: { experience: name } });
  }, [go]);
  // A part's card is a step too (#1271): opened from its row or its pin, it
  // opens its object's card with it, and Back returns to the object's card.
  const openPoint = useCallback((experienceId: number, pointId: number, pointName: string) => {
    if (addressRef.current === null) return;
    const name = placeByIdRef.current(experienceId)?.name;
    shownRef.current = { id: experienceId, part: pointId };
    go(at2 => ({ ...at2, experienceId, pointId }), { names: { experience: name, point: pointName } });
  }, [go]);
  const closePoint = useCallback(() => {
    if (addressRef.current === null) return;
    go(at2 => ({ ...at2, pointId: null }));
  }, [go]);
  // A part the object does not hold — withdrawn, hidden, or another object's —
  // leaves the address in place and in silence, as a missing card does.
  const dropPoint = useCallback(() => {
    if (addressRef.current === null) return;
    go(at2 => ({ ...at2, pointId: null }), { replace: true });
  }, [go]);

  // Nothing preloads a region's pictures here: a fetch of
  // `extractImageUrl(exp.image_url)` — the original — for every experience the
  // moment a region is explored is hundreds of requests for Europe, of full-size
  // files no view renders, since every surface renders a `toThumbnailUrl()`
  // variant instead (120, 250, 330, 500, 720, 960). Such a preload warms bytes
  // that are never displayed (#557).
  //
  // A card's picture is warmed where it is about to be needed instead: the row
  // fetches the exact thumbnail it will render once the pointer rests on it, and a
  // card will not open until its picture has settled — see `imagePreload.ts` and
  // `useExperienceCardReady.ts`.

  const getExperienceById = placeById;

  const toggleSelectedExperience = useCallback((id: number) => {
    setSelectedExperienceId(selectedRef.current === id ? null : id);
  }, [setSelectedExperienceId]);

  // A place the list or the map opened is already where the reader looks. One the address opened (a
  // link somebody sent, a search, Back) may be a dot on all of Europe, so the map is taken to it.
  const openId = openCard?.id ?? null;
  useEffect(() => {
    if (selectedExperienceId === null) shownRef.current = null;
    // The map may still wait to go to a place closed meanwhile, or left for one pressed on it. Of a part
    // closed, or that the place does not hold, the place is still open.
    setFlight((held) => {
      if (!held?.onArrival || (held.to === selectedExperienceId && (held.point ?? null) === selectedPointId)) return held;
      return held.to === selectedExperienceId && selectedPointId === null ? { ...held, point: undefined } : null;
    });
    if (openId === null) return;
    const shown = shownRef.current;
    shownRef.current = { id: openId, part: selectedPointId };
    // From a part back to its place the map goes by its own way back (`useWayBack`).
    if (shown?.id === openId && (selectedPointId === null || shown.part === selectedPointId)) return;
    setFlight({ to: openId, point: selectedPointId ?? undefined, onArrival: true });
  }, [openId, selectedExperienceId, selectedPointId]);

  const triggerFlyTo = useCallback((id: number, point?: number) => {
    setFlight({ to: id, point, onArrival: false });
  }, []);

  const clearFlyTo = useCallback(() => {
    setFlight(null);
  }, []);

  const value = useMemo<ExperienceContextType>(() => ({
    experiences,
    experiencesLoading: isLoading,
    retryExperiences,
    curatesRegion: data?.curatesRegion ?? false,
    totalExperiences: data?.total || 0,
    listCut,
    regionCut,
    noLonger,
    regionId,
    isLeavingRegion,
    isExploring,
    viewBounds,
    setViewBounds,
    viewToShow,
    showView,
    selectedExperienceId,
    setSelectedExperienceId,
    toggleSelectedExperience,
    selectedPointId,
    openPoint,
    closePoint,
    dropPoint,
    flyToExperienceId: flight?.to ?? null,
    flyToPointId: flight?.point ?? null,
    fliesOnArrival: flight?.onArrival ?? false,
    triggerFlyTo,
    clearFlyTo,
    getExperienceById,
    placeFilter,
    setPlaceFilter,
    kindNarrowings,
    kindTypeIndex: typeIndex,
    narrowKind,
    tail,
    tailPoints,
    tailGrounds,
    isCardSettled,
    portraits,
    artworkPreview,
    setArtworkPreview,
  }), [data, isLoading, retryExperiences, experiences, noLonger, regionId, isLeavingRegion, isExploring, viewBounds, setViewBounds, viewToShow, selectedExperienceId, setSelectedExperienceId, toggleSelectedExperience, selectedPointId, openPoint, closePoint, dropPoint, flight, triggerFlyTo, clearFlyTo, getExperienceById, placeFilter, setPlaceFilter, kindNarrowings, typeIndex, narrowKind, tail, tailPoints, tailGrounds, isCardSettled, portraits, listCut, regionCut, artworkPreview]);

  return (
    <ExperienceContext.Provider value={value}>
      <HoverProvider>{children}</HoverProvider>
    </ExperienceContext.Provider>
  );
}

export function useExperienceContext(): ExperienceContextType {
  const context = useContext(ExperienceContext);
  if (!context) {
    throw new Error('useExperienceContext must be used within an ExperienceProvider');
  }
  return context;
}
