/**
 * The two doors of Archaeology as one proposal (#2650): a site both tiers
 * refuse is named once, with the refusal that is news over one that only
 * stands, in the run's refusals and in the report's grouped list alike.
 */

import { describe, it, expect } from 'vitest';
import { why } from '@tyr/shared/admission';
import { uniteDoors } from './proposal.js';
import type { SiteRefusal } from './sites.js';

describe('uniteDoors', () => {
  it('names a site the world bars only name again by the surroundings cut\'s refusal, which is news', () => {
    // A ruin the source refused before: the bars name it again, the cut refuses it now.
    const standing: SiteRefusal = { externalId: 'Q9870121', name: 'A ruin', why: why('below-world-bars'), standing: true, group: 'class-or-name' };
    const news: SiteRefusal = { externalId: 'Q9870121', name: 'A ruin', why: why('below-surroundings-cut'), group: 'class-or-name' };
    const united = uniteDoors({ museums: [], sites: new Map(), museumRefusals: [], siteRefusals: [standing, news] });
    expect(united.filtered).toEqual([news]);
    expect(united.siteRefusals).toEqual([news]);
  });
});
