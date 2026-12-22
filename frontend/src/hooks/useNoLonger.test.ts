import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Experience, NoLongerExperience, NotYetExperience } from '../api/experiences';
import { sectionRows, type SectionExperience } from '../components/shared/sectionMarks';
import { useNoLonger } from './useNoLonger';

/**
 * A card the list lacks opens its section once (#2653): Liverpool – Maritime
 * Mercantile City in the United Kingdom, under World Heritage Sites' No longer
 * listed as of 2023, struck off in 2021, and under Not yet listed as of 1980,
 * inscribed in 2004.
 */

const UK = 7385;
const LIVERPOOL = { id: 3, name: 'Liverpool – Maritime Mercantile City', kind_id: 1, kind_name: 'World Heritage Sites' } as Experience;
const DELISTED = sectionRows({ noLonger: [{
  ...LIVERPOOL, no_longer: { cause: 'delisted', ending: null, until: null, tickable: true, kept_outside: true },
} as NoLongerExperience] });
const NOT_YET = sectionRows({ noLonger: [], notYet: [{
  ...LIVERPOOL, not_yet: { extension: false, from: { year: 2004, month: null, day: null, span: null, circa: false } },
} as NotYetExperience] });

function open(rows: readonly SectionExperience[]) {
  return renderHook(({ sections }) => useNoLonger({
    regionId: UK, rows: sections, selectedExperienceId: LIVERPOOL.id, listHoldsSelected: false,
  }), { initialProps: { sections: rows } });
}

describe("a card's section", () => {
  it('opens once for the card, so folding it stands', () => {
    const view = open(DELISTED);
    expect([...view.result.current.open]).toEqual(['1:no-longer']);
    act(() => view.result.current.toggle('1:no-longer'));
    view.rerender({ sections: [...DELISTED] });
    expect([...view.result.current.open]).toEqual([]);
  });

  it('opens the section a new year moves the card to', () => {
    const view = open(DELISTED);
    view.rerender({ sections: NOT_YET });
    expect([...view.result.current.open].sort()).toEqual(['1:no-longer', '1:not-yet']);
  });
});
