/**
 * The Dates section names the Wikipedia article a start was read from (#3477):
 * the Blue Mosque in Istanbul, finished in 1617 by its article, where its
 * Wikidata item states 1609. The article stands in the source's stead where
 * the place has no other date, and beside it where it has: a place rebuilt, or
 * one that was founded before its building.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/pastPositions', async (original) => ({
  ...await original<typeof import('../../api/pastPositions')>(),
  fetchPastPositions: vi.fn(async () => ({ positions: [], today: null })),
}));
vi.mock('../../api/datedFacts', () => ({ fetchDatedFacts: vi.fn(), changeDatedFact: vi.fn() }));

import { fetchDatedFacts, type HeldDatedFact } from '../../api/datedFacts';
import { PlaceDatesSection } from './PlaceDatesSection';

const ARTICLE = { url: 'https://en.wikipedia.org/wiki/Blue_Mosque,_Istanbul', revision: 1330000001 };
const on = (year: number, rest: object = {}) => ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null, ...rest });
const finished = { from: on(1617, { property: null, article: ARTICLE }), ended: false, until: null, ending: null };
const read = { source: 'Places of worship', readFrom: { source: 'Places of worship', item: 'Q80541' }, byCurator: false, choices: [], addable: false };

async function show(stood: Partial<HeldDatedFact>, founded: HeldDatedFact['periods'] = []): Promise<void> {
  vi.mocked(fetchDatedFacts).mockResolvedValue({ facts: [
    { ...read, fact: 'founded', periods: founded }, { ...read, fact: 'stood', periods: [finished], ...stood },
  ] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PlaceDatesSection experienceId={5} name="Blue Mosque" onAnswered={() => {}} />
    </QueryClientProvider>,
  );
  await screen.findByText('1617');
}

describe('the source of a start read from an article', () => {
  beforeEach(() => vi.mocked(fetchDatedFacts).mockReset());

  it('is the article, linked, where the place has no other date', async () => {
    await show({});
    expect(screen.getByRole('link', { name: 'From Wikipedia: Blue Mosque' })).toHaveAttribute('href', ARTICLE.url);
    expect(screen.queryByText(/From Places of worship/)).toBeNull();
  });

  it('stands beside the source of an earlier standing', async () => {
    await show({ periods: [{ from: on(1400), ended: true, until: on(1600), ending: 'destroyed' }, finished] });
    expect(screen.getByRole('link', { name: 'From Places of worship: Blue Mosque' })).toHaveAttribute('href', expect.stringContaining('Q80541'));
    expect(screen.getByRole('link', { name: '1617 from Wikipedia: Blue Mosque' })).toHaveAttribute('href', ARTICLE.url);
  });

  it('and of a founding', async () => {
    await show({}, [{ from: on(1580), ended: false, until: null, ending: null }]);
    expect(screen.getByRole('link', { name: 'From Places of worship: Blue Mosque' })).toBeVisible();
    expect(screen.getByRole('link', { name: '1617 from Wikipedia: Blue Mosque' })).toBeVisible();
  });

  it('is the source alone where the start is its statement', async () => {
    await show({ periods: [{ ...finished, from: on(1617) }] });
    expect(screen.getByRole('link', { name: 'From Places of worship: Blue Mosque' })).toBeVisible();
    expect(screen.queryByText(/Wikipedia/)).toBeNull();
  });
});
