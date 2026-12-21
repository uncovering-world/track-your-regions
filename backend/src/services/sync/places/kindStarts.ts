/**
 * The kinds whose membership may begin later than the place, and what each
 * reads that start from (#3133, ADR-0273 decision 1): Art Museums at a
 * building's opening as a museum, Monuments & memorials at a memorial's
 * opening or dedication. The Valentin pens, a bunker of 1943, are a memorial
 * since 2015. The one declaration of the rule: the runs read their starts
 * from it (`museumSyncService.ts`, `landmarkSyncService.ts`), and a curator
 * sets a start in the Dates section only on these kinds (`kindStart.ts`).
 *
 * Writes nothing.
 */

import type { BuiltAsReading, LifetimeReading } from './lifetime.js';

/** The kind ids, as `experience_kinds` seeds them. */
export const ART_MUSEUMS_KIND_ID = 2;
export const MONUMENTS_KIND_ID = 6;

/** Wikidata's *memorial*: a dated class under it starts a memorial's membership (#3133). */
const MEMORIAL_ROOT = 'Q5003624';

/**
 * What says a monument was plainly built as one, so its later start is the
 * end of its works and is not asked (#3133, ADR-0275): Mount Rushmore was
 * begun in 1925 and dedicated in 1941. Its classes are under *monument*,
 * *memorial*, *statue*, *sculpture* or *war memorial*; none is under
 * *building*, *fortification*, *aerodrome* or *organisation* (a museum, an
 * institute), save a plain *building*; and the start is at most 20 years
 * after its beginning. Measured on the 34 later starts of the development
 * catalogue of 2026-12-20: it reads none on 21 monuments, and on none of the
 * 6 changes of use (the Valentin pens, the Buddenbrookhaus).
 */
const BUILT_AS_MONUMENT: BuiltAsReading = {
  classRoots: ['Q4989906', MEMORIAL_ROOT, 'Q179700', 'Q860861', 'Q575759'],
  otherUseRoots: ['Q41176', 'Q57821', 'Q62447', 'Q43229'],
  plainClasses: ['Q41176'],
  years: 20,
};

/**
 * What each kind that reads a membership's own start reads it from
 * (`LifetimeReading.begins`). Art Museums reads only a building's opening,
 * never an institution's, which dates its founding (#3105); Monuments &
 * memorials reads a dedication and a dated *memorial* class too, and none on a
 * monument plainly built as one (ADR-0275).
 */
export const START_READINGS: Readonly<Record<number, NonNullable<LifetimeReading['begins']>>> = {
  [ART_MUSEUMS_KIND_ID]: { dedications: false, classRoots: [], buildingsOnly: true },
  [MONUMENTS_KIND_ID]: { dedications: true, classRoots: [MEMORIAL_ROOT], buildingsOnly: false, builtAs: BUILT_AS_MONUMENT },
};

/** The kinds that read a start of their own: only these take one, from a run or a curator. */
export const KINDS_READING_A_START: readonly number[] = Object.keys(START_READINGS).map(Number);
