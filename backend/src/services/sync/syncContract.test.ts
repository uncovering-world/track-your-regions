/**
 * Naming a refusal once across a run's doors and tiers (#2650): a refusal
 * named again only for its code (`FilteredEntity.standing`) gives way to one
 * that is news, which the changeset keeps, and a run's line counts it apart.
 */

import { describe, it, expect } from 'vitest';
import { why } from '@tyr/shared/admission';
import { nameOnce, refusedWords, type FilteredEntity } from './syncContract.js';

const refusal = (externalId: string, code: 'below-world-bars' | 'inside-a-venue', standing = false): FilteredEntity => ({
  externalId, name: externalId, why: why(code), ...(standing ? { standing: true as const } : {}),
});

describe('nameOnce', () => {
  it('keeps the first refusal of an id, unless it stands and a later one is news', () => {
    const named = new Map<string, FilteredEntity>();
    // The fame door names a chapel again under the bars; the works door refuses it as held at a basilica.
    nameOnce(named, refusal('Q9870119', 'below-world-bars', true));
    nameOnce(named, refusal('Q9870119', 'inside-a-venue'));
    // A refusal that is news is not replaced by a later one, standing or not.
    nameOnce(named, refusal('Q9870120', 'inside-a-venue'));
    nameOnce(named, refusal('Q9870120', 'below-world-bars'));
    nameOnce(named, refusal('Q9870120', 'below-world-bars', true));
    expect([...named.values()]).toEqual([refusal('Q9870119', 'inside-a-venue'), refusal('Q9870120', 'inside-a-venue')]);
  });
});

describe('refusedWords', () => {
  it('counts the news, with the refusals named again apart', () => {
    expect(refusedWords([refusal('Q1', 'inside-a-venue')])).toBe('1 refused');
    expect(refusedWords([refusal('Q1', 'inside-a-venue'), refusal('Q2', 'below-world-bars', true)]))
      .toBe('1 refused, 1 still refused from before');
  });
});
