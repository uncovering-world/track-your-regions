/**
 * Jev's reading as every review card draws it (#2188): the level from the margin Jev returns,
 * the figure behind the words for an admin only, the disagreement with the card's own evidence,
 * and the ⓘ that introduces Jev by the first reading on the page. On readings seen on 2026-10-31:
 * Kalkalpen – Urlach's candidate at 0.82, Guonei City's name at 0.08, Prašuma Janj's item at 0.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const auth = vi.hoisted(() => ({ isAdmin: false }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

import {
  JEV_DISAGREES, JEV_FACTS_DO_NOT_DECIDE, JEV_INTRO, JEV_LEVELS, JevIntroProvider, JevReading, levelWords, placeReadingWords, readingLevel,
} from './JevReading';

beforeEach(() => { auth.isAdmin = false; });

describe("a reading's level", () => {
  it.each([
    [0, 'unknown'],
    [0.08, 'unknown'],
    [0.1999, 'unknown'],
    [0.2, 'leaning'],
    [0.38, 'leaning'],
    [0.4999, 'leaning'],
    [0.5, 'sure'],
    [0.82, 'sure'],
    [1, 'sure'],
  ] as const)('reads %s as %s', (confidence, level) => {
    expect(readingLevel(confidence)).toBe(level);
  });

  it('starts the levels at one shared pair of bars', () => {
    expect(JEV_LEVELS).toEqual({ sure: 0.5, leaning: 0.2 });
  });

  it("says each level in words, the sure one in the line's own words where it has them", () => {
    expect(placeReadingWords({ judgement: 'same', confidence: 0.82 })).toBe('Jev is sure: the same place');
    expect(placeReadingWords({ judgement: 'other', confidence: 0.5 })).toBe('Jev is sure: another place');
    expect(placeReadingWords({ judgement: 'same', confidence: 0.38 })).toBe('Jev leans to the same place');
    expect(placeReadingWords({ judgement: 'other', confidence: 0.2 })).toBe('Jev leans to another place');
    expect(placeReadingWords({ judgement: 'same', confidence: 0.08 })).toBe('Jev does not know');
    expect(placeReadingWords({ judgement: 'part_of', confidence: 0.6 })).toBe('Jev is sure: a part inside the component');
    expect(placeReadingWords({ judgement: 'contains', confidence: 0.3 })).toBe('Jev leans to a wider place that holds the component');
    expect(placeReadingWords({ judgement: 'unsure', confidence: 0.9 })).toBe(JEV_FACTS_DO_NOT_DECIDE);
    expect(levelWords(0.93, 'a part of a larger place', 'Jev reads it as a part of a larger place'))
      .toBe('Jev reads it as a part of a larger place');
  });
});

describe('the figure behind the words', () => {
  it('shows a curator the words and no figure, even on hover', () => {
    render(<JevReading confidence={0.82} words="Jev is sure: the same place" />);

    const words = screen.getByText('Jev is sure: the same place');
    fireEvent.mouseOver(words);
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows an admin the figure only behind the words', async () => {
    auth.isAdmin = true;
    render(<JevReading confidence={0.82} words="Jev is sure: the same place" />);

    const words = screen.getByText('Jev is sure: the same place');
    expect(words).toHaveTextContent(/^Jev is sure: the same place$/);
    fireEvent.mouseOver(words);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Confidence 82 %');
  });
});

describe("a reading against the card's evidence", () => {
  it('says Jev disagrees in place of the suggestion', () => {
    render(<JevReading confidence={0.93} words="Jev is sure: another place" disagrees />);

    expect(screen.getByText(JEV_DISAGREES)).toBeInTheDocument();
    expect(screen.getByText("Jev disagrees with the card's evidence")).toBeInTheDocument();
    expect(screen.queryByText('Jev is sure: another place')).toBeNull();
  });

  it('tells an admin what Jev said and how sure, behind the disagreement', async () => {
    auth.isAdmin = true;
    render(<JevReading confidence={0.93} words="Jev is sure: another place" disagrees />);

    fireEvent.mouseOver(screen.getByText(JEV_DISAGREES));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Jev is sure: another place · confidence 93 %');
  });
});

describe('the ⓘ that introduces Jev', () => {
  const intro = () => screen.queryAllByRole('button', { name: 'What Jev is' });

  it('stands by the first reading on the page only', async () => {
    render(
      <JevIntroProvider>
        <p data-testid="first"><JevReading confidence={0.82} words="Jev is sure: the same place" /></p>
        <p data-testid="second"><JevReading confidence={0.38} words="Jev leans to another place" /></p>
      </JevIntroProvider>,
    );

    expect(intro()).toHaveLength(1);
    expect(within(screen.getByTestId('first')).getByRole('button', { name: 'What Jev is' })).toBeInTheDocument();
    fireEvent.mouseOver(intro()[0]);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(JEV_INTRO);
    expect(JEV_INTRO).toBe("A model that reads this card's evidence and suggests an answer. It does not decide.");
  });

  it('moves to a reading that arrives above the one that had it', () => {
    const page = (above: boolean) => (
      <JevIntroProvider>
        {above && <p data-testid="above"><JevReading confidence={0.6} words="Jev reads this as Towers" /></p>}
        <p data-testid="below"><JevReading confidence={0.82} words="Jev is sure: the same place" /></p>
      </JevIntroProvider>
    );
    const { rerender } = render(page(false));
    expect(within(screen.getByTestId('below')).getByRole('button', { name: 'What Jev is' })).toBeInTheDocument();

    rerender(page(true));
    expect(intro()).toHaveLength(1);
    expect(within(screen.getByTestId('above')).getByRole('button', { name: 'What Jev is' })).toBeInTheDocument();
  });

  it('is not drawn outside the review page', () => {
    render(<JevReading confidence={0.82} words="Jev is sure: the same place" />);

    expect(intro()).toHaveLength(0);
  });

  it('opens without picking the row it sits in', () => {
    const pick = vi.fn();
    render(
      <JevIntroProvider>
        <div onClick={pick}><JevReading confidence={0.82} words="Jev is sure: the same place" /></div>
      </JevIntroProvider>,
    );

    fireEvent.click(intro()[0]);
    expect(pick).not.toHaveBeenCalled();
  });

  it('passes over a reading inside a label to the next one, since a label holds no button', () => {
    render(
      <JevIntroProvider>
        <label data-testid="mark"><input type="radio" /><JevReading confidence={0.95} words="suggested" intro={false} /></label>
        <p data-testid="row"><JevReading confidence={0.82} words="Jev is sure: the same place" /></p>
      </JevIntroProvider>,
    );

    expect(intro()).toHaveLength(1);
    expect(within(screen.getByTestId('row')).getByRole('button', { name: 'What Jev is' })).toBeInTheDocument();
  });
});
