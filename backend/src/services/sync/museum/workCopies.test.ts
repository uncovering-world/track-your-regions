/**
 * Which copy of a print each museum holds (#1733, rules in `workCopies.ts`), on
 * Hokusai's *Great Wave* as Wikidata states it, with the museums the run writes
 * it at. The query service answers what the test names.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SparqlBinding } from '../wikidataUtils.js';
import { copiesOf } from './workCopies.js';

const WAVE = 'Q252485';
const RIJKS = 'Q190804';
const MET = 'Q160236';
const CHICAGO = 'Q239303';
const MAK = 'Q478455';
const LACMA = 'Q1641836';
const LACMA_PRINTS = 'Q900001';
const uri = (qid: string) => ({ value: `http://www.wikidata.org/entity/${qid}` });
const file = (name: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`;

interface Row { from: 'venue' | 'picture' | 'copy'; venue: string; img?: string; copy?: string; named?: boolean }
const row = ({ from, venue, img, copy, named }: Row): SparqlBinding => ({
  w: uri(WAVE), from: { value: from }, venue: uri(venue),
  ...(img ? { img: { value: file(img) } } : {}), ...(copy ? { copy: uri(copy) } : {}), ...(named ? { named: { value: 'true' } } : {}),
}) as unknown as SparqlBinding;

const MUSEUMS = { [MET]: 'Metropolitan Museum of Art', [RIJKS]: 'Rijksmuseum Amsterdam', [CHICAGO]: 'Art Institute of Chicago' };

async function read(
  rows: Row[],
  { classes = ['Q28913685'], at = [RIJKS, MET, CHICAGO, MAK, LACMA], filed = ['Images from the Library of Congress'] as string[] | null } = {},
) {
  const sparql = vi.fn(async (query: string) => (query.includes('wdt:P373')
    ? Object.entries(MUSEUMS).map(([qid, category]) => ({ v: uri(qid), category: { value: category } })) as unknown as SparqlBinding[]
    : rows.map(row)));
  const work = { qid: WAVE, imageUrl: file('shared'), label: 'The Great Wave', typeQid: classes[0], classes: classes.map((qid) => ({ qid, label: qid })) };
  const copyAt = await copiesOf({ sparql, phase: () => {}, step: async () => {} }, {
    collection: {
      pool: new Map([[WAVE, work]]) as never, editionClasses: new Set(['Q28913685']),
      folds: { [LACMA_PRINTS]: { into: LACMA } } as never,
    },
    resolver: { resolve: (qid: string) => (qid === 'Q3180768' ? null : qid) } as never,
    writtenAt: () => at,
    fileCategories: async (urls) => new Map(filed === null ? [] : urls.map((url) => [url, filed])),
    logPrefix: '[test]',
  });
  return { sparql, picture: (venue: string) => copyAt(WAVE, venue)?.imageUrl ?? null, item: (venue: string) => copyAt(WAVE, venue)?.item, copyAt };
}

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('which copy of a print a museum holds', () => {
  it('is its own picture where the work or the copy names one, and another copy where none does', async () => {
    const { picture, copyAt } = await read([
      { from: 'venue', venue: RIJKS, img: 'Rijksmuseum' },
      { from: 'picture', venue: CHICAGO, img: 'Chicago' },
      { from: 'copy', venue: LACMA_PRINTS, img: 'LACMA', copy: 'Q28924776' },
      { from: 'venue', venue: 'Q3180768', img: 'nowhere' },
    ]);
    expect([picture(RIJKS), picture(CHICAGO), picture(LACMA)]).toEqual([file('Rijksmuseum'), file('Chicago'), file('LACMA')]);
    expect(copyAt(WAVE, MAK)).toEqual({ item: null, imageUrl: null });
  });

  it('takes the picture of the work\'s own statement first, with the copy\'s item beside it', async () => {
    const { picture, item } = await read([
      { from: 'copy', venue: RIJKS, img: 'of-the-copy', copy: 'Q28797984' },
      { from: 'venue', venue: RIJKS, img: 'of-the-statement' },
    ]);
    expect([picture(RIJKS), item(RIJKS)]).toEqual([file('of-the-statement'), 'Q28797984']);
  });

  it('gives a copy whose item names two museums to the one the work names, and to neither where it names none', async () => {
    const both = (named: boolean): Row[] => [
      { from: 'copy', venue: MET, img: 'one', copy: 'Q28912605', named }, { from: 'copy', venue: CHICAGO, img: 'one', copy: 'Q28912605' },
    ];
    const named = await read(both(true));
    expect([named.picture(MET), named.picture(CHICAGO)]).toEqual([file('one'), null]);
    const unnamed = await read(both(false));
    expect([unnamed.picture(MET), unnamed.picture(CHICAGO)]).toEqual([null, null]);
  });

  it('shows the shared picture as the copy of the museum Commons files it under, and as another copy elsewhere', async () => {
    const { picture } = await read([], { filed: ['Woodcuts', 'Prints by Hokusai in the Rijksmuseum Amsterdam'] });
    expect([picture(RIJKS), picture(MET), picture(MAK)]).toEqual([file('shared'), null, null]);
    const longer = await read([], { filed: ['Friends of the Metropolitan Museum of Art Library'] });
    expect(longer.picture(MET)).toBeNull();
  });

  it('says nothing of a museum with no picture of its own where Commons did not answer', async () => {
    const { copyAt, picture } = await read([{ from: 'venue', venue: RIJKS, img: 'Rijksmuseum' }], { filed: null });
    expect([picture(RIJKS), copyAt(WAVE, MAK)]).toEqual([file('Rijksmuseum'), undefined]);
  });

  it('asks about no painting, and about no print one museum alone holds', async () => {
    const painting = await read([], { classes: ['Q3305213'] });
    const alone = await read([], { at: [MET, MET] });
    expect([painting.sparql, alone.sparql].map((asked) => asked.mock.calls.length)).toEqual([0, 0]);
    expect([painting.copyAt(WAVE, MET), alone.copyAt(WAVE, MET)]).toEqual([null, null]);
  });
});
