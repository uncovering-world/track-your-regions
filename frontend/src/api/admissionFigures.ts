/**
 * A kind's rule as tests on a membership (#2179): the world tier's against the
 * bars of the run that judged it, each beside the kind's best-known place, the
 * surroundings tier's as that run kept them, each beside the best place within
 * the radius as the run saw it (#2783), and the place's Wikipedia languages,
 * which the arriving and the refused card open under their reason.
 */

import { getExperiencesReviewAdmissionFiguresByMembershipId } from './curatorClient.generated';
import type { AdmissionFigures } from './curatorClient.generated';

// What the call answers is declared once, as a backend schema (ADR-0066).
export type { AdmissionFigures } from './curatorClient.generated';

/** The membership's tests: the world's (null where no run read bars), nearby, and its languages. */
export function fetchAdmissionFigures(membershipId: number): Promise<AdmissionFigures> {
  return getExperiencesReviewAdmissionFiguresByMembershipId(membershipId);
}
