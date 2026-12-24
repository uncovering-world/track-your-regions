/**
 * When a part joined the World Heritage List, on its row and in its form
 * (#2662), on Moravian Church Settlements: Christiansfeld of 2015 and
 * Gracehill, which joined in 2024.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PartRow } from '../../../api/parts';

vi.mock('../../../api/parts', () => ({ correctPartListing: vi.fn() }));

import { correctPartListing } from '../../../api/parts';
import { PartListing } from './PartListing';

const mocked = vi.mocked(correctPartListing);
type Dates = NonNullable<PartRow['list']>['dates'];
const year = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false, property: null, statement: null });
const LATER: Dates = { joined: year(2024), with_site: false, joined_by: null, site_joined: year(2015), ended: false, left: null, by_curator: false };

function show(dates: Partial<Dates> = {}, canChange = true) {
  const onSaved = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PartListing
        placeId={1756} wholeId={1756} wholeName="Moravian Church Settlements" partId={41} partName="Gracehill"
        line={{ reference: '1468bis-002', name: null, dates: { ...LATER, ...dates } }} canChange={canChange} regionId={7} onSaved={onSaved}
      />
    </QueryClientProvider>,
  );
  return onSaved;
}

const openForm = () => fireEvent.click(screen.getByRole('button', { name: /^Change when Gracehill joined/ }));
function choose(label: string, option: string) {
  fireEvent.mouseDown(within(screen.getByRole('dialog')).getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
}

beforeEach(() => {
  mocked.mockReset();
  mocked.mockResolvedValue({ wholeId: 1756, partId: 41, listing: LATER });
});

describe('the row', () => {
  it.each<[string, Partial<Dates>]>([
    ['Joined in 2024, after the site', {}],
    ['Joined with the site, in 2015', { joined: year(2015), with_site: true }],
    ['Joined on a date not known', { joined: null }],
    ['Joined with the site', { joined: null, with_site: true }],
    ['Joined in 2024, after the site. Set by a curator', { by_curator: true }],
    ['Joined in 2024, after the site. Jev read this in the Wikipedia articles about the site and its parts', { joined_by: 'article' }],
    ['Joined with the site, in 2015. Jev read this in the Wikipedia articles about the site and its parts',
      { joined: year(2015), with_site: true, joined_by: 'article' }],
    ['Joined in 2024, after the site. UNESCO’s number for the part tells the decision', { joined_by: 'number' }],
    ['Joined in 2024, after the site. New on UNESCO’s list after that decision', { joined_by: 'arrival' }],
    ['Joined with the site, in 2015. On UNESCO’s list before the site was extended',
      { joined: year(2015), with_site: true, joined_by: 'arrival' }],
    ['Joined with the site, in 2015. Left on a date not known', { joined: year(2015), with_site: true, ended: true }],
    ['Joined in 2024, after the site. Left in 2026', { ended: true, left: year(2026) }],
  ])('reads "%s"', (words, dates) => {
    show(dates);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it('offers no change outside the curator\'s scope', () => {
    show({}, false);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the form', () => {
  it('says a part joined with the site, against the dates the row showed', async () => {
    const onSaved = show();
    openForm();
    choose('It joined', 'With the site, in 2015');
    choose('How do you know?', 'UNESCO’s own page says so');
    fireEvent.click(screen.getByRole('button', { name: 'Save: joined with the site' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mocked).toHaveBeenCalledWith(1756, {
      partId: 41, reference: '1468bis-002', joined: null, reasonCode: 'source-page', regionId: 7,
      expected: { joined: year(2024), withSite: false, left: null },
    });
  });

  it.each<[string, Partial<Dates>]>([
    ['joined with the site', { joined: year(2015), with_site: true }], ['joined on a date not known', { joined: null }],
  ])('dates a part that %s, and is not saved until a day is typed', async (_words, dates) => {
    show(dates);
    openForm();
    choose('How do you know?', 'UNESCO’s own page says so');
    choose('It joined', 'Another date…');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2024' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save: joined in 2024' }));
    await waitFor(() => expect(mocked).toHaveBeenCalled());
    expect(mocked.mock.calls[0][1].joined).toEqual({ year: 2024, month: null, day: null });
  });

  it('confirms dates as they stand where no curator set them, and not where one did', async () => {
    show();
    openForm();
    choose('How do you know?', 'UNESCO’s own page says so');
    fireEvent.click(screen.getByRole('button', { name: 'Save: joined in 2024' }));
    await waitFor(() => expect(mocked).toHaveBeenCalled());
    expect(mocked.mock.calls[0][1].joined).toEqual({ year: 2024, month: null, day: null });
    cleanup();
    show({ by_curator: true });
    openForm();
    choose('How do you know?', 'UNESCO’s own page says so');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('corrects only the day a former part left', async () => {
    show({ ended: true });
    openForm();
    choose('It left', 'Another date…');
    fireEvent.change(screen.getAllByLabelText('Year')[1], { target: { value: '2025' } });
    choose('How do you know?', 'UNESCO’s own page says so');
    fireEvent.click(screen.getByRole('button', { name: 'Save: left in 2025' }));
    await waitFor(() => expect(mocked).toHaveBeenCalled());
    expect(mocked.mock.calls[0][1]).toMatchObject({ joined: { year: 2024 }, left: { year: 2025, month: null, day: null } });
  });

  it('keeps the form open and says why where the server refuses', async () => {
    mocked.mockRejectedValue(new Error('The site joined the List in 2015. A part joins in 2015 or later'));
    const onSaved = show();
    openForm();
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2010' } });
    choose('How do you know?', 'UNESCO’s own page says so');
    fireEvent.click(screen.getByRole('button', { name: 'Save: joined in 2010' }));
    expect(await screen.findByText(/A part joins in 2015 or later/)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
