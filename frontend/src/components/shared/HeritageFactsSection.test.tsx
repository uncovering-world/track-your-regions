/**
 * The World Heritage block of the curate dialog (#2648): the site's stays on
 * the Danger List are rows of the block, each corrected on its own, and a stay
 * corrected reads again what shows it: the block, and the readers' lists and
 * card, whose badge says "In Danger since" by the stays.
 */

import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/heritage', () => ({ fetchPlaceHeritage: vi.fn(), correctPlaceHeritage: vi.fn() }));
vi.mock('../../api/datedFacts', () => ({ fetchDatedFacts: vi.fn(), changeDatedFact: vi.fn() }));

import { changeDatedFact, fetchDatedFacts } from '../../api/datedFacts';
import { fetchPlaceHeritage } from '../../api/heritage';
import { queryKeys } from '../../api/queryKeys';
import { HeritageFactsSection } from './HeritageFactsSection';

const year = (value: number) => ({ year: value, month: null, day: null, span: null, circa: false, property: null, statement: null });
const ALEPPO = { from: year(2013), ended: false, until: null, ending: null };

it('takes off a stay of the block, and reads again the block and the badge\'s card', async () => {
  vi.mocked(fetchPlaceHeritage).mockResolvedValue({
    heritage: { membership_id: 21, facts: { criteria: ['(iii)', '(iv)'], area_ha: 350, listings: [{ ...ALEPPO, from: year(1986) }], stays: [ALEPPO] }, claimed: [] },
  });
  vi.mocked(fetchDatedFacts).mockResolvedValue({
    facts: [{
      fact: 'endangered', of: { kindId: 1, kindName: 'World Heritage Sites', type: 'cultural', canAnswer: true },
      periods: [{ ...ALEPPO, source: 'UNESCO World Heritage Sites' }], source: 'UNESCO World Heritage Sites',
      readFrom: null, byCurator: false, addable: true, choices: [],
    }],
  });
  vi.mocked(changeDatedFact).mockResolvedValue({ experienceId: 21 });
  const client = new QueryClient();
  const reread = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <HeritageFactsSection experienceId={21} name="Ancient City of Aleppo" regionId={7} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('since 2013 (UNESCO World Heritage Sites)')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Correct the criteria or the area…' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'UNESCO’s own page says otherwise' }));
  fireEvent.click(screen.getByRole('button', { name: /^Remove: / }));

  await waitFor(() => expect(fetchPlaceHeritage).toHaveBeenCalledTimes(2));
  const keys = reread.mock.calls.map(([filters]) => filters?.queryKey);
  expect(keys).toEqual(expect.arrayContaining([queryKeys.experiences.inRegion(7), queryKeys.experiences.all]));
});
