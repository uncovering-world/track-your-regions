import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RegionCreditLine, ViewCreditLine, articleTitleOf } from './ViewCreditLine';

/** The credit the Wikivoyage import writes on the view it makes (#2086). */
const WIKIVOYAGE = { credit: 'Wikivoyage contributors', licence: 'CC BY-SA 4.0', adapted: true };

const hrefOf = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

describe("a world view's credit (#2086)", () => {
  it("says the view adapts Wikivoyage's contributors' work, both parts linked", () => {
    render(<ViewCreditLine credit={WIKIVOYAGE} />);
    expect(screen.getByText(/Adapted from/)).toHaveTextContent('Adapted from Wikivoyage contributors · CC BY-SA 4.0');
    expect(hrefOf('Wikivoyage contributors')).toBe('https://en.wikivoyage.org/');
    expect(hrefOf('CC BY-SA 4.0')).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
  });

  it('draws nothing for a view of our own', () => {
    const { container } = render(<ViewCreditLine credit={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names a region by its own article where the import took it from one', () => {
    render(<RegionCreditLine credit={WIKIVOYAGE} sourceUrl="https://en.wikivoyage.org/wiki/Saxon_Switzerland" />);
    expect(screen.getByText(/Wikivoyage:/)).toHaveTextContent('Wikivoyage: Saxon Switzerland · CC BY-SA 4.0');
    expect(hrefOf('Saxon Switzerland')).toBe('https://en.wikivoyage.org/wiki/Saxon_Switzerland');
  });

  it("gives a region a curator added by hand the view's line", () => {
    render(<RegionCreditLine credit={WIKIVOYAGE} sourceUrl={null} />);
    expect(screen.getByText(/Adapted from/)).toBeInTheDocument();
    expect(screen.queryByText(/Wikivoyage:/)).toBeNull();
  });

  it('draws nothing for a region of a view of our own, whatever page it names', () => {
    const { container } = render(<RegionCreditLine credit={null} sourceUrl="https://en.wikivoyage.org/wiki/Hunter" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("prints a credit it does not know as the view holds it, unlinked", () => {
    render(<ViewCreditLine credit={{ credit: 'Some atlas', licence: 'ODbL 1.0', adapted: false }} />);
    expect(screen.getByText(/From/)).toHaveTextContent('From Some atlas · ODbL 1.0');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it("reads an article's title off its address, decoded", () => {
    expect(articleTitleOf('https://en.wikivoyage.org/wiki/Abitibi-T%C3%A9miscamingue')).toBe('Abitibi-Témiscamingue');
    expect(articleTitleOf('not a url')).toBeNull();
  });
});
