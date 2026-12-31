import { beforeEach, describe, expect, it, vi } from 'vitest';
import { why } from '@tyr/shared/admission';
import type { QueryRunner } from '../wikidataQueries.js';
import type { MuseumNatureOrVeto } from './museumTest.js';
import { whyMuseumsOut } from './unnamedMuseums.js';

vi.mock('../publicArt/queries.js', () => ({ fetchEntitiesByIds: vi.fn() }));
const { fetchEntitiesByIds } = await import('../publicArt/queries.js');

const TAIPEI = 'Q540668';
const run = { step: async () => undefined } as unknown as QueryRunner;
const reasonFor = async (nature: MuseumNatureOrVeto, articleLost = false) => (await whyMuseumsOut(run, [TAIPEI], {
  factsOf: async () => (qid) => ({ qid, classes: [], categories: [], lat: null, lon: null }),
  natureOf: () => nature,
  line: { enterSitelinks: 20, staySitelinks: 15 },
  articleLost: () => articleLost,
})).get(TAIPEI);

beforeEach(() => {
  vi.mocked(fetchEntitiesByIds).mockResolvedValue([{ qid: TAIPEI, label: 'National Palace Museum', sitelinks: 55 }] as never);
});

describe('why Archaeology leaves out a museum its run did not name (#3887)', () => {
  it('says the National Palace Museum is no archaeology museum and holds no famous find', async () => {
    expect(await reasonFor({ nature: 'none' } as MuseumNatureOrVeto)).toEqual(why('not-archaeology-museum', { held: 0 }));
  });

  it('gives the veto or the line where one of these keeps it out, and nothing where none does', async () => {
    const veto = why('site-not-venue', { classes: ['archaeological park'] });
    expect(await reasonFor({ veto })).toEqual(veto);
    const archaeological = { nature: 'archaeological', why: 'class' } as MuseumNatureOrVeto;
    expect(await reasonFor(archaeological)).toBeUndefined();
    vi.mocked(fetchEntitiesByIds).mockResolvedValue([{ qid: TAIPEI, label: 'A town museum', sitelinks: 6 }] as never);
    expect((await reasonFor(archaeological))?.code).toBe('below-line');
  });

  it('does not say what a museum is where its article was lost between two reads', async () => {
    expect(await reasonFor({ nature: 'none' } as MuseumNatureOrVeto, true)).toBeUndefined();
    const veto = why('site-not-venue', { classes: ['archaeological park'] });
    expect(await reasonFor({ veto }, true)).toEqual(veto);
    vi.mocked(fetchEntitiesByIds).mockResolvedValue([{ qid: TAIPEI, label: 'A town museum', sitelinks: 6 }] as never);
    expect((await reasonFor({ nature: 'none' } as MuseumNatureOrVeto, true))?.code).toBe('below-line');
  });

  it('says nothing of a museum the source did not answer about', async () => {
    vi.mocked(fetchEntitiesByIds).mockResolvedValue([] as never);
    expect(await reasonFor({ nature: 'none' } as MuseumNatureOrVeto)).toBeUndefined();
  });
});
