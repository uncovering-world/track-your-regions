import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api/curation', () => ({ fetchCastMuseum: vi.fn() }));
vi.mock('../shared/lazyCurationDialogs', () => ({
  LazyAddExperienceDialog: (props: { open: boolean; regionName: string; museumOfCast: { name: string }; onCreated: () => void; onClose: () => void }) => (props.open
    ? (
      <>
        <button type="button" onClick={props.onCreated}>{`form for ${props.museumOfCast.name} in ${props.regionName}`}</button>
        <button type="button" onClick={props.onClose}>close the form</button>
      </>
    ) : null),
}));

import { fetchCastMuseum } from '../../api/curation';
import { AddCastMuseumButton } from './AddCastMuseumButton';

const mockedFetch = fetchCastMuseum as unknown as ReturnType<typeof vi.fn>;
const MUSEUM = { item: 'Q1752085', name: 'Norton Simon Museum', latitude: 34.1462, longitude: -118.1592, known: false };
const REGION = { id: 7, name: 'Los Angeles' };

function press(answer: object) {
  mockedFetch.mockReset().mockResolvedValue(answer);
  const onAdded = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AddCastMuseumButton castId={12} name="Pasadena" worldViewId={3} onAdded={onAdded} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add the museum of the cast at Pasadena' }));
  return onAdded;
}

afterEach(cleanup);

describe('AddCastMuseumButton', () => {
  it('opens the form on the museum Wikidata names, in the region the cast stands in', async () => {
    const onAdded = press({ museum: MUSEUM, region: REGION, kinds: [2, 5] });
    fireEvent.click(await screen.findByText('form for Norton Simon Museum in Los Angeles'));
    expect(mockedFetch).toHaveBeenCalledWith(12, 3);
    expect(onAdded).toHaveBeenCalledTimes(1);
  });

  it('stays closed when a later read fails, and says why', async () => {
    press({ museum: MUSEUM, region: REGION, kinds: [2] });
    fireEvent.click(await screen.findByText('close the form'));
    mockedFetch.mockRejectedValueOnce(new Error('Wikidata did not answer.'));
    fireEvent.click(screen.getByRole('button', { name: /^Add the museum/ }));
    expect(await screen.findByText('Wikidata did not answer.')).toBeTruthy();
    expect(screen.queryByText(/^form for/)).toBeNull();
  });

  it.each([
    [{ museum: null, region: REGION, kinds: [2, 5] }, 'Wikidata names no museum here.'],
    [{ museum: { ...MUSEUM, known: true }, region: REGION, kinds: [2, 5] }, /already in the catalogue/],
    [{ museum: MUSEUM, region: null, kinds: [2] }, /in no region of this world view/],
  ])('says why it cannot, and opens nothing', async (answer, words) => {
    press(answer);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByText(/^form for/)).toBeNull();
  });
});
