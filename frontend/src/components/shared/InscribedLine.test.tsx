/**
 * When a place joined the World Heritage List, on its card (#3560): Moravian
 * Church Settlements inscribed in 2015 with Christiansfeld, and extended by
 * Gracehill in 2024.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { InscribedLine } from './InscribedLine';

describe('the line about the World Heritage List', () => {
  it.each([
    ['a site', 'Inscribed: 2015', { date_inscribed: '2015', joined_list: null }],
    ['a part an extension brought', 'Joined the World Heritage List in 2024, after the site', { date_inscribed: null, joined_list: { year: 2024, with_site: false } }],
    ['a part listed with its site', 'Joined the World Heritage List in 2015, with the site', { date_inscribed: null, joined_list: { year: 2015, with_site: true } }],
    ['a part that is a site of its own', 'Inscribed: 1992', { date_inscribed: '1992', joined_list: { year: 1998, with_site: true } }],
  ])('says of %s: %s', (_what, words, details) => {
    render(<InscribedLine details={details} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it('is not drawn where the year is not known, nor before the place is read', () => {
    const { container, rerender } = render(<InscribedLine details={{ date_inscribed: null, joined_list: null }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<InscribedLine details={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
