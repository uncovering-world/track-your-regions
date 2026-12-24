/**
 * A curator's change of a famous person's portrait in the place's curation
 * dialog (ADR-0316), on Yulii Khariton, whose image in Wikidata is a stamp.
 */

import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({ setPersonPortrait: vi.fn() }));

import { setPersonPortrait } from '../../api/curation';
import type { ExperienceDetail } from '../../api/experiences';
import { ApiError } from '../../api/fetchUtils';
import { queryKeys } from '../../api/queryKeys';
import { PersonPortraitField } from './PersonPortraitField';

type Person = ExperienceDetail['commemorates'][number];
const at = (file: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`;
const portrait = (file: string) => ({
  image_url: at(file),
  image_credit: { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: `https://commons.wikimedia.org/wiki/File:${file}`, attributionRequired: true },
});
const KHARITON: Person = { qid: 'Q559844', label: 'Yulii Khariton', acts: ['lived'], near: false } as unknown as Person;
const STAMP: Person = { ...KHARITON, portrait: portrait('Khariton%20stamp.jpg') };
const PLACE = 126;
const REFUSED = 'You do not have curator permissions for this experience';

const save = vi.mocked(setPersonPortrait);
const answers = (file: string | null) => save.mockResolvedValue({ success: true, item: 'Q559844', portrait: file === null ? null : portrait(file) });

function show(person: Person) {
  const client = new QueryClient();
  const reread = vi.spyOn(client, 'invalidateQueries');
  const drawn = (shown: Person) => (
    <QueryClientProvider client={client}><PersonPortraitField person={shown} placeId={PLACE} regionId={7} disabled={false} /></QueryClientProvider>
  );
  const { container, rerender } = render(drawn(person));
  return { container, reread, become: (shown: Person) => rerender(drawn(shown)) };
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const paste = (address: string) => fireEvent.change(screen.getByLabelText('Picture on Wikimedia Commons'), { target: { value: address } });
/** The picture being previewed, which is drawn under the one readers see. */
const previewed = (container: HTMLElement) => [...container.querySelectorAll('img')].at(-1)!;
const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => { save.mockReset(); });

describe('the portrait of a person in the curation dialog', () => {
  it('stands with its credit under a named group, and offers its answers once asked', () => {
    const { container } = show(STAMP);
    expect(screen.getByRole('group', { name: 'Portrait of Yulii Khariton' })).toBeInTheDocument();
    fireEvent.load(previewed(container));
    expect(screen.getByRole('button', { name: /^Picture credit: © A photographer/ })).toBeInTheDocument();
    expect(screen.queryByText(/A curator/)).toBeNull();
    expect(button('Save portrait')).toBeNull();
    press('Change portrait');
    expect(screen.getByText('A change is saved at once and shows at every place of Yulii Khariton.')).toBeInTheDocument();
    expect(button('Remove portrait')).toBeEnabled();
    expect(button('Save portrait')).toBeDisabled();
  });

  it('offers only the answers that would change something', () => {
    const { become } = show(KHARITON);
    press('Change portrait');
    expect(button('Remove portrait')).toBeNull();
    expect(button('Use Wikidata’s portrait')).toBeNull();
    become({ ...KHARITON, portrait_choice: { place: null } });
    expect(button('Remove portrait')).toBeNull();
    expect(button('Use Wikidata’s portrait')).toBeEnabled();
  });

  it('previews the file of a pasted page as readers get it, and saves it once it has come', async () => {
    answers('Khariton.jpg');
    const { container, reread } = show(STAMP);
    press('Change portrait');
    paste('https://commons.wikimedia.org/wiki/File:Khariton.jpg?uselang=ru');
    expect(previewed(container).getAttribute('src')).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Khariton.jpg?width=120');
    expect(screen.getByText('Loading the picture…')).toBeInTheDocument();
    expect(button('Save portrait')).toBeDisabled();
    fireEvent.load(previewed(container));
    expect(screen.getByText('As readers will see it')).toBeInTheDocument();
    press('Save portrait');
    await waitFor(() => expect(save).toHaveBeenCalledWith(PLACE, 'Q559844', { show: 'picture', imageUrl: at('Khariton.jpg') }));
    // The form closes, and each place of the person is read again, not this one alone.
    await waitFor(() => expect(button('Save portrait')).toBeNull());
    const keys = reread.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(queryKeys.experience.all);
    expect(keys).toContainEqual(queryKeys.experiences.all);
  });

  it('saves nothing of a picture that did not load, and takes the next address', () => {
    const { container } = show(KHARITON);
    press('Change portrait');
    paste('https://commons.wikimedia.org/wiki/File:Nobody_holds_this.jpg');
    fireEvent.error(previewed(container));
    expect(screen.getByText('This picture did not load. Check its address.')).toBeInTheDocument();
    expect(button('Save portrait')).toBeDisabled();
    paste('https://commons.wikimedia.org/wiki/File:Khariton.jpg');
    expect(screen.queryByText('This picture did not load. Check its address.')).toBeNull();
    expect(button('Save portrait')).toBeDisabled();
    fireEvent.load(previewed(container));
    expect(button('Save portrait')).toBeEnabled();
  });

  it('refuses an address of no picture on Commons beside the field, and draws nothing', () => {
    const { container } = show(KHARITON);
    press('Change portrait');
    paste('https://example.org/khariton.jpg');
    expect(screen.getByText('This is not the address of a picture on Wikimedia Commons')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(button('Save portrait')).toBeDisabled();
  });

  it('says that readers have the picture already', () => {
    const { container } = show(STAMP);
    press('Change portrait');
    paste('https://commons.wikimedia.org/wiki/File:Khariton_stamp.jpg');
    fireEvent.load(previewed(container));
    expect(screen.getByText('Readers see this picture now.')).toBeInTheDocument();
    expect(button('Save portrait')).toBeDisabled();
  });

  it('removes the portrait', async () => {
    answers(null);
    show(STAMP);
    press('Change portrait');
    press('Remove portrait');
    await waitFor(() => expect(save).toHaveBeenCalledWith(PLACE, 'Q559844', { show: 'none' }));
  });

  it('gives it back to Wikidata, and says so where our copy has none', async () => {
    answers(null);
    const { become } = show({ ...KHARITON, portrait_choice: { place: null } });
    press('Change portrait');
    press('Use Wikidata’s portrait');
    await waitFor(() => expect(save).toHaveBeenCalledWith(PLACE, 'Q559844', { show: 'wikidata' }));
    await waitFor(() => expect(button('Change portrait')).toBeInTheDocument());
    become(KHARITON);
    expect(screen.getByText('Our copy of Wikidata has no portrait of them.')).toBeInTheDocument();
  });

  it('keeps the form open with the server\'s words where the save is refused', async () => {
    save.mockRejectedValue(new ApiError(REFUSED, 403, REFUSED, undefined));
    show(STAMP);
    press('Change portrait');
    press('Remove portrait');
    expect(await screen.findByText(REFUSED)).toBeInTheDocument();
    expect(button('Remove portrait')).toBeEnabled();
  });

  it('forgets the pasted address when cancelled', () => {
    show(STAMP);
    press('Change portrait');
    paste('https://commons.wikimedia.org/wiki/File:Khariton.jpg');
    press('Cancel');
    press('Change portrait');
    expect(screen.getByLabelText('Picture on Wikimedia Commons')).toHaveValue('');
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ['chose this portrait at another place', { ...STAMP, portrait_choice: { place: { id: 9, name: 'Khariton House (Sarov)' } } }, 'A curator chose this portrait at Khariton House (Sarov).'],
    ['chose it here', { ...STAMP, portrait_choice: { place: { id: PLACE, name: 'Khariton House' } } }, 'A curator chose this portrait here.'],
    ['chose it at a place that is gone', { ...STAMP, portrait_choice: { place: null } }, 'A curator chose this portrait.'],
    ['removed it', { ...KHARITON, portrait_choice: { place: { id: 9, name: 'Khariton House' } } }, 'A curator removed the portrait at Khariton House.'],
  ])('says that a curator %s', (_what, person, words) => {
    show(person);
    const line = within(screen.getByRole('group')).getByText((_text, element) => element?.tagName === 'DIV' && element.textContent === words && element.childElementCount < 2);
    expect(line).toBeInTheDocument();
    // The place stands in bold, as a place in a sentence does everywhere.
    if (person.portrait_choice.place && person.portrait_choice.place.id !== PLACE) expect(line.querySelector('b, strong, span')).not.toBeNull();
  });
});
