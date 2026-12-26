import { describe, expect, it } from 'vitest';
import { tidiedParams } from './upsertParamsTidy.js';
import type { ExperienceUpsertParams } from './experienceUpsert.js';

const PARAMS: ExperienceUpsertParams = {
  sourceId: 6, externalId: 'Q213559', name: 'Lincoln Memorial', nameLocal: {}, subtitle: null, description: null, type: null,
  tags: [], lon: -77.05, lat: 38.889, imageUrl: null, metadata: {},
};

describe("a run's makers, tidied before the diff and the write (#2651)", () => {
  it('stores a maker\'s name as a person would type it', () => {
    const tidied = tidiedParams({ ...PARAMS, makers: [{ item: 'Q720910', label: ' Daniel  Chester French', role: 'creator' }] });
    expect(tidied.makers).toEqual([{ item: 'Q720910', label: 'Daniel Chester French', role: 'creator' }]);
  });

  it('leaves a run that reads no makers without any', () => {
    expect(tidiedParams(PARAMS)).not.toHaveProperty('makers');
  });
});

describe('the statements a run read its subjects from, before the preview as before the write', () => {
  const [TESLA, CHARLES] = ['q9036$74CD6F98-571E-4795-8495-4B28FE4B2E30', 'Q9682$0A1B2C3D-0000-4000-8000-000000000001'];
  const read = (...statements: Array<string | undefined>) => tidiedParams({ ...PARAMS, subjects: {
    depicts: null,
    commemorates: { via: 'life-house', subjects: statements.map(statement => ({ item: 'Q9036', label: 'Nikola Tesla', articleUrl: null, statement })) },
  } }).subjects;

  it('writes an early statement\'s id with the capital the table holds', () => {
    expect(read(TESLA, CHARLES, undefined)?.commemorates?.subjects.map(({ statement }) => statement)).toEqual([TESLA.replace('q', 'Q'), CHARLES, undefined]);
  });

  it('refuses an id the table would refuse', () => {
    expect(() => read('Q9036')).toThrow("has no Wikidata statement's id: Q9036");
  });

  it('leaves a run that reads no subjects without any', () => {
    expect(tidiedParams(PARAMS)).not.toHaveProperty('subjects');
  });
});
