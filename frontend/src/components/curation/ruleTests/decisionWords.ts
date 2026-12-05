/** The saved decision names the route; measured figures alone never turn an alternative route into the reason for admission. */
import type { AdmissionFigures } from '../../../api/admissionFigures';
import { overTheWorldLine } from './ruleTestWords';

export function worldOutcome(figures: AdmissionFigures): string {
  const { decision, nearby } = figures;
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
