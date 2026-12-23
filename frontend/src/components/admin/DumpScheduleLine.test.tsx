/**
 * How often the OpenStreetMap layer updates itself, as the admin sees and
 * changes it (ADR-0134 decision 6): every 1 to 30 days, or never by itself.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DumpScheduleLine } from './DumpScheduleLine';
import { setDumpSchedule, type DumpsDumpsItem } from '../../api/admin/dumps';

vi.mock('../../api/admin/dumps', () => ({
  setDumpSchedule: vi.fn(async (_dump: string, everyDays: number | null) => ({ everyDays, chosen: true, defaultEveryDays: 7 })),
}));

const planet = (schedule: NonNullable<DumpsDumpsItem['keeps']>['schedule']): DumpsDumpsItem => ({
  key: 'osm-planet', source: 'OpenStreetMap', title: 'Planet', datedBy: 'day', about: '', how: '', inputOf: null,
  progress: null, builds: [], localCopy: null, sample: null,
  keeps: {
    title: 'The OpenStreetMap layer', feeds: '', built: { dumpDate: '2026-10-22', swappedAt: '2026-10-22T14:00:00Z' }, needs: 'nothing',
    newestDumpDate: '2026-10-19', newestChecked: 'answered', newestCheckedAt: null, writingDumpDate: null, rederives: null, samples: false, fromCopy: true, schedule, currentTo: true, followsInputs: false, inputsMoved: false, partMissing: false, archives: [],
  },
});

function show(item: DumpsDumpsItem) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><DumpScheduleLine dump={item} /></QueryClientProvider>);
}

beforeEach(() => vi.clearAllMocks());

describe('the schedule line', () => {
  it('shows the default interval as the default', () => {
    show(planet({ everyDays: 7, chosen: false, defaultEveryDays: 7 }));
    expect(screen.getByText(/Updates itself/)).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'How often the worker updates it by itself' }).textContent).toBe('every 7 days (default)');
  });

  it('says when the admin turned the schedule off', () => {
    show(planet({ everyDays: null, chosen: true, defaultEveryDays: 7 }));
    expect(screen.getByRole('combobox').textContent).toBe('never (started by hand)');
  });

  it('says of a copy only an admin updates that it never does itself, and offers no interval', () => {
    show(planet({ everyDays: null, chosen: false, defaultEveryDays: null }));
    expect(screen.getByText('Never updates itself: an admin starts each update')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('saves the interval the admin picks, and off as null', async () => {
    show(planet({ everyDays: 7, chosen: false, defaultEveryDays: 7 }));
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(within(screen.getByRole('listbox')).getByText('every day'));
    await waitFor(() => expect(setDumpSchedule).toHaveBeenCalledWith('osm-planet', 1));
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(within(screen.getByRole('listbox')).getByText('never (started by hand)'));
    await waitFor(() => expect(setDumpSchedule).toHaveBeenCalledWith('osm-planet', null));
  });

  it("says a copy built from a dump updates within its interval of a newer dump, not every interval: English Wikipedia's tables (#2716)", () => {
    const item = planet({ everyDays: 7, chosen: false, defaultEveryDays: 7 });
    const { container } = show({ ...item, key: 'enwiki-page', keeps: { ...item.keeps!, title: 'English Wikipedia structure', currentTo: false } });
    expect(screen.getByRole('combobox').textContent).toBe('within 7 days (default)');
    expect(container.textContent).toBe('Updates itselfwithin 7 days (default)of a newer dump');
    fireEvent.mouseDown(screen.getByRole('combobox'));
    expect(within(screen.getByRole('listbox')).getByText('within a day')).toBeTruthy();
  });

  it('says a copy that follows another is also rebuilt when that copy moves: readership and the redirects (#2716)', () => {
    const item = planet({ everyDays: 7, chosen: false, defaultEveryDays: 7 });
    const { container } = show({ ...item, key: 'pageviews-user', keeps: { ...item.keeps!, title: 'Readership', currentTo: false, followsInputs: true } });
    expect(container.textContent).toBe('Updates itselfwithin 7 days (default)of a newer dump, and at once when a copy it reads is updated');
  });

  it('says nothing of a newer dump where the schedule is off', () => {
    const item = planet({ everyDays: null, chosen: true, defaultEveryDays: 7 });
    const { container } = show({ ...item, keeps: { ...item.keeps!, currentTo: false } });
    expect(container.textContent).toBe('Updates itselfnever (started by hand)');
  });

  it('shows nothing for a dump no copy is kept from', () => {
    const { container } = show({ ...planet({ everyDays: 7, chosen: false, defaultEveryDays: 7 }), keeps: null });
    expect(container.textContent).toBe('');
  });
});
