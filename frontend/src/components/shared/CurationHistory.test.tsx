/**
 * A merge is undone from the history of the place that stayed (#1247,
 * ADR-0086). The Pantheon as an archaeological site (9701) was folded into the
 * Pantheon as a place of worship (9700) by the catalogue's own pass; its row
 * reads by name and offers the undo, and once undone it offers nothing.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CurationLogEntry } from '../../api/curation';

vi.mock('../../utils/queryInvalidation', () => ({ invalidateExperiences: vi.fn() }));
vi.mock('../../api/curation', () => ({
  fetchCurationLog: vi.fn(), undoPlaceMerge: vi.fn(), undoSeparation: vi.fn(), takeBackPointItem: vi.fn(), takeBackMergeProposal: vi.fn(),
  takeBackEdit: vi.fn(), takeBackSeriesAnswer: vi.fn(), takeBackKeepOut: vi.fn(), takeBackCatalogueRefusal: vi.fn(),
}));

import {
  fetchCurationLog, takeBackCatalogueRefusal, takeBackEdit, takeBackKeepOut, takeBackMergeProposal, takeBackPointItem, takeBackSeriesAnswer,
  undoPlaceMerge,
} from '../../api/curation';
import { CurationHistory } from './CurationHistory';

const mockedLog = fetchCurationLog as unknown as ReturnType<typeof vi.fn>;
const mockedUndo = undoPlaceMerge as unknown as ReturnType<typeof vi.fn>;

const MERGED = {
  id: 1, action: 'merged', curator_name: null, region_name: null, folded_id: null, folded_name: null, created_at: '2026-10-07T10:00:00Z',
  details: {
    mergeId: 12, survivorId: 9700, foldedId: 9701, survivorName: 'Pantheon', foldedName: 'Pantheon',
    kinds: ['Archaeology'], reason: 'equal_wikidata_item', qid: 'Q99309',
  },
} as unknown as CurationLogEntry;

const UNDONE = {
  id: 2, action: 'merge_undone', curator_name: 'Ada', region_name: 'Lazio', folded_id: null, folded_name: null, created_at: '2026-10-07T11:00:00Z',
  details: { mergeId: 12, survivorId: 9700, foldedId: 9701, foldedName: 'Pantheon', kinds: ['Archaeology'] },
} as unknown as CurationLogEntry;

function openHistory(experienceId = 9700) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CurationHistory experienceId={experienceId} regionId={5} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Curation History/ }));
  return client;
}

describe('a merge in the history of the place that stayed', () => {
  beforeEach(() => {
    mockedLog.mockReset();
    mockedUndo.mockReset();
  });

  it('names both places and the kind that moved, and offers the undo', async () => {
    mockedLog.mockResolvedValue([MERGED]);
    mockedUndo.mockResolvedValue({ mergeId: 12, survivorId: 9700, foldedId: 9701 });
    openHistory();

    expect(await screen.findByText('Pantheon (#9701) merged into Pantheon (#9700), bringing Archaeology')).toBeTruthy();
    expect(screen.getByText('The catalogue — one Wikidata item')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Undo this merge/ }));
    await waitFor(() => expect(mockedUndo).toHaveBeenCalledWith(12));
  });

  it('reads the place given back afresh, its card and where its address led', async () => {
    // A link to 9701 followed while it was folded read 9700's detail; once 9701
    // is a place again that answer must not stand for it.
    mockedLog.mockResolvedValue([MERGED]);
    mockedUndo.mockResolvedValue({ mergeId: 12, survivorId: 9700, foldedId: 9701 });
    const client = openHistory();
    client.setQueryData(['experience', 9701], { id: 9700 });
    client.setQueryData(['experience', 'survivor', 9701], { id: 9700 });

    fireEvent.click(await screen.findByRole('button', { name: /Undo this merge/ }));

    await waitFor(() => expect(client.getQueryState(['experience', 9701])?.isInvalidated).toBe(true));
    expect(client.getQueryState(['experience', 'survivor', 9701])?.isInvalidated).toBe(true);
  });

  it('offers no undo for a merge already undone', async () => {
    mockedLog.mockResolvedValue([UNDONE, MERGED]);
    openHistory();

    expect(await screen.findByText('Pantheon (#9701) is its own place again, with Archaeology')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Undo this merge/ })).toBeNull();
  });

  it("shows what was decided about the folded entry, marked as its, with nothing to undo there (#1366)", async () => {
    // The Tower of Hercules (761) holds the Public Art membership a merge
    // brought from 1430; the pin on it was decided about 1430.
    const PINNED = {
      id: 5, action: 'admission_overridden', curator_name: 'Ada', region_name: null, folded_id: 9701,
      folded_name: 'Pantheon', created_at: '2026-09-14T16:33:52Z',
      details: { reason: 'not an artwork', note: null },
    } as unknown as CurationLogEntry;
    const ANSWERED = {
      id: 6, action: 'component_items_answered', curator_name: 'Ada', region_name: null, folded_id: 9701,
      folded_name: 'Pantheon', created_at: '2026-09-20T10:00:00Z',
      details: { accepted: [{ recordId: 503, point: 'Portico', item: 'Q98505', label: 'Portico' }], refused: [] },
    } as unknown as CurationLogEntry;
    mockedLog.mockResolvedValue([MERGED, ANSWERED, PINNED]);
    openHistory();

    expect(await screen.findAllByText('About Pantheon (#9701), since merged into this place')).toHaveLength(2);
    // The merge row is where this place's history is changed; a row about the
    // folded entry is read, never acted on from here.
    expect(screen.getAllByRole('button', { name: /Undo this merge/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Take back/ })).toBeNull();
  });

  it('says why the server refused, where the undo was asked', async () => {
    mockedLog.mockResolvedValue([MERGED]);
    mockedUndo.mockRejectedValue(new Error('A later merge into the same place is still in effect — undo that merge first'));
    openHistory();

    fireEvent.click(await screen.findByRole('button', { name: /Undo this merge/ }));
    expect(await screen.findByText(/undo that merge first/)).toBeTruthy();
  });
});

/**
 * A confirmed component item is taken back from the history of its site
 * (#1317): the row that confirmed the fort of Bologa for the point Bologa
 * offers the take-back, and once taken back it offers nothing.
 */
describe('a confirmed component item in the history of its site', () => {
  const CONFIRMED = {
    id: 3, action: 'component_items_answered', curator_name: 'Ada', region_name: null, folded_id: null, folded_name: null, created_at: '2026-10-09T18:00:00Z',
    details: {
      accepted: [{ recordId: 501, point: 'Bologa', item: 'Q98501', label: 'Castrul Bologa', pictured: true }],
      refused: [{ recordId: 502, point: 'Buciumi', item: 'Q98503', label: 'Castrul Buciumi' }],
    },
  } as unknown as CurationLogEntry;
  const TAKEN_BACK = {
    id: 4, action: 'component_item_taken_back', curator_name: 'Ada', region_name: null, folded_id: null, folded_name: null, created_at: '2026-10-10T09:00:00Z',
    details: { recordId: 501, point: 'Bologa', item: 'Q98501', label: 'Castrul Bologa', cleared: ['image_url', 'description'] },
  } as unknown as CurationLogEntry;
  const mockedTakeBack = takeBackPointItem as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockedLog.mockReset();
    mockedTakeBack.mockReset();
  });

  it('offers the take-back for each item the row confirmed, and not for the ones it turned down', async () => {
    mockedLog.mockResolvedValue([CONFIRMED]);
    mockedTakeBack.mockResolvedValue({ recordId: 501, item: 'Q98501', cleared: ['image_url', 'description'] });
    openHistory(9850);

    // The line breaks the panel keeps (pre-line) are one space to the query's normaliser.
    expect(await screen.findByText('Bologa: Castrul Bologa (Q98501) confirmed Buciumi: Castrul Buciumi (Q98503) not it')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take back: Bologa ← Castrul Bologa' }));
    // Under the place the row is in, the record and the item it showed, so a stale row cannot take a newer item off.
    await waitFor(() => expect(mockedTakeBack).toHaveBeenCalledWith(9850, 501, 'Q98501'));
    expect(screen.queryByRole('button', { name: /Buciumi/ })).toBeNull();
  });

  it('offers no take-back once the item was taken back, and says what came off with it', async () => {
    mockedLog.mockResolvedValue([TAKEN_BACK, CONFIRMED]);
    openHistory(9850);

    expect(await screen.findByText('Bologa: Castrul Bologa (Q98501) taken back; the picture and the description came off with it')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Take back/ })).toBeNull();
  });

  it("names the catalogue on its refusal on Jev's reading, and takes the refusal back (#3139)", async () => {
    const refused = {
      ...CONFIRMED, id: 5, curator_name: null,
      details: { accepted: [], refused: [{ recordId: 502, point: 'Buciumi', item: 'Q98503', label: 'Castrul Buciumi' }], catalogue: 'reading' },
    } as unknown as CurationLogEntry;
    const mockedRefusalTakeBack = takeBackCatalogueRefusal as unknown as ReturnType<typeof vi.fn>;
    mockedRefusalTakeBack.mockReset();
    mockedRefusalTakeBack.mockResolvedValue({ recordId: 502, item: 'Q98503' });
    mockedLog.mockResolvedValue([refused]);
    openHistory(9850);

    expect(await screen.findByText("The catalogue, on Jev's reading")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take back: Buciumi is not Castrul Buciumi' }));
    await waitFor(() => expect(mockedRefusalTakeBack).toHaveBeenCalledWith(9850, 502, 'Q98503'));
    expect(mockedTakeBack).not.toHaveBeenCalled();
  });
});

/**
 * A near pair's part of is taken back from the history of the place it is
 * recorded on (#1991): the pass read the Sassi di Matera (15334) as part of
 * Matera's World Heritage site (202) off Wikidata, and a curator who disagrees
 * opens the pair again from that row.
 */
describe("a near pair's answer in the history of the place it is recorded on", () => {
  const ANSWERED = {
    id: 7, action: 'merge_proposal_answered', curator_name: null, region_name: null, folded_id: null, folded_name: null, created_at: '2026-10-25T21:00:00Z',
    details: {
      proposalId: 51, otherId: 15334, otherName: 'Sassi di Matera', answer: 'part_of', partId: 15334, catalogue: 'wikidata',
      statement: { property: 'P361', subject: 'Q2350404', value: 'Q55739617' },
    },
  } as unknown as CurationLogEntry;
  const TAKEN_BACK = {
    id: 8, action: 'merge_proposal_taken_back', curator_name: 'Ada', region_name: null, folded_id: null, folded_name: null, created_at: '2026-10-25T22:00:00Z',
    details: { proposalId: 51, otherId: 15334, otherName: 'Sassi di Matera', answer: 'part_of', partId: 15334, catalogue: 'wikidata' },
  } as unknown as CurationLogEntry;
  const mockedTakeBackPair = takeBackMergeProposal as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockedLog.mockReset();
    mockedTakeBackPair.mockReset();
  });

  it('names the catalogue, says the statement, and offers the take-back of the pair', async () => {
    mockedLog.mockResolvedValue([ANSWERED]);
    mockedTakeBackPair.mockResolvedValue({ proposalId: 51, answer: 'part_of', partId: 15334, catalogue: true });
    openHistory(202);

    expect(await screen.findByText('The catalogue — Wikidata')).toBeTruthy();
    expect(screen.getByText(/its item Q2350404 states “part of” \(P361\) this place's item Q55739617/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take back this answer' }));
    await waitFor(() => expect(mockedTakeBackPair).toHaveBeenCalledWith(202, 51));
  });

  it("names the World Heritage list as the catalogue's source of a two places, and offers it back (ADR-0272)", async () => {
    mockedLog.mockResolvedValue([{
      ...ANSWERED, id: 31, created_at: '2026-12-19T21:00:00Z',
      details: {
        proposalId: 961, otherId: 4809, otherName: "Barranc de l'Infern Conj. 3, abrigo III", answer: 'two', catalogue: 'world-heritage-list',
        basis: { siteId: 4092, siteName: 'Rock Art of the Mediterranean Basin on the Iberian Peninsula', ref: '874-197', otherRef: '874-190' },
      },
    }]);
    mockedTakeBackPair.mockResolvedValue({ proposalId: 961, answer: 'two', partId: null, catalogue: true });
    openHistory(4804);

    expect(await screen.findByText('The catalogue, from the World Heritage list')).toBeTruthy();
    expect(screen.getByText(/two components of Rock Art of the Mediterranean Basin on the Iberian Peninsula, 874-197 and 874-190/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take back this answer' }));
    await waitFor(() => expect(mockedTakeBackPair).toHaveBeenCalledWith(4804, 961));
  });

  it('offers nothing once the answer was taken back', async () => {
    mockedLog.mockResolvedValue([TAKEN_BACK, ANSWERED]);
    openHistory(202);

    expect(await screen.findByText('Sassi di Matera (#15334): part of this place — taken back from Wikidata, asked again')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Take back/ })).toBeNull();
  });
});

describe("a curator's series answer in the history (#2126)", () => {
  const ANSWERED = {
    id: 30, action: 'series_question_answered', curator_name: 'Ada', region_name: 'Lazio', folded_id: null, folded_name: null,
    created_at: '2026-12-09T08:00:00Z',
    details: { proposalId: 7, answer: 'series', members: [{ id: 42028, name: 'Catacomb of Priscilla' }] },
  } as unknown as CurationLogEntry;
  const mockedTakeBackSeries = takeBackSeriesAnswer as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockedLog.mockReset();
    mockedTakeBackSeries.mockReset();
  });

  it('takes back the answer of its row', async () => {
    mockedLog.mockResolvedValue([ANSWERED]);
    mockedTakeBackSeries.mockResolvedValue({
      experienceId: 13534, withdrawn: 1, shapeRestored: true, });
    openHistory(13534);

    expect(await screen.findByText('A group of places: Catacomb of Priscilla')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take back this answer' }));
    await waitFor(() => expect(mockedTakeBackSeries).toHaveBeenCalledWith(13534, 30));
  });

  it('says it is asked again only where the take-back made it a question again', async () => {
    const taken = (askedAgain: boolean) => ({
      ...ANSWERED, id: 31, action: 'series_question_taken_back',
      details: { answer: 'series', withdrawn: [{ id: 42028, name: 'Catacomb of Priscilla' }], askedAgain },
    }) as unknown as CurationLogEntry;
    mockedLog.mockResolvedValue([taken(false), ANSWERED]);
    openHistory(13534);
    expect(await screen.findByText('A group of places, taken back: 1 part left it')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Take back/ })).toBeNull();
  });
});

describe("a place a curator took out of a kind, in its history (#3084)", () => {
  const KEPT_OUT = {
    id: 40, action: 'kept_out', curator_name: 'Ada', region_name: 'Berlin', folded_id: null, folded_name: null,
    created_at: '2026-12-16T08:00:00Z', kind_id: 9, kind_name: 'Squares & streets', membership_id: 7101,
    reason_code: 'not-worth-a-visit', takeable: true, details: { admission: { old: 'admitted', new: 'refused' }, note: null },
  } as unknown as CurationLogEntry;
  const PUT_BACK = {
    id: 41, action: 'admission_overridden', curator_name: 'Ada', region_name: 'Berlin', folded_id: null, folded_name: null,
    created_at: '2026-12-16T09:00:00Z', kind_id: 9, kind_name: 'Squares & streets', membership_id: 7101, reason_code: null,
    takeable: false, details: { admission: { old: 'refused', new: 'admitted' }, takesBack: 40 },
  } as unknown as CurationLogEntry;
  const mockedTakeBackKept = takeBackKeepOut as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockedLog.mockReset();
    mockedTakeBackKept.mockReset();
  });

  it('says why it was taken out, and takes it back into the kind from its row', async () => {
    mockedLog.mockResolvedValue([KEPT_OUT]);
    mockedTakeBackKept.mockResolvedValue({ admission: 'admitted', published: false });
    openHistory(1011);

    expect((await screen.findByText('The curator said:')).parentElement).toHaveTextContent('The curator said: Nothing to see');
    fireEvent.click(screen.getByRole('button', { name: 'Put it back' }));
    await waitFor(() => expect(mockedTakeBackKept).toHaveBeenCalledWith(1011, 7101, 40));
  });

  it('offers nothing once the place was put back into the kind', async () => {
    mockedLog.mockResolvedValue([PUT_BACK, { ...KEPT_OUT, takeable: false }]);
    openHistory(1011);
    await screen.findAllByText(/Squares & streets/);
    expect(screen.queryByRole('button', { name: 'Put it back' })).toBeNull();
  });

  it('offers nothing where the server says it was answered since, though the answer lies outside what this log reads', async () => {
    // An admin's put-back logged under the country: a city's curator reads the keep-out and not the answer.
    mockedLog.mockResolvedValue([{ ...KEPT_OUT, takeable: false }]);
    openHistory(1011);
    await screen.findAllByText(/Squares & streets/);
    expect(screen.queryByRole('button', { name: 'Put it back' })).toBeNull();
  });
});

describe('an edit in the history', () => {
  const edited = (id: number, details: Record<string, unknown>) => ({
    ...MERGED, id, action: 'edited', curator_name: 'Ada', details,
  }) as unknown as CurationLogEntry;

  it('puts its old values back from its row, and reads the history again', async () => {
    mockedLog.mockReset();
    mockedLog.mockResolvedValue([edited(50, { 'metadata.website': { old: null, new: 'https://pantheon.example', pinned: { before: false, after: true } } })]);
    vi.mocked(takeBackEdit).mockResolvedValue({ success: true, experienceId: 9700, stands: [] });
    openHistory();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the website' }));
    await waitFor(() => expect(takeBackEdit).toHaveBeenCalledWith(9700, 50));
    await waitFor(() => expect(mockedLog).toHaveBeenCalledTimes(2));
  });

  it('says on the opened row why an older one cannot', async () => {
    mockedLog.mockReset();
    mockedLog.mockResolvedValue([edited(50, { name: { old: 'Pantheon', new: 'The Pantheon' } })]);
    openHistory();
    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    expect(screen.getByText('This edit was made before old values could be restored. Change it back in this window.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Restore/ })).toBeNull();
  });
});
