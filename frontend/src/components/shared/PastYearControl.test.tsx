/**
 * "Places as of" (#2653, mock V4), on a traveller filling in a trip to Peru in
 * 1980 from the sofa: the menu holds Today, the years given in this tab with
 * the place each was given for, and "Another year…"; a year set tints the
 * strip, says what the lists now show and offers "Back to today". The year
 * lives in the tab's memory only, and a change of who is signed in forgets it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PastYearControl, pastYearInfo } from './PastYearControl';
import { thisListYear } from '@tyr/shared/visits';
import { answerYearOffer, forgetPastYear, isPastYear, noteGivenYear, showYear, usePastYear, useYearOffered } from './pastYear';
import { forgetTraveller } from './visitRemovals';

afterEach(() => act(() => forgetPastYear()));

function YearOf({ year = null }: { year?: number | null }) {
  const shown = usePastYear();
  const offered = useYearOffered(year);
  return <span data-testid="state">{`${shown ?? 'today'} ${offered ? 'offered' : 'quiet'}`}</span>;
}

describe('the year the lists are read as of', () => {
  it('offers only the years before this one', () => {
    const now = Date.UTC(2026, 11, 8);
    expect([1899, 1900, 2025, 2026].map(year => isPastYear(year, now))).toEqual([false, true, true, false]);
  });

  it('asks about a year once: neither after it was shown nor after "Not now"', () => {
    render(<><YearOf year={1980} /><YearOf year={1975} /></>);
    const [peru, mexico] = screen.getAllByTestId('state');
    expect(peru.textContent).toBe('today offered');
    act(() => showYear(1980));
    act(() => showYear(null));
    expect(peru.textContent).toBe('today quiet');
    act(() => answerYearOffer(1975));
    expect(mexico.textContent).toBe('today quiet');
  });

  it('asks nothing for a trip with no year', () => {
    render(<YearOf year={null} />);
    expect(screen.getByTestId('state').textContent).toBe('today quiet');
  });

  it('forgets the year, the years given and the answers when the traveller changes', () => {
    act(() => { noteGivenYear(1980, 'Chavín'); showYear(1980); });
    act(() => forgetTraveller());
    render(<><YearOf year={1980} /><PastYearControl /></>);
    expect(screen.getByTestId('state').textContent).toBe('today offered');
    fireEvent.click(screen.getByRole('button', { name: /Places as of/ }));
    expect(screen.queryByText('The year you gave for Chavín')).toBeNull();
  });
});

describe('Places as of', () => {
  it('reads today, and lists the years given in this tab with the place each was given for', () => {
    act(() => { noteGivenYear(1980, 'Chavín'); noteGivenYear(1975, 'Teotihuacan'); });
    render(<PastYearControl />);
    expect(screen.getByRole('button', { name: /Places as of/ }).textContent).toBe('Places as of: Today');
    expect(screen.queryByRole('button', { name: 'Back to today' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Places as of/ }));
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      'Today', '1975The year you gave for Teotihuacan', '1980The year you gave for Chavín', 'Another year…',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: /1980/ }));
    expect(screen.getByRole('button', { name: /Places as of/ }).textContent).toBe('Places as of: 1980');
    expect(screen.getByLabelText(pastYearInfo(1980))).toBeTruthy();
    expect(pastYearInfo(1980)).toBe('Lists show what stood and was listed in 1980. Your visits do not change.');
  });

  it('takes another year from the field, refusing one outside 1900 to this year, and goes back to today', () => {
    render(<PastYearControl />);
    fireEvent.click(screen.getByRole('button', { name: /Places as of/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Another year…' }));
    const field = screen.getByLabelText('Year');
    expect(screen.getByText(`From 1900 to ${thisListYear()}`)).toBeTruthy();
    fireEvent.change(field, { target: { value: '1899' } });
    expect((screen.getByRole('button', { name: 'Show' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: '1960' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.queryByLabelText('Year')).toBeNull();
    expect(screen.getByRole('button', { name: /Places as of/ }).textContent).toBe('Places as of: 1960');
    fireEvent.click(screen.getByRole('button', { name: 'Back to today' }));
    expect(screen.getByRole('button', { name: /Places as of/ }).textContent).toBe('Places as of: Today');
  });

  it('closes the field on Cancel and keeps the lists as they were', () => {
    render(<PastYearControl />);
    fireEvent.click(screen.getByRole('button', { name: /Places as of/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Another year…' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1960' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: /Places as of/ }).textContent).toBe('Places as of: Today');
  });
});
