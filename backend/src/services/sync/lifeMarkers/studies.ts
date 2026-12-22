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

/** The markers chosen once those where the person only studied are out, and how many of these there were. */
export type ChosenWithoutStudies = Choice & { studied: number };

/**
 * Chooses again without the markers `studiesOf` names, until it names none: one
 * person's markers within 150 m are one place, and a school that is out must
 * not keep out the house beside it where they lived.
 */
export async function chooseWithoutStudies(
  markers: readonly LifeMarker[],
  choose: (left: readonly LifeMarker[]) => Choice,
  studiesOf: (chosen: readonly ChosenMarker[]) => Promise<ReadonlySet<string>>,
): Promise<ChosenWithoutStudies> {
  const out = new Set<string>();
  for (;;) {
    const choice = choose(markers.filter(({ ref }) => !out.has(ref)));
    const studies = await studiesOf(choice.chosen);
    if (studies.size === 0) return { ...choice, studied: out.size };
    for (const ref of studies) out.add(ref);
  }
}
