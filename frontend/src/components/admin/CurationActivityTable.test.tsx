/**
 * An act taken back from the trail's own row (#958). The trail holds no
 * place's history, so each press reads it first: the act is sent only while no
 * later one has moved on, and the row says which did otherwise.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CuratorActivityEntry } from '../../api/admin';
import { ApiError } from '../../api/fetchUtils';
import { queryKeys } from '../../api/queryKeys';

vi.mock('../../api/curation', () => ({
  fetchCurationLog: vi.fn(), undoPlaceMerge: vi.fn(), undoSeparation: vi.fn(), takeBackPointItem: vi.fn(), takeBackMergeProposal: vi.fn(),
  takeBackSeriesAnswer: vi.fn(), takeBackKeepOut: vi.fn(), takeBackCatalogueRefusal: vi.fn(),
  takeBackEdit: vi.fn(), unrejectExperience: vi.fn(), unrefuseContents: vi.fn(), setExperienceState: vi.fn(),
}));

import {
  fetchCurationLog, setExperienceState, takeBackEdit, takeBackKeepOut, takeBackMergeProposal, takeBackPointItem, unrefuseContents, unrejectExperience,
} from '../../api/curation';
import { CurationActivityTable } from './CurationActivityTable';

const mockedLog = vi.mocked(fetchCurationLog);
const mockedEdit = vi.mocked(takeBackEdit);
const mockedPair = vi.mocked(takeBackMergeProposal);
const mockedItem = vi.mocked(takeBackPointItem);
const mockedKeepOut = vi.mocked(takeBackKeepOut);
const mockedUnreject = vi.mocked(unrejectExperience);
const mockedUnrefuse = vi.mocked(unrefuseContents);
const mockedState = vi.mocked(setExperienceState);

const YEAR = new Date().getFullYear();
const at = (day: number) => new Date(YEAR, 10, day, 10).toISOString();

function act(id: number, action: string, details: Record<string, unknown> | null, over: Partial<CuratorActivityEntry> = {}): CuratorActivityEntry {
  return {
    id, action, details, created_at: at(10), experience_id: 202, experience_name: 'Matera', experience_image_url: null,
    experience_image_credit: null, kind_id: null, kind_name: null, batch: null, region_id: null, region_name: null,
    curator_id: 7, curator_name: 'Ada', ...over,
  } as CuratorActivityEntry;
}
/** The same act as the place's history holds it, or another beside it. */
function logged(entry: CuratorActivityEntry, over: Record<string, unknown> = {}) {
  return {
    ...entry, folded_id: null, folded_name: null, membership_id: null, reason_code: null, takeable: false, ...over,
  } as unknown as Awaited<ReturnType<typeof fetchCurationLog>>[number];
}

const PAIR = act(7, 'merge_proposal_answered', { proposalId: 51, otherId: 15334, otherName: 'Sassi di Matera', answer: 'two' });
const ITEMS = act(3, 'component_items_answered', {
  accepted: [
    { recordId: 501, point: 'Bologa', item: 'Q98501', label: 'Castrul Bologa' },
    { recordId: 502, point: 'Buciumi', item: 'Q98503', label: 'Castrul Buciumi' },
  ],
  refused: [],
});

function renderTrail(...activity: CuratorActivityEntry[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CurationActivityTable activity={activity} />
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  for (const mock of [mockedEdit, mockedLog, mockedPair, mockedItem, mockedKeepOut, mockedUnreject, mockedUnrefuse, mockedState]) mock.mockReset();
});

describe('an act taken back from the trail', () => {
  it('reads the place’s history when pressed, sends the act and says so on its row', async () => {
    mockedLog.mockResolvedValue([logged(PAIR)]);
    mockedPair.mockResolvedValue({ proposalId: 51, answer: 'two', partId: null, catalogue: false });
    const client = renderTrail(PAIR);
    const stale = [
      queryKeys.admin.curatorActivity(7, { page: 0 }), queryKeys.admin.curationActivity({ page: 0 }),
      queryKeys.curation.reviewQueue('first'), queryKeys.experience.one(202),
    ];
    stale.forEach(key => client.setQueryData(key, {}));
    expect(mockedLog).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Take back this answer: / }));

    expect(await screen.findByRole('status')).toHaveTextContent('Taken back.');
    expect(mockedPair).toHaveBeenCalledWith(202, 51);
    expect(screen.queryByRole('button', { name: /^Take back this answer: / })).toBeNull();
    for (const key of [...stale, queryKeys.experience.curationLog(202)]) {
      expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
    }
  });

  it('sends a keep-out with the membership the history names, which the trail does not hold', async () => {
    const keptOut = act(40, 'kept_out', { kind: 'Squares & streets' });
    mockedLog.mockResolvedValue([logged(keptOut, { membership_id: 7101, takeable: true })]);
    mockedKeepOut.mockResolvedValue({ admission: 'admitted', published: false } as never);
    renderTrail(keptOut);
    fireEvent.click(screen.getByRole('button', { name: /^Put it back: / }));
    await waitFor(() => expect(mockedKeepOut).toHaveBeenCalledWith(202, 7101, 40));
  });

  it('unrejects a place in the region its row names', async () => {
    const rejected = act(41, 'rejected', { before: null }, { region_id: 310 });
    mockedLog.mockResolvedValue([logged(rejected)]);
    renderTrail(rejected);
    fireEvent.click(screen.getByRole('button', { name: /^Unreject: / }));
    await waitFor(() => expect(mockedUnreject).toHaveBeenCalledWith(202, 310));
  });

  it('asks again about the works an act turned down, and says nothing of points it had none of', async () => {
    const refused = act(42, 'contents_refused', { locations: 0, treasureLinks: 2, refusedRecordIds: [], refusedTreasureIds: [88, 89] });
    mockedLog.mockResolvedValue([logged(refused, { membership_id: 7101 })]);
    renderTrail(refused);
    fireEvent.click(screen.getByRole('button', { name: /^Ask again: / }));
    await waitFor(() => expect(mockedUnrefuse).toHaveBeenCalledWith(202, { treasureIds: [88, 89], membershipId: 7101 }));
  });

  it('takes back that the sources dropped a place, against the place as the verdict left it', async () => {
    const dropped = act(43, 'marked_former', { membership: { old: 'present', new: 'former' } });
    mockedLog.mockResolvedValue([logged(dropped)]);
    renderTrail(dropped);
    fireEvent.click(screen.getByRole('button', { name: /^Take the verdict back: / }));
    await waitFor(() => expect(mockedState).toHaveBeenCalledWith(
      202, { membership: 'present', expected: { membership: 'former', flagged: false } }));
  });

  it('sends nothing where a later act has moved on, and names it under the row', async () => {
    const again = act(9, 'merge_proposal_answered', { ...PAIR.details, answer: 'part_of' }, { created_at: at(12), curator_name: 'Anna' });
    mockedLog.mockResolvedValue([logged(again), logged(PAIR)]);
    // The history read before the later answer is not trusted.
    const client = renderTrail(PAIR);
    client.setQueryData(queryKeys.experience.curationLog(202), [logged(PAIR)]);

    fireEvent.click(screen.getByRole('button', { name: /^Take back this answer: / }));

    const day = new Date(YEAR, 10, 12).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
    expect(await screen.findByRole('alert')).toHaveTextContent(`Not saved. Answered again by Anna on ${day}.`);
    expect(mockedPair).not.toHaveBeenCalled();
  });

  it('sends nothing for an act older than the history lists', async () => {
    mockedLog.mockResolvedValue([]);
    renderTrail(PAIR);
    fireEvent.click(screen.getByRole('button', { name: /^Take back this answer: / }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/too old to check/);
    expect(mockedPair).not.toHaveBeenCalled();
  });

  it('says why the server refused, on the row that asked', async () => {
    mockedLog.mockResolvedValue([logged(PAIR)]);
    mockedPair.mockRejectedValue(new ApiError('Conflict', 409, 'One of the two places is gone', undefined));
    renderTrail(PAIR, act(6, 'published', null));
    fireEvent.click(screen.getByRole('button', { name: /^Take back this answer: / }));
    expect(await screen.findByRole('alert')).toHaveTextContent('One of the two places is gone');
    const rows = screen.getAllByRole('row');
    expect(rows.indexOf(screen.getByRole('alert').closest('tr')!)).toBe(rows.indexOf(screen.getByText('Pair answered').closest('tr')!) + 1);
  });

  it('opens the components still to take back where one act answered several, and sends the one chosen', async () => {
    const taken = act(8, 'component_item_taken_back', { recordId: 501, item: 'Q98501' });
    mockedLog.mockResolvedValue([logged(ITEMS)]);
    mockedItem.mockImplementation(async () => { mockedLog.mockResolvedValue([logged(taken), logged(ITEMS)]); return {} as never; });
    renderTrail(ITEMS);
    fireEvent.click(screen.getByRole('button', { name: /^Take back…: / }));

    fireEvent.click(await screen.findByRole('button', { name: 'Take back: Bologa ← Castrul Bologa' }));
    await waitFor(() => expect(mockedItem).toHaveBeenCalledWith(202, 501, 'Q98501'));
    // Read again, the one taken back is offered no more, and the other still is.
    await waitFor(() => expect(screen.queryByRole('button', { name: /Bologa/ })).toBeNull());
    expect(screen.getByRole('button', { name: 'Take back: Buciumi ← Castrul Buciumi' })).toBeInTheDocument();
    expect(mockedItem).toHaveBeenCalledTimes(1);
  });

  describe('an edit, put back from its row', () => {
    const RENAMED = act(50, 'edited', { name: { old: 'Matera', new: 'Sassi di Matera', pinned: { before: false, after: true } } });
    const press = () => fireEvent.click(screen.getByRole('button', { name: 'Restore the old name: Matera' }));

    it('is asked of the server at once, which knows what the history does not', async () => {
      mockedEdit.mockResolvedValue({ success: true, experienceId: 202, stands: [] });
      renderTrail(RENAMED);
      press();
      expect(await screen.findByRole('status')).toHaveTextContent(/^Taken back\.$/);
      expect(mockedEdit).toHaveBeenCalledWith(202, 50);
      expect(mockedLog).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: /^Restore/ })).toBeNull();
    });

    it('says what the sources give now, where that is not the old value', async () => {
      mockedEdit.mockResolvedValue({ success: true, experienceId: 202, stands: [{ field: 'name', value: 'I Sassi' }] });
      renderTrail(RENAMED);
      press();
      expect(await screen.findByRole('status')).toHaveTextContent('Taken back. The sources have changed since, and readers see their value now. Name: I Sassi');
    });

    it('names the later act the server refused over, and keeps its button', async () => {
      mockedEdit.mockRejectedValue(new ApiError('Conflict', 409, 'Another change to the name came after this edit.', undefined, [], {
        laterAct: { field: 'name', by: 'Anna', at: at(12) },
      }));
      renderTrail(RENAMED);
      press();
      const day = new Date(YEAR, 10, 12).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
      expect(await screen.findByRole('alert')).toHaveTextContent(`Not saved. Anna changed the name on ${day}, after this edit.`);
      expect(screen.getByRole('button', { name: /^Restore the old name/ })).toBeEnabled();
    });

    it('says the value has moved on where no act the caller may read did it', async () => {
      mockedEdit.mockRejectedValue(new ApiError('Conflict', 409, 'Another change to the name came after this edit.', undefined));
      renderTrail(RENAMED);
      press();
      expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. Another change to the name came after this edit.');
    });
  });

  it('offers no button on an act nothing takes back, and says so once its row is opened', () => {
    renderTrail(act(5, 'published', null));
    const row = screen.getByText('Published').closest('tr')!;
    expect(within(row).queryByRole('button', { name: /take back|undo/i })).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: 'More' }));
    expect(screen.getByText('No button takes this back.')).toBeInTheDocument();
  });

  it('offers and says nothing on a batch’s row, which is many acts', () => {
    const batch = { id: '0f9b6a52-9711-4d2e-8a3c-000000000002', count: 2, names: ['Matera', 'Kinkaku-ji'] };
    renderTrail(act(5, 'kept_out', { kind: 'Public art' }, { batch }));
    expect(screen.getByText(/on 2 places at once/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /take back|put it back/i })).toBeNull();
    expect(screen.queryByText(/takes this back/)).toBeNull();
  });
});
