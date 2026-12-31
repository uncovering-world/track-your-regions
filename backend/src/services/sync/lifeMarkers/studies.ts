/**
 * A place where the person only studied is no place of Famous people's places
 * (ADR-0294 decision 6): a traveller finds the gymnasium Leibniz went to, and
 * nothing of him there. The rule is the kind's, whatever source brings a place,
 * so both sources ask `studiedOnly`. It speaks of a place that has nothing else:
 * one where the person's own museum stands stays whatever they did there, and
 * knowing of a museum is the asking source's.
 */

import type { CommemoratedSubject } from '@tyr/shared/commemorates';
import type { LifeMarker } from './candidates.js';
import type { Choice, ChosenMarker } from './choice.js';

/**
 * Whether everybody the place is known for only studied there. A person whose
 * acts were not read, or of whom the reading found none, is not one of them:
 * what they did there is not known.
 */
export function studiedOnly(lives: readonly Pick<CommemoratedSubject, 'acts'>[]): boolean {
  return lives.length > 0 && lives.every(({ acts }) => acts?.length === 1 && acts[0] === 'studied');
}

/** Who only studied at each place left out for that, by the place's ref: the names of the lives the answer was read of. */
export type Studied = ReadonlyMap<string, readonly string[]>;

/** The markers chosen once those where the person only studied are out, and these. */
export type ChosenWithoutStudies = Choice & { studied: Studied };

/**
 * Chooses again without the markers `studiesOf` names, until it names none: one
 * person's markers within 150 m are one place, and a school that is out must
 * not keep out the house beside it where they lived.
 */
export async function chooseWithoutStudies(
  markers: readonly LifeMarker[],
  choose: (left: readonly LifeMarker[]) => Choice,
  studiesOf: (chosen: readonly ChosenMarker[]) => Promise<Studied>,
): Promise<ChosenWithoutStudies> {
  const out = new Map<string, readonly string[]>();
  for (;;) {
    const choice = choose(markers.filter(({ ref }) => !out.has(ref)));
    const studies = await studiesOf(choice.chosen);
    if (studies.size === 0) return { ...choice, studied: out };
    for (const [ref, people] of studies) out.set(ref, people);
  }
}
