/**
 * Tests for a refusal of a place in two kinds (#1264), and of one under every
 * bar of the world tier (#2650).
 *
 * The Capitoline Museums with no kind offering them: the Archaeology rule and
 * the Places of worship rule have refused them, and Art Museums has too, so the
 * refusals decide whether the place stays at all (#1838). One place, so one
 * header; two refusals, each answered under its own kind's membership. Kept out
 * of one kind while still an art museum on every map, the kept-out card says
 * where readers still see the place.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  setExperienceAdmission: vi.fn(),
}));
vi.mock('../../api/admissionFigures', () => ({ fetchAdmissionFigures: vi.fn() }));

import { setExperienceAdmission } from '../../api/curation';
import { fetchAdmissionFigures, type AdmissionFigures } from '../../api/admissionFigures';
import { KeptOutCard, RefusedCard } from './RefusedCards';
import { AnswerBenchContext, type AnswerRow } from '../../hooks/useReviewAnswer';

const mockedAdmission = vi.mocked(setExperienceAdmission);
const mockedFigures = vi.mocked(fetchAdmissionFigures);

beforeEach(() => {
  mockedAdmission.mockReset().mockResolvedValue({} as Awaited<ReturnType<typeof setExperienceAdmission>>);
});

function refusal(over: Partial<ReviewQueueItem>): ReviewQueueItem {
  return {
    id: 6214, external_id: 'Q207694', name: 'Capitoline Museums', kind_id: 5, kind_name: 'Archaeology', kind_type: null,
    missing_since: null, source_membership: 'present', gone: false,
    kind: 'refused', proposed: null,
    ...over,
  };
}

const ITEMS = [
  refusal({ membership_id: 21, admission_why: { code: 'not-this-kind', evidence: { label: 'Roman bath' } } }),
  refusal({ membership_id: 22, kind_id: 4, kind_name: 'Places of worship', kind_type: null, admission_why: { code: 'not-this-kind', evidence: { label: 'bell tower' } } }),
];

function renderCard(items: ReviewQueueItem[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RefusedCard items={items} onDone={() => {}} />
    </QueryClientProvider>,
  );
}

function sectionOf(heading: string): HTMLElement {
  return screen.getByText(heading).parentElement!;
}

describe('a place two kinds\' rules refused', () => {
  it('is drawn once, with a section per kind and no "readers still see it" line', () => {
    // An open refusal is asked only where no other kind offers the place
    // (#1838), so there is nowhere else readers see it; the kept-out list
    // carries that line.
    renderCard(ITEMS);

    expect(screen.getAllByText('Capitoline Museums')).toHaveLength(1);
    expect(sectionOf('Archaeology’s rule turned it down')).toBeInTheDocument();
    expect(sectionOf('Places of worship’s rule turned it down')).toBeInTheDocument();
    expect(screen.queryByText(/Readers still see this place/)).toBeNull();
  });

  it('answers each refusal under its own kind\'s membership', async () => {
    renderCard(ITEMS);

    fireEvent.click(within(sectionOf('Places of worship’s rule turned it down'))
      .getByRole('button', { name: 'Keep out' }));

    await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(6214, { decision: 'confirm', membershipId: 22 }));
  });

  it('puts one back with the reason picked, remembered by default (#863)', async () => {
    renderCard(ITEMS);
    const section = sectionOf('Archaeology’s rule turned it down');
    // Remembering belongs to a put-back, so it shows once that answer is chosen.
    expect(within(section).queryByLabelText('Remember a put-back on later runs')).toBeNull();

    fireEvent.click(within(section).getByRole('button', { name: 'Put back' }));
    const lines = within(screen.getByRole('menu')).getAllByRole('menuitem').map(line => line.textContent);
    expect(lines).toEqual(['The rule missed it', 'Other…']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'The rule missed it' }));
    // The pick only chooses (#2673).
    expect(mockedAdmission).not.toHaveBeenCalled();
    expect(within(section).getByLabelText('Remember a put-back on later runs')).toBeChecked();

    fireEvent.click(within(section).getByRole('button', { name: 'Put back: the rule missed it' }));
    await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(6214, {
      decision: 'override', reasonCode: 'missing-from-rule', membershipId: 21, remember: true,
    }));
  });

  it('puts one back for another reason with the words typed under Other', async () => {
    renderCard(ITEMS);

    fireEvent.click(within(sectionOf('Archaeology’s rule turned it down')).getByRole('button', { name: 'Put back' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Other…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('A few words'), { target: { value: 'the forum lies under it' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(mockedAdmission).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Put back: another reason' }));

    await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(6214, {
      decision: 'override', reasonCode: 'other', note: 'the forum lies under it', membershipId: 21, remember: true,
    }));
  });

  it('sends the note beside the words typed under Other, rather than one of them (#3112)', async () => {
    renderCard(ITEMS);

    fireEvent.change(screen.getAllByLabelText('Note (optional)')[0], { target: { value: 'Calle Plaza, 2024' } });
    fireEvent.click(within(sectionOf('Archaeology’s rule turned it down')).getByRole('button', { name: 'Put back' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Other…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('A few words'), { target: { value: 'the forum lies under it' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Put back: another reason' }));

    await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(6214, expect.objectContaining({
      decision: 'override', reasonCode: 'other', note: 'the forum lies under it — Calle Plaza, 2024',
    })));
  });

  it('draws a refusal of the whole place as before, with no heading and no other kind', () => {
    renderCard([refusal({ membership_id: 21, admission_why: { code: 'not-this-kind', evidence: { label: 'Roman bath' } }, seen_in: [] })]);

    expect(screen.queryByText(/rule turned it down/)).toBeNull();
    expect(screen.queryByText(/Readers still see this place/)).toBeNull();
  });
});

describe('a refusal a curator kept out', () => {
  it('says where readers still see the place', () => {
    // Kept out of Archaeology, still an art museum on every map.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <KeptOutCard item={refusal({ membership_id: 21, admission_why: { code: 'not-this-kind', evidence: { label: 'Roman bath' } }, seen_in: ['Art Museums'] })} onDone={() => {}} />
      </QueryClientProvider>,
    );

    expect(screen.getByText('Readers still see this place under Art Museums. This keeps it out of Archaeology alone.'))
      .toBeInTheDocument();
  });

  it('is put back with the reason picked (#863)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <KeptOutCard item={refusal({ membership_id: 21, admission_why: { code: 'curator', evidence: {} }, answer_reason_code: 'not-this-kind' })} onDone={() => {}} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Put back' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'The rule missed it' }));
    // The pick only chooses (#2673).
    expect(mockedAdmission).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Put back: the rule missed it' }));

    await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(6214, {
      decision: 'override', reasonCode: 'missing-from-rule', membershipId: 21,
    }));
  });

  it("says what the system recorded about the answer apart from the curator's words (#2195)", () => {
    // A script released the unread batch answer's pin and recorded how (ADR-0096):
    // the system's sentence, never put in the curator's quotes.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <KeptOutCard
          item={refusal({
            membership_id: 21, admission_why: { code: 'not-this-kind', evidence: { label: 'Roman bath' } }, answered_at: '2026-10-12T10:00:00Z',
            answer_note: null, answer_system_note: 'released when the batch answer of 14 September 2026 was read',
          })}
          onDone={() => {}}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Kept out on .*\. Recorded by the system: released when the batch answer of 14 September 2026 was read/))
      .toBeInTheDocument();
    expect(screen.queryByText(/“/)).not.toBeInTheDocument();
  });
});

/**
 * Aqua Claudia, refused by Archaeology under every bar of run 1055's world
 * tier (#2650): the claim, the question, its answers, and the claim opened
 * into the rule's tests (#2179), each against its line and the kind's
 * best-known place on dev. The item is the fixture's own, not the aqueduct's.
 */
describe('a refusal under every bar of the world tier', () => {
  const AQUA: AdmissionFigures = {
    decision: { admitted: false, tier: 'world', reason: 'below-world-bars' },
    world: {
      tests: [
        { signal: 'editions', value: 24, line: 34, passed: false, best: { value: 159, name: 'Louvre Museum' } },
        { signal: 'readers', value: 45_185, line: 147_700, passed: false, best: { value: 4_687_201, name: 'Archaeological Site of Troy' } },
      ],
      named: { guide: false, guides: 0, atlas: null, atlasUrl: null, heritage: false, readersLine: 24_927, passed: false },
      year: '2025-11 to 2026-10',
    },
    nearby: { read: 'unread', radiusKm: null, best: null, neighbours: null, tooFew: null, along: false, minimums: [], tests: [] },
    languages: [],
  };
  const aqua = () => refusal({
    id: 7702, external_id: 'Q9870001', name: 'Aqua Claudia', membership_id: 31,
    admission_why: { code: 'below-world-bars', evidence: { editions: 24, readers: 45_185, guide: false, atlas: false, heritage: false } },
  });

  beforeEach(() => mockedFigures.mockReset().mockResolvedValue(AQUA));

  it('says why it is out in its table, and answers under it, current first (#2703)', async () => {
    renderCard([aqua()]);

    const why = screen.getByText('Why it is out').closest('tr') as HTMLElement;
    expect(within(why).getByText('Under every bar of the world tier')).toBeInTheDocument();
    expect(within(why).getByText('the kind’s rule')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Should Aqua Claudia be in/ })).toBeNull();
    const keep = screen.getByRole('button', { name: 'Keep out' });
    expect(why.compareDocumentPosition(keep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(keep.compareDocumentPosition(screen.getByRole('button', { name: 'Put back' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mockedFigures).toHaveBeenCalledWith(31);
  });

  it('opens why it is out into the rule\'s tests, each short of its line', async () => {
    renderCard([aqua()]);

    const why = screen.getByText('Why it is out').closest('tr') as HTMLElement;
    expect(await within(why).findByRole('button', { name: 'Hide the rule’s tests' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(why).getByText('Under every bar of the world tier')).toBeInTheDocument();
    expect(within(why).getByText('Wikipedia languages: 24, line 34. The best known of the kind, Louvre Museum, has 159.')).toBeInTheDocument();
    expect(within(why).getByText(
      'Readers a year: 45,185, line 147,700. The best known of the kind, Archaeological Site of Troy, has 4,687,201.',
    )).toBeInTheDocument();
    expect(within(why).getByText('at least 24,927')).toBeInTheDocument();
    expect(within(why).getByText('Fame nearby: not read for this place')).toBeInTheDocument();
  });

  it('opens a refusal of the surroundings tier into its tests too', async () => {
    mockedFigures.mockResolvedValue({ ...AQUA, world: null, nearby: {
      read: 'read', radiusKm: 150, best: 10, neighbours: 412, tooFew: null, along: false, minimums: [],
      tests: [{ signal: 'editions', value: 24, median: 61, line: 61, passed: false, best: null, bestUnrecorded: true }],
    } });
    renderCard([{ ...aqua(), admission_why: { code: 'below-surroundings-cut', evidence: { editions: 24 } } }]);

    expect(await screen.findByText('Fame nearby, against the 10 best places within 150 km')).toBeInTheDocument();
    expect(mockedFigures).toHaveBeenCalledWith(31);
  });

  it('asks no figures for a refusal for what the place is', () => {
    renderCard([{ ...aqua(), admission_why: { code: 'not-this-kind', evidence: { label: 'lighthouse' } } }]);

    expect(mockedFigures).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /the rule’s tests/ })).toBeNull();
  });

  it('puts it back as worth a visit, and says a remembered put-back asks again only on a new reason or mark', async () => {
    renderCard([aqua()]);

    fireEvent.click(screen.getByRole('button', { name: 'Put back' }));
    expect(screen.getByText('Why put it back?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Worth a visit, though its figures are low' }));
    expect(mockedAdmission).not.toHaveBeenCalled();
    expect(screen.getByText(
      'Later runs keep it in Archaeology. They ask you again only for another reason, or if a guide or a list starts or stops naming it.',
    )).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Put back: worth a visit, though its figures are low' }));
    await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(7702, {
      decision: 'override', reasonCode: 'missing-from-rule', membershipId: 31, remember: true,
    }));
  });

  it('offers the same put-back words on the kept-out card, where the same tests open', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <KeptOutCard item={{ ...aqua(), answered_at: '2026-11-12T10:00:00Z' }} onDone={() => {}} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('button', { name: 'Hide the rule’s tests' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Put back' }));
    expect(screen.getByText('Why put it back?')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Worth a visit, though its figures are low' })).toBeInTheDocument();
  });
});

/**
 * The answer shows at once that it was taken (#2718): the pressed button works, the
 * card's other answers wait, and a refusal comes back as one line on the card.
 */
describe('an answer to a refusal, while it is sent', () => {
  const capitoline = () => refusal({ membership_id: 21, admission_why: { code: 'not-this-kind', evidence: { label: 'Roman bath' } } });

  function fakeStage() {
    return {
      stepAside: vi.fn((row: AnswerRow, said: string) => ({ id: 1, row, said, saved: false, savedMark: null })),
      saved: vi.fn(), refused: vi.fn(),
      refusalFor: vi.fn(() => null), clearRefusal: vi.fn(),
    };
  }

  function onBench(items: ReviewQueueItem[], stage: ReturnType<typeof fakeStage>) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <AnswerBenchContext.Provider value={{ row: { key: 'refused:6214', id: 6214, name: 'Capitoline Museums' }, stage }}>
          <RefusedCard items={items} onDone={() => {}} />
        </AnswerBenchContext.Provider>
      </QueryClientProvider>,
    );
  }

  it('marks the pressed answer as working and holds the other', async () => {
    mockedAdmission.mockImplementation(() => new Promise(() => {}));
    renderCard([capitoline()]);

    const keep = screen.getByRole('button', { name: 'Keep out' });
    fireEvent.click(keep);

    await waitFor(() => expect(keep).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('button', { name: 'Put back' })).toBeDisabled();
  });

  it('says on the card why an answer was not saved, and tells the page nothing', async () => {
    mockedAdmission.mockRejectedValue(new Error('This place has changed since the card was drawn.'));
    const onDone = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <RefusedCard items={[capitoline()]} onDone={onDone} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Keep out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This place has changed since the card was drawn.');
    expect(screen.getByRole('button', { name: 'Keep out' })).toBeEnabled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('steps a one-kind card aside under the answer given', async () => {
    mockedAdmission.mockImplementation(() => new Promise(() => {}));
    const stage = fakeStage();
    onBench([capitoline()], stage);

    fireEvent.click(screen.getByRole('button', { name: 'Keep out' }));

    await waitFor(() => expect(stage.stepAside).toHaveBeenCalledWith(expect.objectContaining({ id: 6214 }), 'Kept out'));
  });

  it('keeps a card of two kinds standing, since the other kind is still asked', async () => {
    mockedAdmission.mockImplementation(() => new Promise(() => {}));
    const stage = fakeStage();
    onBench(ITEMS, stage);

    const keep = within(sectionOf('Archaeology’s rule turned it down')).getByRole('button', { name: 'Keep out' });
    fireEvent.click(keep);

    await waitFor(() => expect(keep).toHaveAttribute('aria-busy', 'true'));
    expect(stage.stepAside).not.toHaveBeenCalled();
  });

  it('marks the kept-out card\'s put-back as working, and holds its reason', async () => {
    mockedAdmission.mockImplementation(() => new Promise(() => {}));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <KeptOutCard item={{ ...capitoline(), answered_at: '2026-11-12T10:00:00Z' }} onDone={() => {}} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Put back' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'The rule missed it' }));
    const record = screen.getByRole('button', { name: 'Put back: the rule missed it' });
    fireEvent.click(record);

    await waitFor(() => expect(record).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('button', { name: /Change the reason/ })).toBeDisabled();
  });

  it('says on the kept-out card why a put-back was not saved', async () => {
    mockedAdmission.mockRejectedValue(new Error('This place has changed since the card was drawn.'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <KeptOutCard item={{ ...capitoline(), answered_at: '2026-11-12T10:00:00Z' }} onDone={() => {}} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Put back' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'The rule missed it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Put back: the rule missed it' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This place has changed since the card was drawn.');
  });
});
