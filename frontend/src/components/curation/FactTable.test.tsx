/**
 * Tests for what a curator is asked to decide, laid out as a table of facts.
 *
 * The thing worth pinning is what the card *says* and where: the fact's name anchors the
 * row and carries its definition; the kind of change is on the row and counted above the
 * rows; a value looks the way readers see it; the sentence under a value is one line
 * about this change; an answer applies to a field, never to a key inside one; and a part
 * of the object is a group of its own with a way to open it (#570).
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// The label a stacked row names its values by, marked so a case can tell it from any other text.
vi.mock('./stackedRows', async original => ({
  ...await original<typeof import('./stackedRows')>(),
  StackLabel: ({ children }: { children: string }) => <span data-testid="stack-label">{children}</span>,
}));

import { FactTable, ProposalSummary } from './FactTable';
import { partGroups, rowsFor, type FactGroup } from './factRows';
import type { HeldPart } from '../../api/reviewQueue';
import type { ChangeContext, ProposedField } from './fieldMeaning';

/** Bamiyan's held card: a stay readers already see the badge of, the criteria and a credit arriving, an article replaced. */
const BAMIYAN = [
  { field: 'heritage.danger', old: null, new: [{ from: { year: 2003, month: null, day: null }, ended: false, until: null }] },
  { field: 'heritage.criteria', old: null, new: ['(i)', '(ii)', '(iii)', '(iv)'] },
  {
    field: 'metadata.imageCredit',
    old: null,
    new: { author: 'Graciela Gonzalez Brigas', license: '© UNESCO', detailsUrl: 'https://whc.unesco.org/en/list/208' },
  },
  {
    field: 'metadata.wikipediaUrl',
    old: 'https://en.wikipedia.org/wiki/Buddhas_of_Bamiyan',
    new: 'https://en.wikipedia.org/wiki/Bamyan_Valley',
  },
];
const BAMIYAN_CONTEXT: ChangeContext = { proposed: BAMIYAN, inDanger: true, dangerSince: 2003 };
const HELD_LABELS = { before: 'readers see', after: 'the run proposes' };

function objectGroup(proposed: ProposedField[], context: ChangeContext): FactGroup[] {
  return [{ subject: { kind: 'object', label: 'Bamiyan Valley' }, rows: rowsFor(proposed, context) }];
}

describe('FactTable', () => {
  it('lays a proposal out as one row per fact, with both values in their own columns', () => {
    render(<FactTable groups={objectGroup(BAMIYAN, BAMIYAN_CONTEXT)} labels={HELD_LABELS} />);

    expect(screen.getByRole('columnheader', { name: 'readers see' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'the run proposes' })).toBeInTheDocument();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    expect(rows.map(r => within(r).getByRole('rowheader').textContent)).toEqual([
      'Danger List staysnew', 'inscription criterianew', 'picture creditnew', 'Wikipediachanged',
    ]);
  });

  it('keeps the definition on the term, reachable by keyboard', () => {
    render(<FactTable groups={objectGroup(BAMIYAN, BAMIYAN_CONTEXT)} labels={HELD_LABELS} />);
    const term = screen.getByLabelText('Danger List stays — what this fact is');
    expect(term).toHaveAttribute('tabindex', '0');
    expect(screen.queryByRole('button', { name: /what .* is/ })).not.toBeInTheDocument();
  });

  it('shows a value the way readers see it, with a dash for nothing', () => {
    render(<FactTable groups={objectGroup(BAMIYAN, BAMIYAN_CONTEXT)} labels={HELD_LABELS} />);
    const [danger, criteria] = screen.getAllByRole('row').slice(1);
    // The badge is the badge, with its year; before it there was no stay.
    expect(within(danger).getByText('In Danger since 2003')).toBeInTheDocument();
    expect(within(danger).getByText('None')).toBeInTheDocument();
    // A fact arriving has a dash where readers see nothing, and chips for the criteria.
    expect(within(criteria).getByText('—')).toBeInTheDocument();
    expect(within(criteria).getByText('Outstanding of its type')).toBeInTheDocument();
    expect(criteria).not.toHaveTextContent(/\([ivx]+\)/);
    expect(screen.queryByText(/false/)).not.toBeInTheDocument();
  });

  it('puts one sentence about this change under the proposed value, with no arrow before it', () => {
    render(<FactTable groups={objectGroup(BAMIYAN, BAMIYAN_CONTEXT)} labels={HELD_LABELS} />);
    const [danger, , credit] = screen.getAllByRole('row').slice(1);
    expect(within(danger).getByText(/Readers already see the In Danger badge/)).toHaveTextContent(/^Readers/);
    expect(within(credit).getByText('Readers see the picture uncredited today.')).toBeInTheDocument();
  });

  it('compares text a person wrote word by word, across the two columns', () => {
    const proposed = [{ field: 'description', old: 'The ruins of Aksum', new: 'The ruins of Axum' }];
    render(<FactTable groups={objectGroup(proposed, { proposed })} labels={HELD_LABELS} />);
    const [row] = screen.getAllByRole('row').slice(1);
    const cells = within(row).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('The ruins of Aksum');
    expect(cells[1]).toHaveTextContent('The ruins of Axum');
    expect(within(cells[0]).getByText('Aksum').tagName).toBe('DEL');
    expect(within(cells[1]).getByText('Axum').tagName).toBe('INS');
  });

  it.each([
    ['before', { old: null, new: 'The ruins of Axum' }, ['—', 'The ruins of Axum']],
    ['after', { old: 'The ruins of Aksum', new: null }, ['The ruins of Aksum', '—']],
  ])('draws a dash where a text has nothing on the %s side, never a blank', (_side, change, drawn) => {
    const proposed = [{ field: 'description', ...change }];
    render(<FactTable groups={objectGroup(proposed, { proposed })} labels={HELD_LABELS} />);
    const [row] = screen.getAllByRole('row').slice(1);
    const cells = within(row).getAllByRole('cell');
    drawn.forEach((text, i) => expect(within(cells[i]).getByText(text)).toBeInTheDocument());
  });

  it('answers each field once, in its own column', () => {
    const answer = vi.fn((field: string) => <button type="button">answer {field}</button>);
    render(<FactTable groups={objectGroup(BAMIYAN, BAMIYAN_CONTEXT)} labels={{ before: 'yours', after: 'the source proposes' }} answer={answer} />);

    expect(screen.getByRole('columnheader', { name: 'Your answer' })).toBeInTheDocument();
    // Four fields on the card — the stays, the criteria, the credit and the article — so
    // four answers, each on its own row.
    expect(screen.getAllByRole('button', { name: /^answer/ }).map(b => b.textContent)).toEqual([
      'answer heritage.danger', 'answer heritage.criteria', 'answer metadata.imageCredit', 'answer metadata.wikipediaUrl',
    ]);
    const [, , credit] = screen.getAllByRole('row').slice(1);
    expect(within(credit).getByRole('button', { name: 'answer metadata.imageCredit' }).closest('td')).not.toHaveAttribute('rowspan', '2');
  });

  it('gives each local name its own answer', () => {
    // Getbol's card, and #728 as a curator sees it: filed per language, each name
    // is asked on its own, with no caption counting what one answer covers.
    const answer = vi.fn((field: string) => <button type="button">answer {field}</button>);
    const languages = { en: 'Getbol, Korean Tidal Flats', ko: '한국의 갯벌' };
    const wasCalled = { en: 'Getbol, Korean Tidal Flats (Phase II)', ko: '한국의 갯벌 (2단계)' };

    const perLanguage: ProposedField[] = [
      { field: 'nameLocal.en', old: wasCalled.en, new: languages.en },
      { field: 'nameLocal.ko', old: wasCalled.ko, new: languages.ko },
    ];
    render(
      <FactTable groups={objectGroup(perLanguage, { proposed: perLanguage })}
        labels={HELD_LABELS} answer={answer} />,
    );
    // Named from the vocabulary, not from the field: a row reading "name local
    // en" would be the language arm of `meaningOf` missing.
    expect(screen.getAllByRole('row').slice(1).map(r => within(r).getByRole('rowheader').textContent))
      .toEqual(['name in Englishchanged', 'name in Koreanchanged']);
    expect(screen.getAllByRole('button', { name: /^answer/ }).map(b => b.textContent)).toEqual([
      'answer nameLocal.en', 'answer nameLocal.ko',
    ]);
    for (const row of screen.getAllByRole('row').slice(1)) {
      expect(within(row).getByRole('button', { name: /^answer/ }).closest('td'))
        .not.toHaveAttribute('rowspan', '2');
    }
    expect(screen.queryByText(/Answers all/)).not.toBeInTheDocument();
  });

  it('draws a proposed picture beside the one readers see, each with its own credit', () => {
    // Dona i Ocell — Miró's sculpture in Barcelona — as run 93 proposed to replace
    // its picture: two addresses in two columns, until now, and no picture (#801).
    const current = 'http://commons.wikimedia.org/wiki/Special:FilePath/Joan%20Miro%20-%20Dona%20i%20ocell%20%281%29.jpg';
    const proposedPicture = 'http://commons.wikimedia.org/wiki/Special:FilePath/Dona%20i%20Ocell.JPG';
    const proposed = [
      { field: 'imageUrl', old: current, new: proposedPicture },
      { field: 'metadata.imageCredit', old: null, new: { author: null, license: 'CC BY-SA 3.0', licenseUrl: null, detailsUrl: null } },
    ];
    render(<FactTable groups={objectGroup(proposed, { proposed, imageCredit: null })} labels={HELD_LABELS} />);

    const [picture] = screen.getAllByRole('row').slice(1);
    const [before, after] = within(picture).getAllByRole('cell');
    expect(within(before).getByRole('img', { name: 'Current picture' }))
      .toHaveAttribute('src', expect.stringContaining('Joan%20Miro'));
    expect(within(after).getByRole('img', { name: 'Proposed picture' }))
      .toHaveAttribute('src', expect.stringContaining('Dona%20i%20Ocell.JPG?width=250'));
    // The proposed picture's licence under it, and not under the one readers see today.
    expect(within(after).getByText('CC BY-SA 3.0')).toBeInTheDocument();
    expect(within(before).queryByText('CC BY-SA 3.0')).not.toBeInTheDocument();
    expect(within(after).getByRole('link', { name: 'Dona i Ocell.JPG' })).toHaveAttribute('href', proposedPicture);
    // Enlarged, each stands under the word this table heads its column with.
    fireEvent.click(within(after).getByRole('button', { name: 'Enlarge: Proposed picture' }));
    expect(within(screen.getByRole('dialog')).getAllByRole('region').map(part => part.getAttribute('aria-label')))
      .toEqual([HELD_LABELS.before, HELD_LABELS.after]);
  });

  it('heads a part of the object with its name and a way to open it', () => {
    // A place of a serial site renamed, as a run records it one level down (ADR-0026):
    // Château de Montésgur, whose name the source corrected.
    const onOpen = vi.fn();
    const proposed = [{ field: 'name', old: 'Château de Montésgur', new: 'Château de Montségur' }];
    const groups: FactGroup[] = [
      { subject: { kind: 'object', label: 'Royal Capetian Fortresses of Languedoc' }, rows: [] },
      { subject: { kind: 'place', label: 'Château de Montségur', detail: 'place 4 of 8', onOpen }, rows: rowsFor(proposed, { proposed }) },
    ];
    render(<FactTable groups={groups} labels={HELD_LABELS} />);

    expect(screen.getByText('a place of this object')).toBeInTheDocument();
    expect(screen.getByText('place 4 of 8')).toBeInTheDocument();
    // The part's name is its door: one way in, the name, on every row of the card.
    screen.getByRole('button', { name: 'Château de Montségur' }).click();
    expect(onOpen).toHaveBeenCalled();
    // The object's own group has no heading: the card is its heading.
    expect(screen.queryByText('Royal Capetian Fortresses of Languedoc')).not.toBeInTheDocument();
  });
});

describe('a row on a narrow card, where it stacks (#2819)', () => {
  // Rock Art of Alta's card: Hjemmeluft's point moved about 300 m, asked in the parts' table.
  const HJEMMELUFT: HeldPart = {
    kind: 'locations', item: { name: 'Hjemmeluft', ref: '352bis-001' }, ordinal: 2,
    fields: [{ field: 'location', old: { lat: 69.9475, lon: 23.1869 }, new: { lat: 69.9469, lon: 23.1791 }, held: true }],
  };
  const LABELS = { before: 'Current', after: 'Proposed' };
  const answer = (field: string) => (
    <>
      <button type="button">keep {field}</button>
      <button type="button">use {field}</button>
    </>
  );

  it('holds what it is, each value under its column\u2019s name, then its answers', () => {
    // A moved point's row carries the map's dialog, which reads the place's outline.
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FactTable groups={partGroups([HJEMMELUFT], { proposed: [] }, { offeredLocations: 5 }, vi.fn())} labels={LABELS} answer={answer} />
      </QueryClientProvider>,
    );
    const row = screen.getByRole('rowheader').closest('tr')!;
    // The row's cells in the order a stacked block reads them.
    expect(within(row).getByRole('rowheader')).toHaveTextContent('coordinates');
    const [current, proposed, answers] = within(row).getAllByRole('cell');
    expect(within(current).getByTestId('stack-label')).toHaveTextContent('Current');
    expect(current).toHaveTextContent('69.9475');
    expect(within(proposed).getByTestId('stack-label')).toHaveTextContent('Proposed');
    expect(proposed).toHaveTextContent('69.9469');
    expect(within(answers).getAllByRole('button').map(b => b.textContent)).toEqual(['keep location', 'use location']);
  });

  it('keeps the rows one answer covers in one body, so the answer can follow them all', () => {
    // A key whose value the vocabulary cannot draw: a row per part, one answer.
    const proposed = [
      { field: 'metadata.dimensions', old: null, new: { height: '156.5 cm', width: '113.3 cm' } },
      { field: 'description', old: null, new: 'Cupid as victor' },
    ];
    render(<FactTable groups={objectGroup(proposed, { proposed })} labels={LABELS} answer={answer} />);
    const spanning = screen.getByRole('button', { name: 'keep metadata.dimensions' }).closest('td')!;
    expect(spanning).toHaveAttribute('rowspan', '2');
    expect(spanning).toHaveTextContent('Answers all 2.');
    expect(within(spanning.closest('tbody')!).getAllByRole('rowheader')).toHaveLength(2);
    expect(within(spanning.closest('tbody')!).queryByRole('button', { name: 'keep description' })).toBeNull();
  });
});

describe("a part's way out to the source (#1777)", () => {
  // The Louvre's card, Art Museums run 177: a held rename of a work by Jacques-Louis David.
  const rename = [{ field: 'name', old: 'Le Sacre de Napoléon', new: 'The Coronation of Napoleon', held: true }];
  const work = (over: Partial<HeldPart>): HeldPart => ({
    kind: 'treasures', item: { name: 'The Coronation of Napoleon', ref: 'Q1231009' }, fields: rename,
    treasureId: 4210, artists: ['Jacques-Louis David'], ...over,
  });
  const drawn = (part: HeldPart) => {
    const groups: FactGroup[] = partGroups([part], { proposed: [] }, {}, vi.fn());
    return render(<FactTable groups={groups} labels={HELD_LABELS} />);
  };

  it("links a work's stored article beside its name, in a new tab", () => {
    drawn(work({ wikipediaUrl: 'https://en.wikipedia.org/wiki/The_Coronation_of_Napoleon' }));
    const link = screen.getByRole('link', { name: 'Wikipedia' });
    expect(link).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/The_Coronation_of_Napoleon');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    // The name still opens our own work.
    expect(screen.getByRole('button', { name: 'The Coronation of Napoleon' })).toBeInTheDocument();
  });

  it('links a work with only a German article to it, named for its language (#2717)', () => {
    drawn(work({ wikipediaUrl: 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin' }));
    expect(screen.getByRole('link', { name: 'Wikipedia (Deutsch)' }))
      .toHaveAttribute('href', 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin');
  });

  it('links a work with no article to its Wikidata item, never a redirect that lands nowhere', () => {
    drawn(work({ wikipediaUrl: null }));
    expect(screen.queryByRole('link', { name: /Wikipedia/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Wikidata' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q1231009');
  });

  it('does not link a stored value that is not a web address', () => {
    drawn(work({ wikipediaUrl: 'javascript:alert(1)' }));
    expect(screen.queryByRole('link', { name: 'Wikipedia' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Wikidata' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q1231009');
  });

  it('links a place of a serial object to its item, and a component id to nothing', () => {
    const place = (ref: string): HeldPart => ({
      kind: 'locations', item: { name: 'Château de Montségur', ref },
      fields: [{ field: 'name', old: 'Château de Montésgur', new: 'Château de Montségur', held: true }],
    });
    const { unmount } = drawn(place('Q1153917'));
    expect(screen.getByRole('link', { name: 'Wikidata' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q1153917');
    unmount();
    drawn(place('1755-004'));
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('ProposalSummary', () => {
  it('counts what the run proposes by kind and names it, before the rows', () => {
    render(<ProposalSummary lead="Run 68 proposes" rows={rowsFor(BAMIYAN, BAMIYAN_CONTEXT)} />);
    expect(screen.getByText('1 changed')).toBeInTheDocument();
    expect(screen.getByText('Wikipedia')).toBeInTheDocument();
    expect(screen.getByText('3 new')).toBeInTheDocument();
    expect(screen.getByText('Danger List stays, inscription criteria, picture credit')).toBeInTheDocument();
    expect(screen.queryByText(/nothing readers see changes/)).not.toBeInTheDocument();
  });

  it('says nothing readers see changes only when every arriving fact is one no reader surface shows', () => {
    // The criteria and the area: stored, shown nowhere (#1834).
    const unseen = [{ field: 'heritage.criteria', old: null, new: ['(ii)', '(iv)'] }, { field: 'heritage.area', old: null, new: 136 }];
    render(<ProposalSummary lead="Run 68 proposes" rows={rowsFor(unseen, { proposed: unseen })} />);
    expect(screen.getByText('2 new')).toBeInTheDocument();
    expect(screen.getByText('· nothing readers see changes')).toBeInTheDocument();
  });

  it('does not say it when a fact readers see arrives — a credit, a picture', () => {
    // Bamiyan's own card: the criteria are unseen, but the credit goes under the picture
    // readers open. Keying the line on "everything is new" would have said it here.
    const proposed = [BAMIYAN[1], { field: 'metadata.imageCredit', old: null, new: { author: 'Graciela Gonzalez Brigas', license: '© UNESCO' } }];
    render(<ProposalSummary lead="Run 68 proposes" rows={rowsFor(proposed, { proposed })} />);
    expect(screen.getByText('2 new')).toBeInTheDocument();
    expect(screen.queryByText(/nothing readers see changes/)).not.toBeInTheDocument();

    const picture = [{ field: 'imageUrl', old: null, new: 'https://whc.unesco.org/uploads/sites/site_208.jpg' }];
    render(<ProposalSummary lead="Run 68 proposes" rows={rowsFor(picture, { proposed: picture })} />);
    expect(screen.queryByText(/nothing readers see changes/)).not.toBeInTheDocument();
  });
});
