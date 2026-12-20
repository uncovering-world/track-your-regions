/**
 * The card's dates line marks the use in force on the date the lists are
 * read as of (#3133): Hagia Sophia's span not in worship as of 1950, a condition
 * it held (#3254), its mosque today.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { PlaceTime } from '../../api/experiences';
import { DatesLine } from './DatesLine';
import { forgetPastYear, showYear } from './pastYear';

type Day = NonNullable<PlaceTime['used'][number]['from']>;
const on = (year: number): Day => ({ year, month: null, day: null, span: null, circa: false });
const usedAs = (from: number, until: number | null, what: string) =>
  ({ from: on(from), ended: until !== null, until: until === null ? null : on(until), ending: null, what, useClass: 'Q1' });
const HAGIA_SOPHIA: PlaceTime = {
  stood: [], sited: [], founded: null, ruined: [], kinds: [],
  used: [usedAs(1453, 1931, 'mosque'), usedAs(2020, null, 'mosque')],
  secular: [{ from: on(1935), ended: true, until: on(2020), ending: null }],
};

describe('DatesLine', () => {
  afterEach(() => {
    cleanup();
    act(() => forgetPastYear());
  });

  it('lists every use and marks the one in force today', () => {
    render(<DatesLine details={{ time: HAGIA_SOPHIA, kinds: [] }} />);
    expect(screen.getByText(/A mosque 1453–1931\./)).toHaveTextContent('A mosque 1453–1931. Not in worship 1935–2020. A mosque since 2020.');
    expect(screen.getByText('A mosque since 2020.').tagName).toBe('EM');
    expect(screen.getByText(/Not in worship 1935–2020\./).tagName).toBe('P');
  });

  it('marks the span not in worship as of 1950', () => {
    act(() => showYear(1950));
    render(<DatesLine details={{ time: HAGIA_SOPHIA, kinds: [] }} />);
    expect(screen.getByText('Not in worship 1935–2020.').tagName).toBe('EM');
  });
});
