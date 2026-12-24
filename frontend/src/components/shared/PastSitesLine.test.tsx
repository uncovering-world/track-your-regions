/**
 * The line a moved place's card says where it stood before with (#3044): the
 * Arch of Neutrality, in central Ashgabat until 2010 and 7 km south since.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PastSitesLine, seenInYear } from './PastSitesLine';
import { forgetPastYear, showYear } from './pastYear';

const auth = vi.hoisted(() => ({ isAuthenticated: true }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

const TODAY: [number, number] = [58.38, 37.8739];
const day = (year: number, month: number | null = null, d: number | null = null) => ({ year, month, day: d, span: null as 'decade' | null, circa: false, opening: false });
const site = (from: number | null, until: number | null, at = { longitude: 58.38, latitude: 37.9369 }) => ({
  period: { from: from === null ? null : day(from), ended: true, until: until === null ? null : day(until), ending: null },
  at,
});
const arch = (sited = [site(1998, 2010)]) => ({ pin: TODAY, time: { stood: [], sited, used: [], founded: null, ruined: [], secular: [], kinds: [] } });

afterEach(() => {
  act(() => forgetPastYear());
  auth.isAuthenticated = true;
});

describe('PastSitesLine', () => {
  it('says where the Arch stood and until when, and shows it in the year before the move', () => {
    const onSeeIn = vi.fn();
    render(<PastSitesLine details={arch()} onSeeIn={onSeeIn} canSeeIn={() => true} />);

    expect(screen.getByText(/Stood 7 km north of here until 2010\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'See it in 2009' }));
    expect(onSeeIn).toHaveBeenCalledWith(2009);
  });

  it('says it moved, with the way back to today, while the lists show a year it stood at its old site', () => {
    const onSeeIn = vi.fn();
    act(() => showYear(2005));
    render(<PastSitesLine details={arch()} onSeeIn={onSeeIn} canSeeIn={() => true} />);

    expect(screen.getByText(/Moved 7 km south in 2010\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'See it today' }));
    expect(onSeeIn).toHaveBeenCalledWith(null);
  });

  it("offers no way back to today where today's list would not hold the place", () => {
    act(() => showYear(2005));
    render(<PastSitesLine details={arch()} onSeeIn={vi.fn()} canSeeIn={seen => seen !== null} />);
    expect(screen.getByText('Moved 7 km south in 2010.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says where it stood as of a year after the move, as today', () => {
    act(() => showYear(2015));
    render(<PastSitesLine details={arch()} onSeeIn={vi.fn()} canSeeIn={() => false} />);
    expect(screen.getByText(/Stood 7 km north of here until 2010\./)).toBeInTheDocument();
  });

  it('gives a visitor who is not signed in the fact without the link', () => {
    auth.isAuthenticated = false;
    render(<PastSitesLine details={arch()} onSeeIn={vi.fn()} canSeeIn={() => false} />);
    expect(screen.getByText('Stood 7 km north of here until 2010.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lists two sites latest first, and as of a year at the first says it moved to the second', () => {
    render(<PastSitesLine details={arch([
      site(null, 1961, { longitude: 58.38, latitude: 37.9189 }),
      site(1961, 1989, { longitude: 58.4027, latitude: 37.8739 }),
    ])} onSeeIn={vi.fn()} canSeeIn={() => true} />);
    expect(screen.getAllByText(/^Stood/).map(line => line.textContent)).toEqual([
      'Stood 2 km east of here until 1989. See it in 1988',
      'Stood 5 km north of here until 1961. See it in 1960',
    ]);
  });

  it("says it moved to the next site it stood at, not to today's", () => {
    act(() => showYear(1950));
    render(<PastSitesLine details={arch([
      site(null, 1961, { longitude: 58.38, latitude: 37.9189 }),
      site(1961, 1989, { longitude: 58.4527, latitude: 37.9189 }),
    ])} onSeeIn={vi.fn()} canSeeIn={() => false} />);
    // Today's site is 5 km south of the first; the second, which it moved to in 1961, is 6 km east.
    expect(screen.getByText(/^Moved 6 km east in 1961\./)).toBeInTheDocument();
  });

  it('names an end stated as a decade as the decade, and shows the site in a year before it', () => {
    const decade = { ...site(1900, 1960), period: { ...site(1900, 1960).period, until: { ...day(1960), span: 'decade' as const } } };
    render(<PastSitesLine details={arch([decade])} onSeeIn={vi.fn()} canSeeIn={() => false} />);
    expect(screen.getByText(/Stood 7 km north of here until the 1960s\./)).toBeInTheDocument();
    expect(seenInYear(decade)).not.toBeNull();
    expect(seenInYear(decade)!).toBeLessThan(1960);
  });

  it('draws nothing for a place that never moved', () => {
    const { container } = render(<PastSitesLine details={arch([])} onSeeIn={vi.fn()} canSeeIn={() => false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('offers no year whose list would not draw the place at its old site, and says the fact', () => {
    render(<PastSitesLine details={arch()} onSeeIn={vi.fn()} canSeeIn={() => false} />);
    expect(screen.getByText('Stood 7 km north of here until 2010.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers no year before 1900, which no list is read as of, and still says where it stood', () => {
    // London's first Waterloo Bridge site, as a place that left it in 1900 would read.
    expect(seenInYear(site(1850, 1900))).toBeNull();
    expect(seenInYear(site(1850, 1902))).toBe(1901);
    render(<PastSitesLine details={arch([site(1850, 1900)])} onSeeIn={vi.fn()} canSeeIn={() => true} />);
    expect(screen.getByText('Stood 7 km north of here until 1900.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows a site in no year it did not stand there whole', () => {
    expect(seenInYear(site(2009, 2010))).toBeNull();
    expect(seenInYear(site(2008, 2010))).toBe(2009);
  });
});
