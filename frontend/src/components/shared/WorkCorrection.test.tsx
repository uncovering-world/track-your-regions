/**
 * A curator's correction to one work: what it sends, and what it refuses to.
 *
 * Three rules here cannot be read off the form:
 *
 * Only what changed is sent. The endpoint refuses an empty body, and a field
 * sent unchanged would claim a column nobody meant to take from the source.
 *
 * **Except the makers, which can be claimed unchanged on purpose.** That is the
 * common case rather than an edge one: the stored order is a query planner's
 * (ADR-0040), so most of the works `work-makers-unconfirmed` counts need
 * somebody to vouch for an order that is already right. Without an action of its
 * own there would be nothing to press.
 *
 * An empty list of makers is a value. "Nobody knows who made this" is the right
 * answer for the *Salvator Mundi*, whose stored maker names no person.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({
  editWork: vi.fn(),
}));

import { WorkCorrection, correctionOutcome } from './WorkCorrection';
import { refusals } from './WorkFields';
import type { WorkToCorrect } from './workToCorrect';
import { editWork } from '../../api/curation';
import { chosenDay, NOTHING_TYPED } from './DayChoice';
import { EARLIEST_MADE_YEAR } from '@tyr/shared/lifetime';

const mockedEdit = editWork as unknown as ReturnType<typeof vi.fn>;

/** The Visitation in the Prado: three makers, and Raphael filed last. */
const VISITATION: WorkToCorrect = {
  treasureId: 2562,
  experienceId: 6185,
  museumName: 'Museo del Prado',
  name: 'Visitation',
  artists: ['Gianfrancesco Penni', 'Giulio Romano', 'Raphael'], attributedArtists: [],
  artistsCurated: false,
  made: { year: 1517, month: null, day: null, span: null, circa: false },
  imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Visitation.jpg',
  // Commons names the painter as the author of a photograph of a painting.
  imageCredit: {
    author: 'Raphael',
    license: 'Public domain',
    licenseUrl: null,
    detailsUrl: 'https://commons.wikimedia.org/wiki/File:Visitation.jpg',
  },
  venueCount: 1,
  treasureType: 'painting',
  externalId: 'Q2467082',
};

/** Every key this render asked to be dropped, so the reach can be asserted. */
let invalidated: unknown[][] = [];

function show(work: WorkToCorrect, onDone = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  invalidated = [];
  const realInvalidate = client.invalidateQueries.bind(client);
  client.invalidateQueries = ((filters?: { queryKey?: unknown[] }) => {
    if (filters?.queryKey) invalidated.push(filters.queryKey);
    return realInvalidate(filters as never);
  }) as typeof client.invalidateQueries;
  render(
    <QueryClientProvider client={client}>
      <WorkCorrection work={work} onDone={onDone} onCancel={vi.fn()} />
    </QueryClientProvider>,
  );
  return onDone;
}

const save = () => screen.getByRole('button', { name: 'Save' });

/** Open a ▾ list of the made date and pick the option whose words match. */
function pickMade(words: RegExp, field: 'Made' | 'Last date' = 'Made') {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: field }));
  fireEvent.click(within(screen.getByRole('listbox')).getByText(words));
}

/** Pick another date and type its year. */
function typeMadeYear(year: string, field: 'Made' | 'Last date' = 'Made') {
  pickMade(/Another date/, field);
  fireEvent.change(screen.getByRole('textbox', { name: 'Year' }), { target: { value: year } });
}

/** The Great Wave as the MAK in Vienna holds it: one impression of many, with no picture of its own. */
const WAVE: WorkToCorrect = {
  ...VISITATION, treasureId: 11, experienceId: 22, museumName: 'MAK', name: 'The Great Wave', artists: ['Hokusai'],
  imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Shared.jpg', venueCount: 11, treasureType: 'woodblock print',
  ownCopy: { museum: 'MAK', imageUrl: null, imageCredit: null },
};
const OWN = 'https://commons.wikimedia.org/wiki/Special:FilePath/MAK.jpg';

describe("a museum's own copy of a print (#3823)", () => {
  beforeEach(() => { mockedEdit.mockReset(); mockedEdit.mockResolvedValue({ success: true, treasureId: 11, claimed: ['copy_image_url'], copyImageCredit: { author: 'MAK' } }); });

  it('is given a picture that only this museum shows', async () => {
    const done = show(WAVE);
    fireEvent.change(screen.getByLabelText('Picture of this museum’s own impression'), { target: { value: OWN } });
    fireEvent.click(save());
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(mockedEdit).toHaveBeenCalledWith(22, 11, { copyImageUrl: OWN });
    expect(done).toHaveBeenCalledWith('The Great Wave: given a picture by MAK of the copy at MAK. '
      + 'The source will no longer overwrite which photograph this museum’s own copy is shown by.');
  });

  it('loses a wrong one, and the picture the museums share stays beside it', async () => {
    const done = show({ ...WAVE, ownCopy: { museum: 'MAK', imageUrl: OWN, imageCredit: null } });
    expect(screen.getByLabelText('Shared picture')).toHaveValue(WAVE.imageUrl);
    fireEvent.change(screen.getByLabelText('Picture of this museum’s own impression'), { target: { value: '' } });
    fireEvent.click(save());
    await waitFor(() => expect(done).toHaveBeenCalledWith(expect.stringContaining('shown at MAK by the shared picture')));
    expect(mockedEdit).toHaveBeenCalledWith(22, 11, { copyImageUrl: '' });
  });

  it('refuses an address we may not show, and asks nothing of a work that is one original', () => {
    show(WAVE);
    fireEvent.change(screen.getByLabelText('Picture of this museum’s own impression'), { target: { value: 'https://example.org/wave.jpg' } });
    expect(save()).toBeDisabled();
    show(VISITATION);
    expect(screen.getByLabelText('Picture')).toBeInTheDocument();
  });
});

describe('WorkCorrection', () => {
  beforeEach(() => {
    mockedEdit.mockReset();
    mockedEdit.mockResolvedValue({ success: true, treasureId: 2562, claimed: [] });
  });

  it('offers no save until something is worth sending', () => {
    show(VISITATION);
    // The endpoint refuses an empty body, so a save with nothing to say is not
    // offered rather than refused after the fact.
    expect(save()).toBeDisabled();
  });

  it('sends only the field that changed', async () => {
    show(VISITATION);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'The Visitation' } });
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalled());
    expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { name: 'The Visitation' });
  });

  it('lets a curator vouch for an order nothing changed about', async () => {
    show(VISITATION);
    // The row reads "3 artists" until this is pressed, and no edit is available
    // to a curator who thinks the stored order is already right.
    fireEvent.click(screen.getByRole('button', { name: 'Confirm these makers' }));
    expect(save()).toBeEnabled();
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalled());
    expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, {
      artists: ['Gianfrancesco Penni', 'Giulio Romano', 'Raphael'],
    });
  });

  it('does not claim the makers for one re-added with whitespace the endpoint will not store', () => {
    // Remove the last maker and paste it back off a wrapped line: the endpoint
    // tidies every maker (#835), so the list it would store is the stored one,
    // and a claim on `artists` here would stop the source writing makers for a
    // work nobody edited.
    show({ ...VISITATION, artists: ['Gianfrancesco Penni', 'Giulio Romano'] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Giulio Romano' }));
    fireEvent.change(screen.getByLabelText('Add a maker'), { target: { value: 'Giulio  Romano' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(save()).toBeDisabled();
  });

  it('sends the order a curator put the makers in', async () => {
    show(VISITATION);
    fireEvent.click(screen.getByRole('button', { name: 'Move Raphael up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Raphael up' }));
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalled());
    expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, {
      artists: ['Raphael', 'Gianfrancesco Penni', 'Giulio Romano'],
    });
  });

  it('claims the makers for a mark alone, and sends the marks with the list (ADR-0320)', async () => {
    show(VISITATION);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Giulio Romano: attributed' }));
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalled());
    expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { artists: VISITATION.artists, attributedArtists: ['Giulio Romano'] });
  });

  it('sends an empty list when a curator says nobody is known', async () => {
    // *Salvator Mundi* reads "Leonardeschi", which names no person at all.
    show({ ...VISITATION, name: 'Salvator Mundi', artists: ['Leonardeschi'], treasureId: 3676 });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Leonardeschi' }));
    expect(screen.getByText(/No maker recorded/)).toBeTruthy();
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalled());
    expect(mockedEdit).toHaveBeenCalledWith(6185, 3676, { artists: [] });
  });

  it('still corrects a work whose stored picture is out of bounds', async () => {
    // Works have no picture repair, so a stored picture can be over the line
    // without a curator doing anything — and the exit a blanket refusal leaves
    // costs a claim on the field, which the source then stops writing for good.
    show({ ...VISITATION, imageUrl: 'https://www.museodelprado.es/photo.jpg' });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'The Visitation' } });

    // The field still says the stored value is wrong…
    expect(screen.getByText(/Not a picture this catalogue may show/)).toBeTruthy();
    // …and the title, which the endpoint takes, still saves.
    fireEvent.click(save());
    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { name: 'The Visitation' }));
  });

  it('does not claim a field whose stored value merely carries whitespace', async () => {
    // What is typed is tidied before it is sent, so a stored value carrying
    // whitespace the rule would remove — at the edges, or a run inside, as
    // *St. John  on Patmos* did before migration 047 — would differ from itself,
    // and saving the date would send the title and the picture too, claiming
    // both against the source without an edit.
    show({
      ...VISITATION,
      name: '  The  Visitation  ',
      imageUrl: ' http://commons.wikimedia.org/wiki/Special:FilePath/Visitation.jpg ',
    });
    typeMadeYear('1518');
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, {
      made: { year: 1518, month: null, day: null },
    }));
  });

  it('offers a work dated to its century in words, and sends no date while it stands', async () => {
    // A work dated to its century reads "16th century" in the field, never the
    // year that stands for it, and saving the title leaves the date alone.
    show({ ...VISITATION, made: { year: 1550, month: null, day: null, span: 'century', circa: false } });
    expect(screen.getByRole('combobox', { name: 'Made' })).toHaveTextContent('16th century');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'The Visitation' } });
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { name: 'The Visitation' }));
  });

  it('clears a stored date when the curator says it is not known', async () => {
    show(VISITATION);
    expect(save()).toBeDisabled();
    pickMade(/Not known/);
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { made: null }));
  });

  describe('the range a work is dated to (#3354)', () => {
    const day = (year: number) => ({ year, month: null, day: null });
    const kept = (year: number) => ({ ...day(year), kept: true });
    const exact = (year: number) => ({ ...day(year), span: null, circa: false });
    const SUPPER: WorkToCorrect = { ...VISITATION, made: { ...exact(1494), until: exact(1498) } };
    const lastDate = () => screen.queryByRole('combobox', { name: 'Last date' });

    it('shows a last date only where the work has one, and adds one to a work of one date', async () => {
      show(VISITATION);
      expect(lastDate()).toHaveTextContent('Only one date');
      typeMadeYear('1520', 'Last date');
      fireEvent.click(save());
      await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { made: { ...kept(1517), until: day(1520) } }));
    });

    it('sends both ends when one is corrected, and says them in the outcome', async () => {
      const onDone = show(SUPPER);
      expect(screen.getByRole('combobox', { name: 'Made' })).toHaveTextContent('1494');
      expect(lastDate()).toHaveTextContent('1498');
      expect(save()).toBeDisabled();
      typeMadeYear('1495');
      fireEvent.click(save());
      await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { made: { ...day(1495), until: kept(1498) } }));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.stringContaining('dated 1495–1498')));
    });

    it('takes "about" off the one end typed again, and leaves the other its own', async () => {
      const onDone = show({ ...VISITATION, made: { ...exact(1494), circa: true, until: { ...exact(1498), circa: true } } });
      typeMadeYear('1494');
      fireEvent.click(save());
      await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { made: { ...day(1494), until: kept(1498) } }));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.stringContaining('dated 1494 – about 1498')));
    });

    it('takes the last date off, and asks for none where the first is not known', async () => {
      show(SUPPER);
      pickMade(/Only one date/, 'Last date');
      fireEvent.click(save());
      await waitFor(() => expect(mockedEdit).toHaveBeenLastCalledWith(6185, 2562, { made: kept(1494) }));
      pickMade(/Not known/);
      expect(lastDate()).toBeNull();
      fireEvent.click(save());
      await waitFor(() => expect(mockedEdit).toHaveBeenLastCalledWith(6185, 2562, { made: null }));
    });

    it('refuses a last date before the first in words, and one not typed yet', () => {
      show(SUPPER);
      pickMade(/Another date/, 'Last date');
      expect(save()).toBeDisabled();
      expect(screen.queryByText('The last date is before the first.')).toBeNull();
      typeMadeYear('1490', 'Last date');
      expect(screen.getByText('The last date is before the first.')).toBeInTheDocument();
      expect(save()).toBeDisabled();
    });
  });

  it('asks nothing of an undated work left undated', () => {
    show({ ...VISITATION, made: null });
    expect(screen.getByRole('combobox', { name: 'Made' })).toHaveTextContent('Not known');
    expect(save()).toBeDisabled();
  });

  it('sends a title as a person would type it, and no title that differs only by whitespace', async () => {
    // A title pasted off a wrapped line arrives with two spaces; the endpoint
    // stores one, so the form compares and sends what will be stored (#835).
    show(VISITATION);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  Visitation  ' } });
    expect(save()).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: ' The  Visitation ' } });
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { name: 'The Visitation' }));
  });

  it('draws the picture of an address pasted with whitespace around it', () => {
    // The frame is a curator's only signal about an address, so a good one
    // drawing nothing reads as a refused one — and this address is one the form
    // accepts and Save sends.
    show({ ...VISITATION, imageUrl: null });
    fireEvent.change(screen.getByLabelText('Picture'), {
      target: { value: ' https://commons.wikimedia.org/wiki/Special:FilePath/Visitation.jpg ' },
    });

    expect(screen.getByAltText('Visitation')).toBeTruthy();
  });

  it('refuses a date the curator typed that is still ahead', () => {
    show(VISITATION);
    // The ordinary slip is a digit too many.
    typeMadeYear('18899');

    expect(save()).toBeDisabled();
  });

  it('still corrects the other fields of a work that names too many makers', async () => {
    // The endpoint's cap is on the *body*, and `artists` is optional there — so
    // a title on such a work is a request it takes. Refusing everything would
    // leave one exit, taking a maker off, and that sends the list and claims the
    // column: a typo in a title would permanently drop a maker the source
    // supplied and freeze an order nobody vouched for.
    const twentyOne = Array.from({ length: 21 }, (_, i) => `Maker ${i}`);
    show({ ...VISITATION, artists: twentyOne });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'The Visitation' } });

    expect(screen.getByText(/the makers cannot be confirmed or reordered/)).toBeTruthy();
    fireEvent.click(save());
    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { name: 'The Visitation' }));
  });

  it('refuses to send a list that is over the cap', () => {
    const twentyOne = Array.from({ length: 21 }, (_, i) => `Maker ${i}`);
    show({ ...VISITATION, artists: twentyOne });
    // Confirming sends the list, which is the one request the cap is about.
    fireEvent.click(screen.getByRole('button', { name: 'Confirm these makers' }));

    expect(save()).toBeDisabled();
    expect(mockedEdit).not.toHaveBeenCalled();
  });

  it('says how far the correction reaches, before it is made', () => {
    // *The Great Wave off Kanagawa* is one row and eleven museums, each holding
    // an impression of the same print (ADR-0025 decision 2).
    show({ ...VISITATION, name: 'The Great Wave off Kanagawa', venueCount: 11 });
    expect(screen.getByText(/hangs in 11 museums/)).toBeTruthy();
  });

  it('names the museums where the read carries them, each with the kind it is listed under', () => {
    const venues = [
      { id: 1, name: 'British Museum', kind: 'Art Museums', externalId: 'Q6373', onShow: true },
      { id: 2, name: 'Tokyo National Museum', kind: 'Art Museums', externalId: 'Q653433', onShow: false },
    ];
    show({ ...VISITATION, name: 'The Great Wave off Kanagawa', venueCount: 2, venues });

    expect(screen.getByText(/hangs in 2 museums/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'British Museum' }))
      .toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q6373');
    // A museum that carries the row and shows it to nobody yet is said to be one.
    expect(screen.getByText(/Tokyo National Museum/).closest('li'))
      .toHaveTextContent('readers do not see it there yet');
  });

  it('says one museum listed twice is one museum', () => {
    // Until a place several kinds admit is one row (#755), the Capitoline
    // Museums are an Art Museums row and an Archaeology row over one Wikidata
    // item, and Boy with Thorn is linked to both: one museum, not two.
    const venues = [
      { id: 6214, name: 'Capitoline Museums', kind: 'Art Museums', externalId: 'Q333906', onShow: true },
      { id: 14546, name: 'Capitoline Museums', kind: 'Archaeology', externalId: 'Q333906', onShow: false },
    ];
    show({ ...VISITATION, name: 'Boy with Thorn', venueCount: 2, venues });

    expect(screen.getByText(/hangs in one museum, listed 2 times/)).toBeTruthy();
    expect(screen.getByText(/under Art Museums and Archaeology/)).toBeTruthy();
    // And which of its two lists readers do not see the work in: on show under
    // one and unread under the other is the state the card is about.
    expect(screen.getByText(/Today readers do not see it under Archaeology yet\./)).toBeTruthy();
    expect(screen.queryByText(/hangs in 2 museums/)).toBeNull();
  });

  it('keeps the reach quiet for a work only one museum holds', () => {
    show(VISITATION);
    expect(screen.queryByText(/hangs in/)).toBeNull();
  });

  it('refuses a picture the catalogue may not show, and says why', () => {
    show(VISITATION);
    fireEvent.change(screen.getByLabelText('Picture'), {
      target: { value: 'https://www.museodelprado.es/photo.jpg' },
    });

    // The endpoint refuses this through Zod, and a Zod failure reaches a client
    // as "Validation error" with Zod's own words about a body path — so the
    // reason has to be said here, in a curator's words, before the request.
    expect(screen.getByText(/Not a picture this catalogue may show/)).toBeTruthy();
    expect(save()).toBeDisabled();
    expect(mockedEdit).not.toHaveBeenCalled();
  });

  it('will not save a work whose title was cleared, and says why', () => {
    show(VISITATION);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  ' } });
    typeMadeYear('1518');

    // The date alone would otherwise be a saveable change, and the emptied
    // title would go out of the body without a word about it.
    expect(screen.getByText('A work needs a title.')).toBeTruthy();
    expect(save()).toBeDisabled();
  });

  it('drops every museum\'s contents, since the work is one row they share', async () => {
    show(VISITATION);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'The Visitation' } });
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalled());
    // The form has just promised the correction is what every museum holding the
    // work shows; their lists are held for five minutes, so the object's own
    // invalidation is not enough to keep that true.
    await waitFor(() => expect(invalidated).toContainEqual(['experience-contents']));
  });

  it('sends a picture change and warns that the credit goes with it', async () => {
    show(VISITATION);
    const next = 'http://commons.wikimedia.org/wiki/Special:FilePath/Visitation%20detail.jpg';
    fireEvent.change(screen.getByLabelText('Picture'), { target: { value: next } });
    // The stored credit belongs to the stored file, and this is not it yet.
    expect(screen.getByText(/looked up on Commons when you save/)).toBeTruthy();
    fireEvent.click(save());

    await waitFor(() => expect(mockedEdit).toHaveBeenCalled());
    expect(mockedEdit).toHaveBeenCalledWith(6185, 2562, { imageUrl: next });
  });
});

describe('what the form refuses before the server does', () => {
  // Every one of these reaches the client as "Validation error" with Zod's own
  // words about a body path, so a form that let them through would show a red
  // box a curator cannot act on.

  it('refuses a title cleared to nothing', () => {
    // The endpoint's `min(1)` simply drops the field, so without this a curator
    // who deleted the title and fixed the date would be told it saved.
    expect(refusals('', '').nameCleared).toBe(true);
    expect(refusals('Visitation', '').nameCleared).toBe(false);
  });

  it('refuses a picture from a host the catalogue may not draw from', () => {
    expect(refusals('x', 'https://www.museodelprado.es/photo.jpg').pictureRefused).toBe(true);
    expect(refusals('x', 'https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg').pictureRefused).toBe(false);
  });

  it('reads the legacy JSON shape the preview still decodes', () => {
    // The column once held `{"url": …}`. Asked raw it is neither remote nor
    // `/images/`, so it was refused — and the refusal feeds Save, greying out a
    // dialog opened to fix the title beside a preview drawing that picture.
    const legacy = '{"url":"https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg"}';
    expect(refusals('x', legacy).pictureRefused).toBe(false);
    // And a legacy value naming a host we may not draw from is still refused.
    expect(refusals('x', '{"url":"https://example.com/a.jpg"}').pictureRefused).toBe(true);
  });

  it('refuses a local path that is not one we serve pictures from', () => {
    // `toThumbnailUrl` passes any same-origin path, where the endpoint takes
    // only `/images/` — the one shape the drawing side maps onto our API.
    expect(refusals('x', '/img/works/7.jpg').pictureRefused).toBe(true);
    expect(refusals('x', '/images/works/7.jpg').pictureRefused).toBe(false);
  });

  it('refuses a list of makers longer than the endpoint stores', () => {
    // `MakerList` guards the way up; nothing caps the import, so a work can
    // *arrive* over the line. The cap is the endpoint's and the endpoint's is on
    // the body, so what it refuses is the request that sends the list — the
    // work's other fields go through, which the form test below pins.
    const twentyOne = Array.from({ length: 21 }, (_, i) => `Maker ${i}`);
    expect(refusals('x', '', twentyOne).tooManyMakers).toBe(true);
    expect(refusals('x', '', twentyOne.slice(0, 20)).tooManyMakers).toBe(false);
  });

  it('reads a made date as far back as a work reaches, further than a place', () => {
    // The Clacton Spear in the Natural History Museum is 400,000 BC, older
    // than any place may begin; a work's floor is its own (`EARLIEST_MADE_YEAR`).
    const spear = { ...NOTHING_TYPED, year: '400000', era: 'BC' as const };
    expect(chosenDay('other', null, spear, EARLIEST_MADE_YEAR)).toEqual({ year: -400000, month: null, day: null });
    expect(chosenDay('other', null, spear)).toBeUndefined();
    // The Lion man of the Museum Ulm, 38000 BC, is within both.
    expect(chosenDay('other', null, { ...spear, year: '38000' }, EARLIEST_MADE_YEAR))
      .toEqual({ year: -38000, month: null, day: null });
  });
});

describe('correctionOutcome', () => {
  it('reads the credit off the reply rather than promising one', () => {
    const line = correctionOutcome(
      VISITATION,
      { imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/X.jpg' },
      { success: true, treasureId: 2562, claimed: ['image_url'], imageCredit: null },
    );
    // Commons may name nobody, or may not answer in the five seconds the
    // endpoint waits — and a picture shown with no credit is worth saying.
    expect(line).toContain('no photographer could be found');
    expect(line).toContain('which photograph it is shown by');
  });

  it('says nobody was found when the credit names no photographer', () => {
    // `ImageCredit.author` is nullable: Commons can answer with a licence and no
    // name. Read off the object rather than the name, this said "by null".
    const line = correctionOutcome(
      VISITATION,
      { imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/X.jpg' },
      {
        success: true, treasureId: 2562, claimed: ['image_url'],
        imageCredit: { author: null, license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null },
      },
    );
    expect(line).toContain('no photographer could be found');
    expect(line).not.toContain('null');
  });

  it('says a confirmed order was confirmed, not changed', () => {
    const line = correctionOutcome(
      VISITATION,
      { artists: VISITATION.artists },
      { success: true, treasureId: 2562, claimed: ['artists'] },
    );
    expect(line).toContain('confirmed as');
  });

  it('says who a work is now attributed to, and calls no change of a mark a confirmation (ADR-0320)', () => {
    const outcome = (artists: string[], attributedArtists: string[]) =>
      correctionOutcome({ ...VISITATION, artists }, { artists, attributedArtists }, { success: true, treasureId: 2562, claimed: ['artists'] });
    expect(outcome(['Raphael'], ['Raphael'])).toContain(': attributed to Raphael.');
    expect(outcome(['Raphael', 'Giulio Romano'], ['Giulio Romano'])).toContain('made by Raphael and Giulio Romano (attributed)');
  });

  it('names every museum the correction reaches', () => {
    const line = correctionOutcome(
      { ...VISITATION, venueCount: 11 },
      { name: 'The Great Wave off Kanagawa' },
      { success: true, treasureId: 7705, claimed: ['name'] },
    );
    expect(line).toContain('All 11 museums holding this work carry the correction');
  });

  it('says the date a curator gave, in words', () => {
    const line = correctionOutcome(
      VISITATION,
      { made: { year: 1518, month: null, day: null } },
      { success: true, treasureId: 2562, claimed: ['made'] },
    );
    expect(line).toContain('dated 1518');
    expect(line).toContain('when it was made');
    expect(correctionOutcome(VISITATION, { made: null }, { success: true, treasureId: 2562, claimed: ['made'] }))
      .toContain('left undated');
  });

  it('counts places, not rows, in the outcome', () => {
    const venues = [
      { id: 6214, name: 'Capitoline Museums', kind: 'Art Museums', externalId: 'Q333906', onShow: true },
      { id: 14546, name: 'Capitoline Museums', kind: 'Archaeology', externalId: 'Q333906', onShow: false },
    ];
    const line = correctionOutcome(
      { ...VISITATION, venueCount: 2, venues },
      { made: { year: -100, month: null, day: null } },
      { success: true, treasureId: 3447, claimed: ['made'] },
    );
    expect(line).toContain('Every list Capitoline Museums is in carries the correction.');
    expect(line).not.toContain('2 museums');
  });
});
