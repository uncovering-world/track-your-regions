/**
 * The person whose places the map shows together (#3462): a reader of Famous
 * people's places asks where all of Mary, Queen of Scots's are, and the map flies
 * to them, draws their pins larger and everything else paler.
 *
 * What is held is the reader's press alone. Whose pins stand out is derived
 * from it and from the region's list as it is narrowed, so a press the list no
 * longer bears out is over: the person left it with the region, the year, the
 * kind or a filter, the list itself was left, or a place that is not theirs was
 * opened. It is taken back during the render that finds so, so no pin is drawn
 * pale for it, and a person who comes back to the list comes back unpressed.
 *
 * A context of its own, so a press draws again only what shows it.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { Experience } from '../api/experiences';
import { peopleOfSeveralPlaces, type PersonPlaces } from '../utils/personRows';
import { useExperienceContext } from './useExperienceContext';
import { useShownPlaces } from './useShownPlaces';

export interface ShownPerson extends PersonPlaces {
  /** Their Wikidata item. */
  qid: string;
  /** The press itself: the map flies to their places once for each. */
  press: object;
  /** Every place of theirs in the region is at hand, so the map may fly. */
  isWhole: boolean;
}

interface PeopleOnMap {
  /** The people the map can show so (`peopleOfSeveralPlaces`). */
  people: ReadonlyMap<string, PersonPlaces>;
  shown: ShownPerson | null;
  /** Shows a person's places, or ends it where theirs are shown. */
  toggle: (qid: string) => void;
  end: () => void;
}

interface Press {
  regionId: number | null;
  qid: string;
  press: object;
  /** The kind's own rows did not load before, and the press asked for them again. */
  isAsking: boolean;
}

const NO_PLACES: Experience[] = [];
const NOBODY: PeopleOnMap = { people: new Map(), shown: null, toggle: () => {}, end: () => {} };

const ShownPersonContext = createContext<PeopleOnMap>(NOBODY);

/** Whose places the map shows together, and the ways to begin and end it; nobody's outside the map screen. */
export const useShownPerson = (): PeopleOnMap => useContext(ShownPersonContext);

export function ShownPersonProvider({ children }: { children: ReactNode }) {
  const {
    experiences, experiencesLoading, kindAwaited, listCut, regionId, isExploring, placeFilter: { kindId }, selectedExperienceId,
  } = useExperienceContext();
  // Their heads, each with its button, stand in this kind's list and nowhere else.
  const isListed = isExploring && kindId === FAMOUS_PEOPLES_PLACES_KIND_ID;
  const rows = useMemo(() => (isListed ? experiences.filter(place => !place.is_rejected) : NO_PLACES), [isListed, experiences]);
  const listed = useShownPlaces(rows);
  const people = useMemo(() => peopleOfSeveralPlaces(listed), [listed]);

  const [held, setHeld] = useState<Press | null>(null);
  const person = held === null ? undefined : people.get(held.qid);
  // A list on its way says nobody has left it: another year's may hold them too.
  const isOnItsWay = experiencesLoading || kindAwaited;
  const isOver = held !== null && (held.regionId !== regionId || !isListed
    || (person === undefined ? !isOnItsWay : selectedExperienceId !== null && !person.placeIds.has(selectedExperienceId)));
  if (isOver) setHeld(null);

  const retry = listCut?.retry ?? null;
  const toggle = useCallback((qid: string) => {
    if (held?.qid === qid) { setHeld(null); return; }
    const press = {};
    setHeld({ regionId, qid, press, isAsking: retry !== null });
    const asked = () => setHeld(now => (now?.press === press ? { ...now, isAsking: false } : now));
    retry?.().then(asked, asked);
  }, [held, regionId, retry]);
  const end = useCallback(() => setHeld(null), []);

  const isHeld = held !== null;
  useEffect(() => {
    if (!isHeld) return undefined;
    // A menu, a dialog or the search that Escape closes keeps the key to itself.
    const byKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) end(); };
    window.addEventListener('keydown', byKey);
    return () => window.removeEventListener('keydown', byKey);
  }, [isHeld, end]);

  const isWhole = !isOnItsWay && held?.isAsking === false;
  const shown = useMemo(
    () => (held === null || isOver || person === undefined ? null : { ...person, qid: held.qid, press: held.press, isWhole }),
    [held, isOver, person, isWhole],
  );
  const value = useMemo(() => ({ people, shown, toggle, end }), [people, shown, toggle, end]);
  return <ShownPersonContext.Provider value={value}>{children}</ShownPersonContext.Provider>;
}
