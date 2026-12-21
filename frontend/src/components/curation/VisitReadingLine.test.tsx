/**
 * Jev's reading on an arriving place's card (#1768), on two of dry run 179's
 * arrivals: the Lupanar of Pompeii, read as a part of a larger place, and the
 * Darien scheme, an abandoned colony Jev is unsure about.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({ suggestVisit: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAdmin: false }) }));

import { suggestVisit } from '../../api/curation';
import { VisitReadingLine } from './VisitReadingLine';
import { queryKeys } from '../../api/queryKeys';

const mockedSuggest = suggestVisit as unknown as ReturnType<typeof vi.fn>;

function renderLine(id: number, name: string, client = new QueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <VisitReadingLine experienceId={id} name={name} />
    </QueryClientProvider>,
  );
}

beforeEach(() => mockedSuggest.mockReset());

describe("Jev's reading of an arriving place", () => {
  it('says in one quiet line that Jev doubts the card, with no figure (#2703)', async () => {
    mockedSuggest.mockResolvedValue({ configured: true, suggestion: { reading: 'part', confidence: 0.93 } });

    renderLine(20406, 'Lupanar');

    expect(await screen.findByText('Jev doubts this card: a part of a larger place')).toBeInTheDocument();
    expect(screen.getByRole('note')).toBeInTheDocument();
    expect(screen.queryByText(/%/)).toBeNull();
    expect(mockedSuggest).toHaveBeenCalledWith(20406);
  });

  it.each([
    ['nothing', 'a place with little or nothing to see, and never a sight'],
    ['gone', 'a place that stood and is gone: taken down, demolished or destroyed'],
    ['object', 'an object kept elsewhere, not a place'],
    ['not-a-place', "not a place: a culture, a kingdom, a period, an institution or a city's ancient name"],
    ['group', 'a group of separate places, each visited on its own'],
    ['part', 'a part of a larger place'],
    ['other-kind', 'a place visited for something other than its kind'],
  ])('says a sure %s reading (#1926)', async (reading, words) => {
    mockedSuggest.mockResolvedValue({ configured: true, suggestion: { reading, confidence: 0.9 } });

    renderLine(20410, 'Darien scheme');

    expect(await screen.findByText(`Jev doubts this card: ${words}`)).toBeInTheDocument();
  });

  it('draws nothing where Jev is not sure, once its answer has arrived (#2703)', async () => {
    mockedSuggest.mockResolvedValue({ configured: true, suggestion: { reading: 'nothing', confidence: 0.88 } });
    const client = new QueryClient();

    const { container } = renderLine(20410, 'Darien scheme', client);

    // Judged on the answer, not while it is asked: the query has its data before the line is read.
    const key = queryKeys.experience.visitSuggestion(20410, 'Darien scheme');
    await waitFor(() => expect(client.getQueryState(key)?.status).toBe('success'));
    expect(client.getQueryData(key)).toMatchObject({ suggestion: { confidence: 0.88 } });
    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing for a place Jev reads as one with something to see (#1926)', async () => {
    mockedSuggest.mockResolvedValue({ configured: true, suggestion: { reading: 'visit', confidence: 0.98 } });

    const { container } = renderLine(20412, 'Pont du Gard');

    await waitFor(() => expect(mockedSuggest).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing where the deployment does not ask Jev or Jev could not read the place', async () => {
    mockedSuggest.mockResolvedValue({ configured: false, suggestion: null });

    const { container } = renderLine(20406, 'Lupanar');

    await waitFor(() => expect(mockedSuggest).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
