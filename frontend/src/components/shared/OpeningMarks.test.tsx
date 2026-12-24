/**
 * The marks on a row and a card (#2649, mock V3): a closure in the warning
 * colour with its reason on hover, a season beside it, and nothing where the
 * place holds neither, as most places do.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HoverMarks, OpeningMarks, OpeningMarksLine } from './OpeningMarks';
import { showYear } from './pastYear';

afterEach(() => act(() => showYear(null)));

describe('OpeningMarks', () => {
  it("draws the Pergamon Museum's closure and a season beside it", () => {
    render(<OpeningMarks closure={{ until: { year: 2027, month: null, day: null }, why: 'renovation' }} season={{ from_month: 5, until_month: 9, shifts: false }} />);
    expect(screen.getByText('Closed until 2027')).toBeTruthy();
    expect(screen.getByText(/^Open from /)).toBeTruthy();
  });

  it('lets a keyboard reach the reason, and keeps the label the chip\'s name', async () => {
    render(<OpeningMarks closure={{ until: { year: 2027, month: null, day: null }, why: 'renovation' }} />);
    const chip = screen.getByText('Closed until 2027').closest('.MuiChip-root') as HTMLElement;
    expect(chip.getAttribute('tabindex')).toBe('0');
    // A tooltip opens on a keyboard's focus, not a pointer's.
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => chip.focus());
    expect(await screen.findByRole('tooltip')).toBeTruthy();
    expect(chip.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('takes no focus where the closure gives no reason', () => {
    render(<OpeningMarks closure={{ until: null, why: null }} />);
    const chip = screen.getByText('Closed for now').closest('.MuiChip-root') as HTMLElement;
    expect(chip.getAttribute('tabindex')).toBeNull();
  });

  it('draws a ruin by its year, plain and beside a closure, and "In ruins" where its start is not known (#3135)', () => {
    const day = { month: 11, day: 22, span: null, circa: false };
    const { rerender } = render(<OpeningMarks ruin={{ since: { year: 1943, ...day } }} />);
    // St. Nicholas in Hamburg: a ruin is open to visit, so it takes no warning colour.
    const chip = screen.getByText('In ruins since 1943').closest('.MuiChip-root') as HTMLElement;
    expect(chip.className).not.toMatch(/colorWarning/);
    rerender(<OpeningMarks ruin={{ since: null }} closure={{ until: null, why: null }} />);
    expect(screen.getByText('In ruins')).toBeTruthy();
    expect(screen.getByText('Closed for now')).toBeTruthy();
  });

  it('draws a span not in worship after the ruin, plain like it (#3254)', () => {
    const since = (year: number) => ({ since: { year, month: null, day: null, span: null, circa: false } });
    // The Aegidienkirche in Hanover, a ruin since 1943 and a memorial since 1952: two facts, each its own chip.
    const { container, rerender } = render(<OpeningMarks ruin={since(1943)} secular={since(1952)} />);
    const chips = [...container.querySelectorAll('.MuiChip-root')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['In ruins since 1943', 'Not in worship since 1952']);
    // Open to visit, as a museum or a ruin is: neither the warning colour nor greyed out.
    expect(chips[1].className).not.toMatch(/colorWarning|disabled/i);
    // Sainte-Chapelle, with no ruin and no known start, holds the one chip.
    rerender(<OpeningMarks secular={{ since: null }} />);
    expect(screen.getByText('Not in worship')).toBeTruthy();
  });

  it('draws nothing where the place holds neither', () => {
    const { container } = render(<OpeningMarksLine row={{}} details={{ closure: null, season: null }} />);
    expect(container.innerHTML).toBe('');
  });

  it("says the place's closure today, and as of a past year the one its row holds for that year (#3310)", () => {
    const renovation = { until: { year: 2027, month: null, day: null }, why: 'renovation' as const };
    const repair = { until: { year: 1998, month: null, day: null }, why: 'repair' as const };
    const details = { closure: renovation, season: null };
    const { rerender } = render(<OpeningMarksLine row={{ closure: renovation }} details={details} />);
    expect(screen.getByText('Closed until 2027')).toBeTruthy();
    act(() => showYear(1995));
    rerender(<OpeningMarksLine row={{}} details={details} />);
    expect(screen.queryByText(/^Closed/)).toBeNull();
    rerender(<OpeningMarksLine row={{ closure: repair }} details={details} />);
    expect(screen.getByText('Closed until 1998')).toBeTruthy();
  });

  it('says a closed part of an open place in a plain line, never as a mark (#3378)', () => {
    const inside = { part: 'the inside of the pyramid', until: null, why: 'renovation' as const };
    const wing = { part: 'the south wing', until: { year: 2027, month: null, day: null }, why: null };
    const palace = { part: 'the palace', from_month: 4, until_month: 10, shifts: false };
    const { container } = render(
      <OpeningMarksLine row={{}} details={{ closure: null, season: null, part_closures: [inside, wing], part_seasons: [palace] }} />,
    );
    expect([...container.querySelectorAll('p')].map((line) => line.textContent)).toEqual([
      'Closed: the inside of the pyramid', 'Closed until 2027: the south wing', expect.stringMatching(/^Open from .+ to .+: the palace$/),
    ]);
    expect(container.querySelector('.MuiChip-root')).toBeNull();
    // Its reason is a tooltip's, which a keyboard reaches; a line with none takes no focus.
    expect([...container.querySelectorAll('p')].map((line) => line.getAttribute('tabindex'))).toEqual(['0', null, null]);
  });

  it("says no part's closure on a card read as of a past year, since it was read on today (#3378)", () => {
    const details = {
      closure: null, season: null, part_closures: [{ part: 'the inside of the pyramid', until: null, why: null }],
      part_seasons: [{ part: 'the palace', from_month: 4, until_month: 10, shifts: false }],
    };
    act(() => showYear(1995));
    render(<OpeningMarksLine row={{}} details={details} />);
    expect(screen.queryByText(/^Closed/)).toBeNull();
    expect(screen.getByText(/: the palace$/)).toBeTruthy();
  });
});

describe('HoverMarks, the marks of a row on a hover card (#3309)', () => {
  it('draws the closure in the words of the row, with no focus: no pointer reaches a hover card', () => {
    render(<HoverMarks marks={{ closure: { until: { year: 2027, month: null, day: null }, why: 'renovation' } }} />);
    const chip = screen.getByText('Closed until 2027').closest('.MuiChip-root') as HTMLElement;
    expect(chip.getAttribute('tabindex')).toBeNull();
  });

  it('draws nothing, no empty line, for a row with no marks and for a pin that carries none', () => {
    const { container, rerender } = render(<HoverMarks marks={{}} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<HoverMarks marks={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
