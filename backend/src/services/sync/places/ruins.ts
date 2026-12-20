/**
 * A place's ruins as its item tells them (#3135, ADR-0267 decision 4): the
 * view of the place's condition a run reports beside its periods
 * (`places/lifetime.ts`), where the item tells remains (`remainsTold`,
 * `places/gone.ts`). A ruin a run reads ends nothing, so it is a fill, and
 * the place stands in every kind that offers it.
 *
 * - **Its start**, in order: the ruin class statement's own start
 *   (`ruinClassStart`); the end the item states where the kind's rule does not
 *   take it as the place's end (`endStated`: St. Nicholas Church in Hamburg,
 *   1943; Fountains Abbey, 1539); or not known
 *   (the Parthenon, "In ruins"). No ruin is read from age.
 * - **An end asked beside remains** (`endBesideRemains`): the item says the
 *   place was destroyed, so the run reports no view of its ruins, and the
 *   question about its end offers the ruin as an answer (the Colossus of
 *   Rhodes).
 * - **No remains told**: an empty view, which takes off through the gate a
 *   ruin the source wrote; where only the map could tell and no layer was
 *   read, no view, and the place's ruins stay as they are.
 * - **A ruin the place's standing cannot hold** (`conditionsFault`) is not
 *   reported: it lies within one of the periods the place stood, or none.
 */

import { comparePlaceDates, PLACE_RUINED, conditionsFault, type CalendarDay } from '@tyr/shared/lifetime';
import type { SourcedDate, SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import type { LifetimeView } from '../lifetimeWrites.js';
import type { StandingFacts } from '../subset/standing.js';
import { dateOfStatement, statementId } from '../statedDate.js';

/** The property a ruin's start read from its class is cited by: the class statement (`P31`) whose qualifier dates it. */
const CLASS_PROPERTY = 'P31';

/**
 * The earliest start of the item's ruin classes (`ruinClasses`, under
 * *ruins*), each read from its statement's own start time or point in time
 * (`classTimes`), or null where none is dated: Coventry's old cathedral is
 * *ruins* since 1940. Of 221 ruin class statements on offered places on
 * 2026-12-17, 8 carried one.
 */
export function ruinClassStart(facts: StandingFacts, ruinClasses: ReadonlySet<string>, today: CalendarDay): SourcedDate | null {
  const starts = facts.classTimes.filter((dated) => ruinClasses.has(dated.cls)).flatMap((dated) => {
    const at = dateOfStatement({ time: dated.time, julian: dated.julian, circa: false }, today.year);
    return at ? [{ ...at, property: CLASS_PROPERTY, statement: statementId(dated.statement) }] : [];
  });
  return starts.reduce<SourcedDate | null>((first, date) => (first && comparePlaceDates(first, date) <= 0 ? first : date), null);
}

/**
 * What a run read of a place's remains: whether the item tells them, whether
 * its end is asked beside them, its ruin class's start, and the last end it
 * states that nothing outlived (`endStatedOf`, `places/lifetime.ts`).
 */
export interface RemainsRead {
  remains: boolean | null;
  endAsked: boolean;
  classStart: SourcedDate | null;
  endStated: SourcedDate | null;
}

/** The view with the place's ruins as the item tells them, or as it stands where the run reads none. */
export function withRuins(view: LifetimeView, read: RemainsRead, today: CalendarDay): LifetimeView {
  if (read.remains === null || (read.remains && read.endAsked)) return view;
  if (!read.remains) return { ...view, place: { ...view.place, [PLACE_RUINED]: [] } };
  const ruin: SourcedPeriod = {
    from: read.classStart ?? read.endStated, ended: false, until: null, ending: null, what: null,
  };
  if (conditionsFault(PLACE_RUINED, [ruin], view.place.stood ?? [], today)) return view;
  return { ...view, place: { ...view.place, [PLACE_RUINED]: [ruin] } };
}
