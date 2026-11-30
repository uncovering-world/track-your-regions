/**
 * The figures a kind's rule weighed a membership by (#2650): the place's
 * Wikipedia editions, readers a year and marks, the bars of the run that judged
 * it and the kind's median, which the refused and the arriving card fold under
 * their answers.
 */

import { getExperiencesReviewAdmissionFiguresByMembershipId } from './client.generated';
import type { AdmissionFigures } from './client.generated';

// What the call answers is declared once, as a backend schema (ADR-0066).
export type { AdmissionFigures } from './client.generated';

/** The membership's figures, its run's bars (null where none was read) and its kind's median. */
export function fetchAdmissionFigures(membershipId: number): Promise<AdmissionFigures> {
  return getExperiencesReviewAdmissionFiguresByMembershipId(membershipId);
}
