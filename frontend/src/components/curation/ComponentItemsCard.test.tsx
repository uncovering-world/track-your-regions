/**
 * The card for a serial site's candidate component items (#1272), on a
 * stretch of the Dacian frontier: the point named Bologa has the fort of
 * Bologa 20 m off under the same name and a tower 410 m off with a name half
 * alike; the point named Buciumi has its fort 35 m off.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', () => ({ answerComponentItems: vi.fn(), suggestComponentItems: vi.fn() }));
vi.mock('../../api/admin', () => ({ findComponentItems: vi.fn() }));
const auth = vi.hoisted(() => ({ isAdmin: false }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

import { answerComponentItems, suggestComponentItems } from '../../api/curation';
import { findComponentItems } from '../../api/admin';
import { AnswerBenchContext, type AnswerRow, type AnswerStage } from '../../hooks/useReviewAnswer';
import { ComponentItemsCard } from './ComponentItemsCard';

const mockedAnswer = answerComponentItems as unknown as ReturnType<typeof vi.fn>;
const mockedSuggest = suggestComponentItems as unknown as ReturnType<typeof vi.fn>;

const BOLOGA = { recordId: 501, placeId: 7501, pointName: 'Bologa', pointRef: '1591-005', latitude: 46.8853, longitude: 22.8752, basis: 'near', proposedAt: '2026-10-09T10:00:00.000Z' };
const BUCIUMI = { recordId: 502, placeId: 7502, pointName: 'Buciumi', pointRef: '1591-006', latitude: 47.0383, longitude: 23.0581, basis: 'near', proposedAt: '2026-10-09T10:00:00.000Z' };
const GILAU = { recordId: 503, placeId: 7503, pointName: 'Gilău', pointRef: '1591-007', latitude: 46.7497, longitude: 23.3906, basis: 'part_of', proposedAt: '2026-10-09T10:00:00.000Z' };

const DACIA = {
  id: 9850, external_id: '1591', name: 'Frontiers of the Roman Empire – Dacia', kind_id: 1, kind_name: 'World Heritage Sites',
  missing_since: null, source_membership: 'present', gone: false, kind: 'component-items', proposed: null,
  component_items: [
    { ...BOLOGA, item: 'Q98501', label: 'Castrul Bologa', distanceM: 20, similarity: 1, exact: true, takenBack: false, itemLatitude: 46.8855, itemLongitude: 22.8753, registerCode: 'LMI CJ-I-s-A-07104', registerDisagrees: false, holds: [], otherSites: [], referenceCarriers: [] },
    { ...BOLOGA, item: 'Q98502', label: 'Turnul Bologa', distanceM: 410, similarity: 0.52, exact: false, takenBack: false, itemLatitude: null, itemLongitude: null, registerCode: 'LMI CJ-II-m-B-07533', registerDisagrees: true, holds: [], otherSites: [], referenceCarriers: [] },
    { ...BUCIUMI, item: 'Q98503', label: 'Castrul Buciumi', distanceM: 35, similarity: 0.61, exact: false, takenBack: false, itemLatitude: 47.0385, itemLongitude: 23.0583, holds: [], otherSites: [], referenceCarriers: [] },
    // The fort of Bologa proposed for Buciumi too, from an earlier pass.
    { ...BUCIUMI, item: 'Q98501', label: 'Castrul Bologa', distanceM: 900, similarity: 0.3, exact: false, takenBack: false, itemLatitude: null, itemLongitude: null, holds: [], otherSites: [], referenceCarriers: [] },
    // An item that holds another part of the site, as the Roman city of Köln holds Köln-Deutz (#1944).
    {
      ...GILAU, item: 'Q98504', label: 'Kastell Gilău', distanceM: 1334, similarity: 0.36, exact: false, takenBack: false,
      itemLatitude: null, itemLongitude: null, holds: [{ ref: '1591-001', name: 'Porolissum' }], otherSites: [], referenceCarriers: [],
    },
  ],
  // Every place the site is made of: the three asked about, and Porolissum, which no question names.
  site_points: [
    { placeId: 7501, name: 'Bologa', ref: '1591-005', latitude: 46.8853, longitude: 22.8752, imageUrl: null, imageCredit: null },
    {
      placeId: 7502, name: 'Buciumi', ref: '1591-006', latitude: 47.0383, longitude: 23.0581,
      imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Castrul_Buciumi.jpg',
      imageCredit: { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null },
    },
    { placeId: 7503, name: 'Gilău', ref: '1591-007', latitude: 46.7497, longitude: 23.3906, imageUrl: null, imageCredit: null },
    { placeId: 7504, name: 'Porolissum', ref: '1591-001', latitude: 47.1789, longitude: 23.1564, imageUrl: null, imageCredit: null },
  ],
} as unknown as ReviewQueueItem;

function renderCard(onDone = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ComponentItemsCard item={DACIA} onDone={onDone} />
    </QueryClientProvider>,
  );
  return onDone;
}

describe("a site's candidate component items", () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
    mockedSuggest.mockResolvedValue({ configured: false, suggestions: [] });
  });

  it("wraps a candidate's answers under it where the card is too narrow for both, so nothing leaves it (#2735)", () => {
    renderCard();
    const answers = screen.getByRole('button', { name: 'Same place: Castrul Buciumi' }).parentElement!;
    const row = answers.parentElement!;
    const body = row.firstElementChild as HTMLElement;
    expect(getComputedStyle(row).flexWrap).toBe('wrap');
    expect(getComputedStyle(answers).flexWrap).toBe('wrap');
    expect(body).toHaveTextContent('Castrul Buciumi');
    expect(getComputedStyle(body).flexBasis).toBe('16rem');
  });

  it('lists the candidates under their points with why each was found, and saves nothing until something is answered', () => {
    renderCard();

    expect(screen.getByText('3 components of this site have no Wikidata item recording their reference. For each candidate found beside one, say whether it is the same place.')).toBeTruthy();
    expect(screen.getByText('near the point, of the site’s kind · 20 m away · the same name')).toBeTruthy();
    expect(screen.getByText('near the point, of the site’s kind · 410 m away · names 52 % alike')).toBeTruthy();
    expect(screen.getByText('same name, same spot')).toBeTruthy();
    // The register code under the candidate, and a word where its kind of entry is not the site's (#1340).
    expect(screen.getByText('LMI CJ-I-s-A-07104')).toBeTruthy();
    expect(screen.getByText('LMI CJ-II-m-B-07533 · another kind of entry than the site’s other candidates')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Castrul Bologa' })[0]).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q98501');
    // No map until a candidate is picked: the room it will take, with a prompt in it (#1691).
    expect(screen.getByText('Pick a candidate below to see it beside its component on the map.')).toBeTruthy();
    expect(screen.queryByText('the site’s other places')).toBeNull();
    expect(screen.queryByRole('button', { name: 'see both on the map' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Save answers' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('reads the candidate a curator picks, by its button or a click on its row, and not the one the pointer crosses (#1691)', () => {
    renderCard();
    const row = (label: string) => screen.getByRole('button', { name: `Show ${label} on the map` });

    fireEvent.mouseEnter(row('Castrul Buciumi'));
    fireEvent.focus(row('Castrul Buciumi'));
    expect(screen.queryByText('the site’s other places')).toBeNull();

    fireEvent.click(row('Castrul Buciumi'));
    expect(screen.getAllByText('Castrul Buciumi').length).toBeGreaterThan(1);
    expect(row('Castrul Buciumi')).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByText('The candidate’s position is not read yet')).toBeNull();

    // The pointer moving over another row on its way to the map leaves the picked pair where it is.
    fireEvent.mouseEnter(row('Turnul Bologa'));
    expect(screen.queryByText('The candidate’s position is not read yet')).toBeNull();

    // A click on the row itself, away from its button, picks it too.
    fireEvent.click(screen.getByText('near the point, of the site’s kind · 410 m away · names 52 % alike'));
    expect(screen.getByText('The candidate’s position is not read yet')).toBeTruthy();
    expect(row('Castrul Buciumi')).not.toHaveAttribute('aria-current');
  });

  it("draws a component's own picture on its part-card, with the photographer under it (#1342)", () => {
    renderCard();
    const pictures = document.querySelectorAll('img');
    expect(pictures).toHaveLength(1);
    expect(pictures[0].getAttribute('src')).toContain('Castrul_Buciumi.jpg');
    // A dense row: the credit is the © on the thumbnail, which opens enlarged (ADR-0182).
    expect(screen.getByRole('button', { name: /^Picture credit: © A photographer/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /enlarge the picture$/ })).toBeTruthy();
  });

  it("counts and sends only its own site's answers when it is drawn for another site (#1397)", async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 9851, accepted: 1, refused: 0, pictured: 0 });
    const client = new QueryClient();
    const MANDELA = {
      ...DACIA, id: 9851, external_id: '1676', name: 'Nelson Mandela Legacy Sites',
      component_items: [{ ...BOLOGA, recordId: 601, placeId: 7601, pointName: 'Liliesleaf', pointRef: '1676-007', item: 'Q6547813', label: 'Liliesleaf Farm', distanceM: 71, similarity: 1, exact: false, takenBack: false, itemLatitude: null, itemLongitude: null, holds: [], otherSites: [], referenceCarriers: [] }],
    } as unknown as ReviewQueueItem;
    const { rerender } = render(
      <QueryClientProvider client={client}><ComponentItemsCard item={DACIA} onDone={vi.fn()} /></QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Same place: Castrul Buciumi' }));
    expect(screen.getByRole('button', { name: 'Save 1 answer' })).toBeTruthy();

    rerender(<QueryClientProvider client={client}><ComponentItemsCard item={MANDELA} onDone={vi.fn()} /></QueryClientProvider>);
    expect((screen.getByRole('button', { name: 'Save answers' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Same place: Liliesleaf Farm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9851, [{ recordId: 601, item: 'Q6547813', answer: 'accepted' }]));
  });

  it('warns under a candidate that holds another part of the site, and under no other', () => {
    renderCard();
    expect(screen.getAllByText(/holds another part of this site/)).toHaveLength(1);
    expect(screen.getByText('This item holds another part of this site, Porolissum (1591-001). It may name more than this component.'))
      .toBeInTheDocument();
  });

  it('leaves an exact match that holds another part of the site out of the one-button confirmation (#1944)', () => {
    const [fort, ...rest] = DACIA.component_items!;
    const held = { ...DACIA, component_items: [{ ...fort, holds: [{ ref: '1591-001', name: 'Porolissum' }], otherSites: [] }, ...rest] } as ReviewQueueItem;
    render(<QueryClientProvider client={new QueryClient()}><ComponentItemsCard item={held} onDone={vi.fn()} /></QueryClientProvider>);
    expect(screen.queryByRole('button', { name: 'Confirm the exact match' })).toBeNull();
    // Still answered on its own row, after its warning.
    expect(screen.getAllByRole('button', { name: 'Same place: Castrul Bologa' })[0]).toBeInTheDocument();
  });

  it('warns under an exact match Wikidata places in another site, and leaves it out of the one-button confirmation (#1944)', () => {
    const [fort, ...rest] = DACIA.component_items!;
    const crac = { item: 'Q15604681', name: 'Crac des Chevaliers and Qal’at Salah El-Din' };
    const elsewhere = { ...DACIA, component_items: [{ ...fort, otherSites: [crac] }, ...rest] } as ReviewQueueItem;
    render(<QueryClientProvider client={new QueryClient()}><ComponentItemsCard item={elsewhere} onDone={vi.fn()} /></QueryClientProvider>);
    expect(screen.getByText(/Wikidata says this item is part of another World Heritage site/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: crac.name })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q15604681');
    expect(screen.queryByRole('button', { name: 'Confirm the exact match' })).toBeNull();
    // Still answered on its own row, after its warning.
    expect(screen.getAllByRole('button', { name: 'Same place: Castrul Bologa' })[0]).toBeInTheDocument();
  });

  it("warns under an exact match whose component's reference another item carries too, and leaves it out of the one-button confirmation (#1944)", () => {
    const [fort, ...rest] = DACIA.component_items!;
    const carriers = [{ item: 'Q18813285', label: 'Laurium' }, { item: 'Q98599', label: 'Q98599' }];
    const claimed = { ...DACIA, component_items: [{ ...fort, referenceCarriers: carriers }, ...rest] } as ReviewQueueItem;
    render(<QueryClientProvider client={new QueryClient()}><ComponentItemsCard item={claimed} onDone={vi.fn()} /></QueryClientProvider>);
    expect(screen.getByText(/Wikidata gives this component’s reference, 1591-005, to other items/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Laurium (Q18813285)' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q18813285');
    // An item the subset holds no label of is named by its id alone.
    expect(screen.getByRole('link', { name: 'Q98599' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm the exact match' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Same place: Castrul Bologa' })[0]).toBeInTheDocument();
  });

  it('confirms every exact match at once and says what landed', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 9850, accepted: 1, refused: 0, pictured: 1 });
    const onDone = renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm the exact match' }));
    const [fortForBologa, fortForBuciumi] = screen.getAllByRole('button', { name: 'Same place: Castrul Bologa' });
    expect(fortForBologa.getAttribute('aria-pressed')).toBe('true');
    expect(fortForBuciumi.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9850, [{ recordId: 501, item: 'Q98501', answer: 'accepted' }]));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      'Frontiers of the Roman Empire – Dacia: 1 item confirmed (1 with a picture)',
    ));
  });

  it('keeps one confirmation per point and one per item, and sends a turn-down beside it', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 9850, accepted: 1, refused: 1, pictured: 0 });
    const onDone = renderCard();

    const [fortForBologa, fortForBuciumi] = screen.getAllByRole('button', { name: 'Same place: Castrul Bologa' });
    fireEvent.click(fortForBologa);
    // The same fort confirmed for Buciumi takes the confirmation off Bologa's: an item is one component.
    fireEvent.click(fortForBuciumi);
    expect(fortForBologa.getAttribute('aria-pressed')).toBe('false');
    expect(fortForBuciumi.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(fortForBologa);
    // The tower confirmed takes the confirmation off the fort: a component is one item.
    fireEvent.click(screen.getByRole('button', { name: 'Same place: Turnul Bologa' }));
    expect(fortForBologa.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Not it: Castrul Buciumi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 answers' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9850, [
      { recordId: 501, item: 'Q98502', answer: 'accepted' }, { recordId: 502, item: 'Q98503', answer: 'refused' },
    ]));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      'Frontiers of the Roman Empire – Dacia: 1 item confirmed, 1 candidate turned down',
    ));
  });

  it('works on the save pressed at once, and holds the one-button confirmations until it lands (#2718)', async () => {
    let land: (value: unknown) => void = () => {};
    mockedAnswer.mockReturnValue(new Promise(resolve => { land = resolve; }));
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Same place: Castrul Buciumi' }));
    const save = screen.getByRole('button', { name: 'Save 1 answer' });
    fireEvent.click(save);
    expect(save.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'Confirm the exact match' })).toBeDisabled();
    land({ experienceId: 9850, accepted: 1, refused: 0, pictured: 0 });
    await waitFor(() => expect(save.getAttribute('aria-busy')).toBeNull());
  });

  it('says on the card why the answers were not saved, and tells nothing as done (#2718)', async () => {
    mockedAnswer.mockRejectedValue(new Error('This candidate was answered already.'));
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Same place: Castrul Buciumi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Not saved. This candidate was answered already.');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('steps the card aside on the review page only once every candidate is answered (#2718)', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 9850, accepted: 0, refused: 5, pictured: 0 });
    const stepAside = vi.fn((row: AnswerRow, said: string) => ({ id: 1, row, said, saved: false, savedMark: null }));
    const stage: AnswerStage = {
      stepAside, saved: vi.fn(), refused: vi.fn(), refusalFor: () => null, clearRefusal: vi.fn(),
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AnswerBenchContext.Provider value={{ row: { key: 'component-items:9850', id: 9850, name: DACIA.name }, stage }}>
          <ComponentItemsCard item={DACIA} onDone={vi.fn()} />
        </AnswerBenchContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Not it: Castrul Buciumi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledTimes(1));
    expect(stepAside).not.toHaveBeenCalled();

    // The card stays standing, its button working until the queue is read again.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save 1 answer' })).not.toHaveAttribute('aria-busy'));
    for (const button of screen.getAllByRole('button', { name: /^Not it: / })) {
      if (button.getAttribute('aria-pressed') !== 'true') fireEvent.click(button);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save 5 answers' }));
    await waitFor(() => expect(stepAside).toHaveBeenCalledWith(expect.objectContaining({ id: 9850 }), 'Saved'));
  });
});

describe("searching one site's components again (#1429)", () => {
  beforeEach(() => {
    vi.mocked(findComponentItems).mockReset().mockResolvedValue({ started: true, message: 'Searching.' });
    mockedSuggest.mockResolvedValue({ configured: false, suggestions: [] });
  });

  it("offers an admin the search narrowed to this site, and says it is running", async () => {
    auth.isAdmin = true;
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Search this site again' }));

    await waitFor(() => expect(findComponentItems).toHaveBeenCalledWith(1, { experienceId: 9850 }));
    expect(await screen.findByText(/Searching this site's components/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search this site again' })).toBeDisabled();
  });

  it('says why the search did not start, and lets it be asked again', async () => {
    auth.isAdmin = true;
    vi.mocked(findComponentItems).mockRejectedValue(new Error('A pass of this source is already running.'));
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Search this site again' }));

    expect(await screen.findByText('A pass of this source is already running.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search this site again' })).toBeEnabled();
    // A search is not an answer: the card's own answers are not held by it.
    expect(screen.queryByText(/Not saved/)).toBeNull();
  });

  it('offers it to no one the whole pass is not offered to', () => {
    auth.isAdmin = false;
    renderCard();
    expect(screen.queryByRole('button', { name: 'Search this site again' })).toBeNull();
  });
});

describe("Jev's judgement on the card (#1272)", () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [
        { recordId: 501, item: 'Q98501', judgement: 'same', confidence: 0.93 },
        { recordId: 501, item: 'Q98502', judgement: 'other', confidence: 0.81 },
        // A margin of 42 points between its two options: a near coin toss, said as leaning.
        { recordId: 502, item: 'Q98503', judgement: 'same', confidence: 0.42 },
      ],
    });
  });

  it('says what Jev makes of each candidate at its level, with no figure, and chooses nothing for the curator', async () => {
    renderCard();

    expect(await screen.findByText('Jev is sure: the same place')).toBeTruthy();
    expect(screen.getByText('Jev is sure: another place')).toBeTruthy();
    expect(screen.getByText('Jev leans to the same place')).toBeTruthy();
    expect(screen.queryByText(/· \d+ %/)).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Same place:/ }).every(b => b.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect((screen.getByRole('button', { name: 'Save answers' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('confirms at one press only the candidates Jev calls the same place and is very sure of', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 9850, accepted: 1, refused: 0, pictured: 0 });
    renderCard();

    // Buciumi's fort at 42 % is only leaning; the tower is another place.
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm 1 candidate Jev is very sure of' }));
    const [fortForBologa] = screen.getAllByRole('button', { name: 'Same place: Castrul Bologa' });
    expect(fortForBologa.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Same place: Castrul Buciumi' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9850, [{ recordId: 501, item: 'Q98501', answer: 'accepted' }]));
  });

  it('offers no one-button confirmation for a candidate Jev is sure of below the very-sure bar', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [{ recordId: 502, item: 'Q98503', judgement: 'same', confidence: 0.6 }],
    });
    renderCard();

    expect(await screen.findByText('Jev is sure: the same place')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Jev is very sure of/ })).toBeNull();
  });
});

describe("Jev against the card's own evidence (#2188)", () => {
  // Gilău's fort as Prašuma Janj's item was: it states it is part of the site, under the component's own name.
  const STATED = {
    ...DACIA,
    component_items: (DACIA.component_items ?? []).map(candidate =>
      candidate.item === 'Q98504' ? { ...candidate, label: 'Gilău', similarity: 1 } : candidate),
  } as ReviewQueueItem;
  const renderStated = () => render(
    <QueryClientProvider client={new QueryClient()}>
      <ComponentItemsCard item={STATED} onDone={vi.fn()} />
    </QueryClientProvider>,
  );

  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
  });

  it('says Jev disagrees with the evidence where it calls a stated part of the same name another place', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [
        { recordId: 503, item: 'Q98504', judgement: 'other', confidence: 0.22 },
        // The same reading of a candidate found only near the point is Jev's to give.
        { recordId: 502, item: 'Q98503', judgement: 'other', confidence: 0.7 },
      ],
    });
    renderStated();

    expect(await screen.findByText("Jev disagrees with the card's evidence")).toBeTruthy();
    expect(screen.getByText('Jev is sure: another place')).toBeTruthy();
    expect(screen.queryByText('Jev leans to another place')).toBeNull();
  });

  // Where a reading holds no view, or agrees, the card says it as the suggestion and never that Jev disagrees.
  it.each([
    ['Jev does not know', 'other', 0],
    ['Jev cannot tell from these facts', 'unsure', 0.8],
    ['Jev is sure: the same place', 'same', 0.75],
  ] as const)('says "%s" for a reading of %s at %s, not that Jev disagrees', async (words, judgement, confidence) => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [{ recordId: 503, item: 'Q98504', judgement, confidence }],
    });
    renderStated();

    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByText("Jev disagrees with the card's evidence")).toBeNull();
  });

  it('says Jev disagrees where it calls a stated part of the same name a wider place holding the component (#1944)', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [{ recordId: 503, item: 'Q98504', judgement: 'contains', confidence: 0.6 }],
    });
    renderStated();

    expect(await screen.findByText("Jev disagrees with the card's evidence")).toBeTruthy();
  });
});

describe('candidates that compete for a point or an item (#1272)', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
  });

  it('are left out of the one-button confirmation, which counts only what it can keep', async () => {
    // Jev is sure of Gilău's fort (35) and of both candidates for Buciumi
    // (33, 34): those two compete for the point, so only Gilău's fort is
    // offered, and the button is done once it is confirmed.
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [
        { recordId: 503, item: 'Q98504', judgement: 'same', confidence: 0.95 },
        { recordId: 502, item: 'Q98503', judgement: 'same', confidence: 0.92 },
        { recordId: 502, item: 'Q98501', judgement: 'same', confidence: 0.95 },
      ],
    });
    mockedAnswer.mockResolvedValue({ experienceId: 9850, accepted: 1, refused: 0, pictured: 0 });
    // Gilău's fort as one that holds no other part: one that does is no button's (#1944).
    const unheld = { ...DACIA, component_items: DACIA.component_items!.map(c => ({ ...c, holds: [], otherSites: [] })) } as ReviewQueueItem;
    render(<QueryClientProvider client={new QueryClient()}><ComponentItemsCard item={unheld} onDone={vi.fn()} /></QueryClientProvider>);

    const button = await screen.findByRole('button', { name: 'Confirm 1 candidate Jev is very sure of' });
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Same place: Kastell Gilău' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Same place: Castrul Buciumi' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getAllByRole('button', { name: 'Same place: Castrul Bologa' })
      .every(b => b.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the two one-button confirmations together (#1272)', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
  });

  it('leave out a candidate that competes with one the other button would take, so neither undoes the other', async () => {
    // The fort of Bologa is the exact match for its point; Jev is sure of the
    // tower for the same point instead. Each would be uncontested on its own.
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [{ recordId: 501, item: 'Q98502', judgement: 'same', confidence: 0.91 }],
    });
    renderCard();

    expect(await screen.findByText('Jev is sure: the same place')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Jev is very sure of/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Confirm the exact match/ })).toBeNull();
  });
});

describe('a candidate a curator confirmed and took back (#1336)', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
  });

  it('is marked, is left out of both one-button confirmations, and can still be confirmed by hand', async () => {
    // The fort of Bologa is the exact match for its point and Jev is sure of
    // it, and a curator took its confirmation back: the hasty batch that
    // confirmed it must not confirm it again, so neither button offers it.
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [{ recordId: 501, item: 'Q98501', judgement: 'same', confidence: 0.97 }],
    });
    const takenBack = {
      ...DACIA,
      component_items: (DACIA.component_items ?? []).map(candidate =>
        candidate.recordId === 501 && candidate.item === 'Q98501' ? { ...candidate, takenBack: true } : candidate),
    } as ReviewQueueItem;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ComponentItemsCard item={takenBack} onDone={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('taken back')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Confirm the exact match/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Jev is very sure of/ })).toBeNull();
    const [fortForBologa] = screen.getAllByRole('button', { name: 'Same place: Castrul Bologa' });
    fireEvent.click(fortForBologa);
    expect(fortForBologa.getAttribute('aria-pressed')).toBe('true');
  });
});
