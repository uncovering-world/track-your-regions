import { describe, expect, it } from 'vitest';
import { why } from '@tyr/shared/admission';
import { withStandingRefusals } from './itemOutcome.js';
import type { FilteredEntity } from './syncContract.js';

/**
 * A rule's refusal that stood is no change (#2688): the refusals whose rows
 * `markRefused` found refused for the same reason are marked standing, and
 * nothing else is touched. The ids are the spec's own.
 */
describe('a rule refusal that stood', () => {
  const dome: FilteredEntity = { externalId: 'Q9871001', name: 'A shrine still in use', why: why('in-use-today') };
  const bridge: FilteredEntity = { externalId: 'Q9871002', name: 'A bridge no guide names', why: why('needs-a-guide') };
  const shrine: FilteredEntity = { externalId: 'Q9871003', name: 'A wayside shrine', why: why('below-world-bars'), standing: true };
  const row = (externalId: string, stood: boolean) => ({ id: 1, externalId, name: '', stood });

  it('is marked standing when its row stood, and only then', () => {
    const out = withStandingRefusals([dome, bridge], [row(dome.externalId, true), row(bridge.externalId, false)]);
    expect(out).toEqual([{ ...dome, standing: true }, bridge]);
  });

  it('leaves a refusal with no row of its own as it is, so a first refusal is still written', () => {
    expect(withStandingRefusals([bridge], [])).toEqual([bridge]);
  });

  it('keeps a tier\'s standing refusal standing, whatever its row says', () => {
    expect(withStandingRefusals([shrine], [row(shrine.externalId, false)])).toEqual([shrine]);
  });
});
