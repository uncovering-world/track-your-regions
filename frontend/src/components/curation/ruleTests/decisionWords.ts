/** The saved decision names the route; measured figures alone never turn an alternative route into the reason for admission. */
import type { AdmissionFigures } from '../../../api/admissionFigures';
import { overTheWorldLine } from './ruleTestWords';
import { CURATOR_CODES } from '../admissionWords';

export function worldOutcome(figures: AdmissionFigures): string {
  const { decision, nearby } = figures;
  if (decision.museumRule) return 'Not the deciding step';
  if (nearby?.read === 'read') return 'Continued to nearby';
  if (decision.reason === 'kept-as-last-read') return 'Kept as last read';
  if (decision.admitted && decision.tier === 'world'
    && (decision.reason === null || decision.reason === 'admitted-by-a-mark')) {
    return overTheWorldLine(figures) ? 'Passed' : 'Saved world admission';
  }
  if (decision.reason === 'below-world-bars') return 'No qualifying route';
  return 'Not the deciding step';
}

export function nearbyOutcome({ decision, nearby }: AdmissionFigures): string {
  if (nearby?.read === 'notNeeded') return 'Not needed';
  if (!nearby || nearby.read === 'unread') return 'Not recorded';
  if (decision.reason === 'kept-surroundings-unread') return 'Kept pending new data';
  if (decision.reason === 'stays-surroundings') return 'Passed the retention rule';
  if (decision.reason === 'admitted-surroundings') return 'Passed';
  if (nearby.minimums.some(test => test.result === 'failed')) return 'Stopped at a minimum';
  if (nearby.tooFew !== null) return 'Too few neighbours';
  return 'No qualifying route';
}

/** Only these saved reasons are decisions by fame. A museum, class, map, work or curator has its own rule. */
export function isFameDecision({ decision, world }: AdmissionFigures): boolean {
  if (decision.pinned || decision.museumRule) return false;
  if (decision.reason === null) return world !== null && decision.tier !== null;
  return [
    'below-world-bars', 'admitted-by-a-mark', 'kept-as-last-read',
    'admitted-surroundings', 'stays-surroundings', 'kept-surroundings-unread',
    'below-surroundings-cut', 'under-surroundings-editions', 'under-surroundings-readers', 'too-few-neighbours',
  ].includes(decision.reason);
}

/** A saved outcome, not a fresh verdict recomputed from the measurements shown below it. */
export function decisionHeading(figures: AdmissionFigures): string {
  const { decision } = figures;
  if (decision.pinned || (decision.reason !== null && CURATOR_CODES.has(decision.reason))) {
    return decision.admitted ? 'Included by a curator’s decision' : 'Kept out by a curator’s decision';
  }
  if (decision.reason === 'kept-as-last-read' || decision.reason === 'kept-surroundings-unread') return 'Kept pending new data';
  if (decision.reason === 'stays-surroundings') return 'Kept by the retention rule';
  if (!isFameDecision(figures)) return decision.admitted ? 'Included by this kind’s own rule' : 'Not included by this kind’s own rule';
  if (decision.admitted) return decision.tier === 'surroundings' ? 'Included through nearby selection' : 'Included through world selection';
  return 'Not included: no complete selection route';
}
