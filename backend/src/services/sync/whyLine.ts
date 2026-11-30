import type { AdmissionWhy } from '@tyr/shared/admission';

/**
 * Why, in one line for the run's changeset and log: the code, then the figures
 * it read (`below-world-bars: editions 17, readers 4210, guide false`). The
 * curator's card words the two; this line is for the person reading a run.
 */
export function whyLine({ code, evidence }: AdmissionWhy): string {
  const figures = Object.entries(evidence)
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key} ${Array.isArray(value) ? value.join('; ') : String(value)}`);
  return figures.length ? `${code}: ${figures.join(', ')}` : code;
}
