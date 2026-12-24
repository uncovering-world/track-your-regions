/**
 * The card's dates line marks the use in force on the date the lists are
 * read as of (#3133): Hagia Sophia's span not in worship as of 1950, a condition
 * it held (#3254), its mosque today.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { ExperienceDetail, PlaceTime } from '../../api/experiences';
import { DatesLine } from './DatesLine';
import { forgetPastYear, showYear } from './pastYear';

type Day = NonNullable<PlaceTime['used'][number]['from']>;
const on = (year: number): Day => ({ year, month: null, day: null, span: null, circa: false, opening: false });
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

  it('does not say on a famous person\'s place that its building is gone, and says that a museum there closed', () => {
    const stood = [{ from: on(1890), ended: false, until: null, ending: null }];
    const ended = (kindId: number, ending: 'destroyed' | 'closed', year: number) =>
      ({ kind_id: kindId, periods: [{ from: null, ended: true, until: on(year), ending }] });
    const time: PlaceTime = { stood, sited: [], founded: null, ruined: [], used: [], secular: [], kinds: [ended(6, 'destroyed', 1944), ended(2, 'closed', 1930)] };
    const kind = (kind_id: number, kind_name: string) => ({ kind_id, kind_name }) as ExperienceDetail['kinds'][number];
    const others = [kind(6, 'Monuments & memorials'), kind(2, 'Art Museums')];
    const { rerender } = render(<DatesLine details={{ time, kinds: others }} />);
    expect(screen.getByText(/^Built/)).toHaveTextContent('Built in 1890. Destroyed in 1944. Closed in 1930.');
    rerender(<DatesLine details={{ time, kinds: [...others, kind(FAMOUS_PEOPLES_PLACES_KIND_ID, "Famous people's places")] }} />);
    expect(screen.getByText(/^Built/)).toHaveTextContent('Built in 1890. Closed in 1930.');
  });
});
