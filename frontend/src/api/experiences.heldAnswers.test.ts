/**
 * What the region's list and its pins leave out to stay light, and the web puts
 * back before any screen reads them (#657): a credit's Commons file page,
 * derived from the picture beside it, and an object's own pin's name, taken
 * from its row. Seville's cathedral and its site, as the catalogue holds them.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchExperiencesByRegion, fetchPastRegionList, fetchRegionExperienceLocations, listedPinsBy, type RegionExperienceLocation } from './experiences';

const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Catedral%20de%20Sevilla%2C%20Espa%C3%B1a.jpg';
const FILE_PAGE = 'https://commons.wikimedia.org/wiki/File:Catedral_de_Sevilla%2C_Espa%C3%B1a.jpg';
const CREDIT = { author: 'A', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', attributionRequired: true };

function answering(body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body }));
}

afterEach(() => vi.unstubAllGlobals());

describe("a credit's file page, put back from its picture", () => {
  it('on a row of the list and of its sections, and only where the read left it out', async () => {
    answering({
      experiences: [
        { id: 1, name: 'Seville Cathedral', image_url: PICTURE, image_credit: CREDIT },
        { id: 2, name: 'Alcázar', image_url: PICTURE, image_credit: { ...CREDIT, detailsUrl: 'https://example.org/alcazar' } },
        { id: 3, name: 'Archivo de Indias', image_url: null, image_credit: null },
      ],
      noLonger: [{ id: 4, name: 'Gone', image_url: PICTURE, image_credit: CREDIT }],
    });
    const list = await fetchExperiencesByRegion(7, { limit: 5000 });
    expect(list.experiences.map(row => row.image_credit?.detailsUrl ?? null))
      .toEqual([FILE_PAGE, 'https://example.org/alcazar', null]);
    expect(list.noLonger[0].image_credit).toEqual({ ...CREDIT, detailsUrl: FILE_PAGE });
  });

  it("on the portraits of a list's people, today's and a past year's, and adds none where the list has none", async () => {
    const list = { experiences: [], noLonger: [], notYet: [] };
    answering({ ...list, portraits: { Q7312: { image_url: PICTURE, image_credit: CREDIT } } });
    const held = { Q7312: { image_url: PICTURE, image_credit: { ...CREDIT, detailsUrl: FILE_PAGE } } };
    expect((await fetchExperiencesByRegion(7, { limit: 10 })).portraits).toEqual(held);
    expect((await fetchPastRegionList(7, { limit: 10 }, 1980)).portraits).toEqual(held);
    answering(list);
    expect(await fetchExperiencesByRegion(7, { limit: 10 })).not.toHaveProperty('portraits');
  });

  it("on a part's pin", async () => {
    answering({
      locationsByExperience: { 1175: [{ id: 1, experience_id: 1175, name: 'Seville Cathedral', image_url: PICTURE, image_credit: CREDIT }] },
      groundsByExperience: {},
    });
    const batch = await fetchRegionExperienceLocations(7);
    expect(batch.locationsByExperience[1175][0].image_credit).toEqual({ ...CREDIT, detailsUrl: FILE_PAGE });
  });
});

describe("an object's own pin, joined to its row", () => {
  const pin = (over: Partial<RegionExperienceLocation>): RegionExperienceLocation => ({
    id: 1, experience_id: 1, longitude: -5.993, latitude: 37.386, approximate: null, in_region: true, own_pin: true, ...over,
  });

  it("is named as its row, with no reference or picture where the batch sent none", () => {
    const listed = listedPinsBy({ 1: [pin({})] }, id => (id === 1 ? { name: 'Seville Cathedral' } : undefined));
    expect(listed[1][0]).toMatchObject({ name: 'Seville Cathedral', external_ref: null, image_url: null, image_credit: null });
  });

  it('keeps what the batch sent: a name it says is none, a reference and a picture', () => {
    const listed = listedPinsBy(
      { 1: [pin({ name: null, external_ref: '383-001', image_url: PICTURE, image_credit: { ...CREDIT, detailsUrl: FILE_PAGE } })] },
      () => ({ name: 'Seville Cathedral' }),
    );
    expect(listed[1][0]).toMatchObject({ name: null, external_ref: '383-001', image_url: PICTURE });
  });

  it('leaves out of a whole the places its row of a past year says joined later, and never their own rows (#3775)', () => {
    const CHURCH = 6510;
    const SITE = 6504;
    const batch = {
      [SITE]: [6505, 6508, CHURCH].map(id => pin({ id, experience_id: SITE, name: String(id), own_pin: undefined })),
      [CHURCH]: [pin({ id: CHURCH, experience_id: CHURCH })],
    };
    const held = (site: { name: string; later_parts?: number[] }) => {
      const listed = listedPinsBy(batch, id => (id === SITE ? site : { name: 'Church of Colònia Güell' }));
      return [listed[SITE].map(({ id }) => id), listed[CHURCH].map(({ id }) => id)];
    };
    expect(held({ name: 'Works of Antoni Gaudí', later_parts: [CHURCH] })).toEqual([[6505, 6508], [CHURCH]]);
    expect(held({ name: 'Works of Antoni Gaudí' })).toEqual([[6505, 6508, CHURCH], [CHURCH]]);
  });

  it('names nothing for an object no row is found for, which no surface draws', () => {
    expect(listedPinsBy({ 9: [pin({ id: 9, experience_id: 9 })] }, () => undefined)[9][0].name).toBeNull();
  });
});
