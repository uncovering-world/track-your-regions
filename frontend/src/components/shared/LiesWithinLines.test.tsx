/**
 * What lies within what, on a place's card (#2125): the Alexander Column
 * stands on Palace Square, the square lists the column, Museum Island lists
 * what stands within it, and a place in nothing says nothing. A curator's no
 * to the line shows only where the read says the caller may give it (#2842).
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('./NotWithinButton', () => ({
  default: ({ outer }: { outer: { name: string } }) => <button type="button">Not within {outer.name}</button>,
}));
vi.mock('./PlaceLink', () => ({ PlaceLink: ({ place }: { place: { name: string } }) => <a href="#place">{place.name}</a> }));

import { CountedFromCaption, LiesWithinLines } from './LiesWithinLines';

const SQUARE = { id: 41138, name: 'Palace Square', square: true, basis: 'point' as const, kind_id: 9, regions: [], may_refuse: false };
const CENTRE = {
  id: 40241, name: 'Historic Centre of Saint Petersburg', square: false, basis: 'point' as const, kind_id: 1, regions: [], may_refuse: false,
};

describe('the lines about what lies within what', () => {
  it('says the column stands on the square, naming the smallest place it is in', () => {
    const { container } = render(<LiesWithinLines details={{ id: 1, lies_within: [SQUARE, CENTRE], holds_within: [], square: false }} />);
    expect(container).toHaveTextContent(/^Stands on Palace Square$/);
  });

  it('says a museum is within the island, which is no square', () => {
    const island = { ...CENTRE, id: 37, name: 'Museumsinsel (Museum Island), Berlin' };
    const { container } = render(<LiesWithinLines details={{ id: 1, lies_within: [island], holds_within: [], square: false }} />);
    expect(container).toHaveTextContent(/^Within Museumsinsel \(Museum Island\), Berlin$/);
  });

  it('lists what stands on a square, and what lies within anything else', () => {
    const column = { id: 11642, name: 'Alexander Column', kind_id: 6, regions: [] };
    const gallery = { id: 5001, name: 'James-Simon-Galerie', kind_id: 2, regions: [] };
    const { container, rerender } = render(<LiesWithinLines details={{ id: 1, lies_within: [], holds_within: [column], square: true }} />);
    expect(container).toHaveTextContent(/^On the square: Alexander Column$/);
    rerender(<LiesWithinLines details={{ id: 1, lies_within: [], holds_within: [gallery, column], square: false }} />);
    expect(container).toHaveTextContent(/^Within it: James-Simon-Galerie, Alexander Column$/);
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('offers the no only where the caller may give it: a curator outside one of the two places sees none', async () => {
    const { rerender } = render(<LiesWithinLines details={{ id: 1, lies_within: [SQUARE], holds_within: [], square: false }} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<LiesWithinLines details={{ id: 1, lies_within: [{ ...SQUARE, may_refuse: true }], holds_within: [], square: false }} />);
    expect(await screen.findByRole('button', { name: 'Not within Palace Square' })).toBeInTheDocument();
  });

  it("draws nothing for a place in nothing, as the Children's Peace Monument", () => {
    const { container } = render(<LiesWithinLines details={{ id: 1, lies_within: [], holds_within: [], square: false }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says which visit a place was counted from', () => {
    const { container } = render(<CountedFromCaption name="Alexander Column" />);
    expect(container).toHaveTextContent('Counted from your visit to Alexander Column');
  });
});
