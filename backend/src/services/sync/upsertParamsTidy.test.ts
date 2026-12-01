import { describe, expect, it } from 'vitest';
import { tidiedParams } from './upsertParamsTidy.js';
import type { ExperienceUpsertParams } from './experienceUpsert.js';

const PARAMS: ExperienceUpsertParams = {
  sourceId: 6, externalId: 'Q213559', name: 'Lincoln Memorial', nameLocal: {}, subtitle: null, description: null, type: null,
  tags: [], lon: -77.05, lat: 38.889, countryCodes: ['US'], countryNames: ['United States'], imageUrl: null, metadata: {},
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
