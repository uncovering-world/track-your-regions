/** The code of a place's parts is asked for beside the page's own, not after it (#3718). */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { PlaceView } from './PlaceView';
import { partsCode } from './partsCode';

const open = vi.hoisted(() => ({ hasParts: false, part: null as number | null }));
vi.mock('../../hooks/useExperienceContext', () => ({
  useExperienceContext: () => ({
    regionId: 1, selectedExperienceId: 7, selectedPointId: open.part, setSelectedExperienceId: () => {},
    getExperienceById: () => ({ id: 7, has_parts: open.hasParts }),
  }),
}));
vi.mock('../../hooks/useNavigation', () => ({ useNavigation: () => ({ selectedRegion: { name: 'Italy' } }) }));
vi.mock('../shared/lazyVisitTrips', () => ({ LazyVisitRemovedLine: () => null }));
vi.mock('./placePageAhead', () => ({ openPlaceHere: () => () => null, fetchOpenPlace: () => Promise.reject(new Error('not asked')) }));

describe('the code of a place\'s parts', () => {
  const ask = vi.spyOn(partsCode, 'ask').mockResolvedValue(undefined);
  beforeEach(() => { ask.mockClear(); open.hasParts = false; open.part = null; });

  it('is asked for as a place that has parts opens', () => {
    open.hasParts = true;
    render(<PlaceView />);
    expect(ask).toHaveBeenCalled();
  });

  it('is asked for by the address of one part', () => {
    open.part = 3;
    render(<PlaceView />);
    expect(ask).toHaveBeenCalled();
  });

  it('is not asked for by a place of no parts', () => {
    render(<PlaceView />);
    expect(ask).not.toHaveBeenCalled();
  });
});
