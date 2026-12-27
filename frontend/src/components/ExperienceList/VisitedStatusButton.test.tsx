import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { VisitedStatusButton } from './VisitedStatusButton';
import { visitedLabel, wholeCountLabel } from '../shared/visitWords';

const MAMAN = { name: 'Maman', cast_group: true };

describe('the visit badge of a work cast more than once (ADR-0232 decision 4)', () => {
  it('says the work was seen without claiming every cast was', () => {
    render(<VisitedStatusButton visitedStatus="visited" count={null} label={visitedLabel(MAMAN, true)} />);
    expect(screen.getByText('You have seen Maman')).toBeInTheDocument();
    expect(screen.queryByText(/of 4/)).toBeNull();
  });

  it('says not visited without a completion denominator', () => {
    render(<VisitedStatusButton visitedStatus="not_visited" count={null} label={visitedLabel(MAMAN, false)} />);
    expect(screen.getByText('Not visited')).toBeInTheDocument();
  });
});

describe('the visit badge of a whole', () => {
  it("reads the count its row shows: the Struve Arc's 1 of 34, visited", () => {
    render(<VisitedStatusButton visitedStatus="visited" count={wholeCountLabel(34, { visited: 1, total: 34 }, true)} label="Visited" />);
    expect(screen.getByText('1 of 34 visited')).toBeInTheDocument();
    expect(screen.getByLabelText('1 of 34 places visited')).toBeInTheDocument();
  });

  it('says some of its places for a whole ticked without naming a place', () => {
    render(<VisitedStatusButton visitedStatus="visited" count={wholeCountLabel(34, { visited: null, total: 34 }, true)} label="Visited" />);
    expect(screen.getByText('Some of 34 places visited')).toBeInTheDocument();
  });
});
