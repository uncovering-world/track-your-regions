/** The mandatory checks implied by the saved step of the surroundings rule, never rerun against today's register. */
import type { AdmissionCode, AdmissionEvidence } from '@tyr/shared/admission';
import type { AdmissionFigures } from '../../api/responses/admissionFigures.js';

type Minimum = NonNullable<AdmissionFigures['nearby']>['minimums'][number];
const figure = (value: unknown): number | null => typeof value === 'number' ? value : null;

export function admissionMinimums(code: AdmissionCode, evidence: AdmissionEvidence): Minimum[] {
  const editionsFailed = code === 'under-surroundings-editions';
  const readersFailed = code === 'under-surroundings-readers';
  let readersResult: Minimum['result'] = 'passed';
  if (editionsFailed) readersResult = 'notRead';
  else if (readersFailed) readersResult = 'failed';
  return [
    {
      signal: 'editions', value: figure(evidence.editions),
      line: editionsFailed ? figure(evidence.floor) : null,
      result: editionsFailed ? 'failed' : 'passed',
    },
    {
      signal: 'readers', value: editionsFailed ? null : figure(evidence.readers),
      line: readersFailed ? figure(evidence.floor) : null,
      result: readersResult,
    },
  ];
}
