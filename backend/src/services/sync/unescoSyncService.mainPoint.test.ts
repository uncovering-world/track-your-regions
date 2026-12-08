/**
 * Tests for the site's main point.
 *
 * UNESCO leaves `geo_point_2d` null on serial nominations and puts the real
 * positions in `components_list`. Requiring the main field discarded 28 of the
 * 29 records that failed the dry run of 3 August — including sites already in
 * the catalogue whose main field the source has since emptied.
 */

import { describe, it, expect } from 'vitest';
import { resolveMainPoint, isInDanger, transformRecord } from './unescoSyncService.js';
import { parseDelimitedField, statesPartiesOf } from './unescoHeritage.js';
import type { UnescoApiRecord, ParsedLocation } from './types.js';

function record(overrides: Partial<UnescoApiRecord> = {}): UnescoApiRecord {
  return { id_no: '136', name_en: 'Garamba National Park', category: 'Natural', ...overrides };
}

/** A `components_list` as the dataset writes it since 2026-10-20 (#1803). */
const components = (...entries: Array<{ name: string; ref: string; latitude: number; longitude: number }>) =>
  JSON.stringify(entries);

function component(overrides: Partial<ParsedLocation> = {}): ParsedLocation {
  return { name: 'Weiße Stadt', externalRef: '1239bis-005', lat: 52.5694, lon: 13.3508, ...overrides };
}

describe('resolveMainPoint', () => {
  it('uses the site\'s own coordinates when the source provides them', () => {
    const point = resolveMainPoint(record({ geo_point_2d: { lat: -2.3333, lon: 34.8333 } }), []);

    expect(point).toEqual({ lat: -2.3333, lon: 34.8333 });
  });

  it('takes no site point at 0°, 0°, and falls back to the components the list places (#2766)', () => {
    const site = transformRecord(record({
      geo_point_2d: { lat: 0, lon: 0 },
      components_list: components(
        { name: 'Weiße Stadt', ref: '1239bis-005', latitude: 52.5694, longitude: 13.3508 },
        { name: 'Read from nothing', ref: '1239bis-098', latitude: 0, longitude: 0 },
      ),
    }));

    expect([site?.lat, site?.lon]).toEqual([52.5694, 13.3508]);
    expect(resolveMainPoint(record({ geo_point_2d: { lat: 0, lon: 0 } }), [])).toBeNull();
  });

  it('falls back to the components when the main field is empty', () => {
    // The shape of 28 of the 29 dry-run failures
    const point = resolveMainPoint(record(), [component()]);

    expect(point).toEqual({ lat: 52.5694, lon: 13.3508 });
  });

  it('picks the most central component, not the first one listed', () => {
    // Getbol's shape: parts strung along a coast, the first of them 300 km from
    // the middle — far enough to land in another region
    const point = resolveMainPoint(record(), [
      component({ lat: 37.5, lon: 126.6 }),
      component({ lat: 35.0, lon: 126.2 }),
      component({ lat: 34.8, lon: 126.1 }),
    ]);

    expect(point).toEqual({ lat: 35.0, lon: 126.2 });
  });

  it('still returns a real component rather than an average of them', () => {
    // A centroid of scattered parts can fall in open water; every component is
    // by construction a place at the site
    const parts = [
      component({ lat: 0.14, lon: 6.64 }),
      component({ lat: 0.22, lon: 6.60 }),
      component({ lat: 1.60, lon: 7.40 }),
    ];
    const point = resolveMainPoint(record(), parts);

    expect(parts.some(p => p.lat === point?.lat && p.lon === point?.lon)).toBe(true);
  });

  it('prefers the site\'s own point over its components', () => {
    const point = resolveMainPoint(
      record({ geo_point_2d: { lat: 1, lon: 2 } }),
      [component({ lat: 50, lon: 50 })],
    );

    expect(point).toEqual({ lat: 1, lon: 2 });
  });

  it("takes the most central component of a site of several, whatever the site's own coordinate says (ADR-0095)", () => {
    // The Danube Limes' export coordinate followed the first component listed
    // (Carnuntum, then Linz); the site is its components.
    const point = resolveMainPoint(record({ geo_point_2d: { lat: 48.1152, lon: 16.8614 } }), [
      component({ lat: 48.2262, lon: 14.5507 }),
      component({ lat: 48.1152, lon: 16.8614 }),
      component({ lat: 48.2, lon: 15.6 }),
    ]);

    expect(point).toEqual({ lat: 48.2, lon: 15.6 });
  });

  it('marks the point of a site of several components as its anchor, and a single place\'s as its own', () => {
    const serial = transformRecord(record({
      geo_point_2d: { lat: 48.1152, lon: 16.8614 },
      components_list: components(
        { name: 'Carnuntum', ref: '1608-001', latitude: 48.1152, longitude: 16.8614 },
        { name: 'Enns', ref: '1608-002', latitude: 48.2262, longitude: 14.5507 },
      ),
    }));
    expect(serial?.locationIsAnchor).toBe(true);
    expect(transformRecord(record({ geo_point_2d: { lat: 4.1, lon: 29.3 } }))?.locationIsAnchor).toBe(false);
  });

  it('treats a coordinate of zero as a position, not as missing', () => {
    // A site on the equator or the prime meridian; truthiness would send it to
    // the component fallback and move it
    const point = resolveMainPoint(
      record({ geo_point_2d: { lat: 0, lon: 6.6 } }),
      [component({ lat: 50, lon: 50 })],
    );

    expect(point).toEqual({ lat: 0, lon: 6.6 });
  });

  it('averages longitudes the short way round the antimeridian', () => {
    // Parts half a degree apart across the 180th meridian. An arithmetic mean
    // puts their centre at longitude 0 — the opposite side of the planet — and
    // would rank both against it. See CLAUDE.md § Antimeridian Handling.
    const parts = [
      component({ lat: -16.0, lon: 179.9 }),
      component({ lat: -16.1, lon: -179.9 }),
      component({ lat: -16.05, lon: 179.95 }),
    ];
    const point = resolveMainPoint(record(), parts);

    // The middle part is nearest the true centre; a mean of 0 would have picked
    // whichever part sat closest to Greenwich instead
    expect(point).toEqual({ lat: -16.05, lon: 179.95 });
  });

  it('gives up only when there is no coordinate anywhere', () => {
    // Site 1567, sent with no point and no component; the run files such a record as filtered (#1814)
    expect(resolveMainPoint(record({ id_no: '1567' }), [])).toBeNull();
  });

  it('treats a half-populated coordinate pair as absent', () => {
    const point = resolveMainPoint(
      record({ geo_point_2d: { lat: 52.5, lon: undefined as unknown as number } }),
      [component({ lat: 10, lon: 20 })],
    );

    expect(point).toEqual({ lat: 10, lon: 20 });
  });
});

describe('the picture a site is shown with', () => {
  const COMMONS = 'http://commons.wikimedia.org/wiki/Special:FilePath/Bamiyan.jpg';
  const sited = (overrides: Partial<UnescoApiRecord> = {}) =>
    record({ geo_point_2d: { lat: 34.84, lon: 67.82 }, ...overrides });

  it('does not read the picture the portal offers, whatever it says about it', () => {
    // The World Heritage Centre's terms: its photographs "may not be copied or
    // retransmitted by any means without explicit authorisation", and a site
    // may "only link to, not replicate" its content (ADR-0043, #557).
    // The three fields are not even asked for (`UNESCO_EXPORT_FIELDS`), so a
    // record carrying them is one the type does not admit — pinned all the
    // same, so a portal that sends them unasked, or an export list that grows
    // them back, still changes nothing.
    const site = transformRecord({
      ...sited(),
      main_image_url: 'https://whc.unesco.org/document/119616',
      main_image_author: 'Ko Hon Chiu Vincent',
      main_image_copyright: 'Museum Mors',
    } as unknown as UnescoApiRecord);

    expect(site?.imageUrl).toBeNull();
    expect(site?.metadata.imageCredit).toBeUndefined();
  });

  it('reads the site\'s type from the portal\'s own field, `category`', () => {
    // The portal's word, not this catalogue's: read under any other name the
    // field is absent from every record, and every site is proposed with no
    // type — 1,272 held changes a run, on runs 108 and 141 (#1231).
    expect(transformRecord(sited({ category: 'Cultural' }))?.type).toBe('cultural');
    expect(transformRecord(sited({ category: 'Natural' }))?.type).toBe('natural');
    expect(transformRecord(sited({ category: 'Mixed' }))?.type).toBe('mixed');
  });

  it('links to the property page instead, which those terms invite, as UNESCO\'s own link (#1538)', () => {
    const metadata = transformRecord(sited({ id_no: '208' }))?.metadata;
    expect(metadata?.unescoUrl).toBe('https://whc.unesco.org/en/list/208');
    // The site's own website is the Wikidata kinds' to bring, not this page.
    expect(metadata).not.toHaveProperty('website');
  });

  it('shows the Commons picture Wikidata states, with whoever took it', () => {
    const site = transformRecord(
      sited(),
      { article: 'https://en.wikipedia.org/wiki/Bamiyan', articleItem: 'Q180788', picture: { url: COMMONS, via: 'exact', ref: '208', itemPictures: [COMMONS], item: 'Q180788' } },
      new Map([[COMMONS, { author: 'Ko Hon Chiu Vincent', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null }]]),
    );

    expect(site?.imageUrl).toBe(COMMONS);
    expect(site?.metadata.imageCredit).toMatchObject({ author: 'Ko Hon Chiu Vincent' });
    expect(site?.metadata.wikipediaUrl).toBe('https://en.wikipedia.org/wiki/Bamiyan');
  });

  it('names the item it read the picture, its credit and the article off, for a curator\'s card (#2695)', () => {
    const site = transformRecord(
      sited(),
      { article: 'https://en.wikipedia.org/wiki/Bamiyan', articleItem: 'Q180788', picture: { url: COMMONS, via: 'exact', ref: '208', itemPictures: [COMMONS], item: 'Q180788' } },
    );

    expect(site?.readFrom).toEqual({
      imageUrl: { of: 'Q180788', statement: 'P18' },
      'metadata.imageCredit': { of: 'Q180788', statement: 'P18' },
      'metadata.wikipediaUrl': { of: 'Q180788', statement: 'sitelink' },
    });
    expect(transformRecord(sited())?.readFrom).toEqual({});
  });

  it('names the site\'s own item where its picture or article is no longer stated (#2695)', () => {
    // A picture going to none was read where the item states none, not off UNESCO's site.
    expect(transformRecord(sited(), { article: null, picture: null, item: 'Q180788' })?.readFrom).toEqual({
      imageUrl: { of: 'Q180788', statement: 'P18' },
      'metadata.imageCredit': { of: 'Q180788', statement: 'P18' },
      'metadata.wikipediaUrl': { of: 'Q180788', statement: 'sitelink' },
    });
  });

  it('leaves the credit for the next run when Commons could not answer', () => {
    // Commons could not be reached for this file. The picture still stands —
    // the licence is what it is either way — and the credit is absent rather
    // than invented, which is what `creditToWrite` leaves for the next run.
    const site = transformRecord(
      sited(),
      { article: null, picture: { url: COMMONS, via: 'component', ref: '208-001', itemPictures: [COMMONS] } },
    );

    expect(site?.imageUrl).toBe(COMMONS);
    expect(site?.metadata.imageCredit).toBeUndefined();
  });
});

describe('whether a site is listed in danger', () => {
  it('reads the flag the portal sets on all 58 of them', () => {
    expect(isInDanger(record({ danger: 'True' }))).toBe(true);
  });

  it('reads the dated listing too, so one field emptied cannot end the answer', () => {
    // The flag went unread for four years because it was compared against the
    // number 1 while the portal sends the string "True". `danger_list` is what
    // kept the tag alive through it, and the badge now stands on both.
    expect(isInDanger(record({ danger: 'False', danger_list: 'Y 2003' }))).toBe(true);
  });

  it('leaves a site the source has taken off the list alone', () => {
    // Belize Barrier Reef Reserve System, delisted in 2018: the portal answers
    // `danger: "False"` with an empty `danger_list`, and a site off the list
    // must not be badged as on it.
    expect(isInDanger(record({ id_no: '764', danger: 'False', danger_list: null }))).toBe(false);
  });
});

describe('the row a record becomes', () => {
  it('carries nothing of the inscription: the run writes that to its own tables (#2648)', () => {
    const aleppo = transformRecord(record({
      id_no: '21', name_en: 'Ancient City of Aleppo', danger: 'True', danger_list: 'Y 2013',
      geo_point_2d: { lat: 36.199, lon: 37.163 },
    }));

    expect(Object.keys(aleppo?.metadata ?? {})).not.toEqual(expect.arrayContaining(['inDanger']));
    expect(aleppo?.tags).toEqual([]);
  });
});

describe("a site's components (#1803)", () => {
  it('reads each entry of the list, commas in a name included', () => {
    // Two of Aalto Works' components and one of Tashkent Modernist Architecture's.
    const site = transformRecord(record({
      id_no: '1752',
      name_en: 'Aalto Works',
      components_list: components(
        { name: 'Villa Mairea, Pori', ref: '1752-013', latitude: 61.5974091666, longitude: 21.8745822223 },
        { name: 'Experimental House, Muuratsalo, Jyväskylä', ref: '1752-009', latitude: 62.1147980556, longitude: 25.7450022222 },
        { name: 'Zhemchug Residential Building (Zhemchug, the “Pearl”)', ref: '1766-001', latitude: 41.3026833333, longitude: 69.2672222223 },
      ),
    }));

    expect(site?.locations.map(location => location.name)).toEqual([
      'Villa Mairea, Pori',
      'Experimental House, Muuratsalo, Jyväskylä',
      'Zhemchug Residential Building (Zhemchug, the “Pearl”)',
    ]);
    expect(site?.locations.map(location => location.externalRef)).toEqual(['1752-013', '1752-009', '1766-001']);
  });

  it('reads the list as the dataset writes it, from the export', () => {
    // The Bony Fish Fossils of the Western Limfjord (1758), copied from the export.
    const site = transformRecord(record({
      id_no: '1758',
      components_list: '[{"name": "Hanklit", "ref": "1758-001", "latitude": 56.895649, "longitude": 8.751962}, '
        + '{"name": "Knudeklint", "ref": "1758-002", "latitude": 56.838216, "longitude": 8.964653}]',
    }));

    expect(site?.locations.map(location => [location.name, location.externalRef, location.lat, location.lon])).toEqual([
      ['Hanklit', '1758-001', 56.895649, 8.751962],
      ['Knudeklint', '1758-002', 56.838216, 8.964653],
    ]);
  });

  it('keeps a name the source left empty as empty, and skips an entry with no ref or no point', () => {
    // Via Appia's component 1708-003 has an empty name.
    const site = transformRecord(record({
      components_list: JSON.stringify([
        { name: '', ref: '1708-003', latitude: 41.6718, longitude: 12.7273 },
        { name: 'No ref', ref: '', latitude: 41.6, longitude: 12.7 },
        { name: 'No point', ref: '1708-099', latitude: null, longitude: 12.7 },
      ]),
    }));

    expect(site?.locations).toEqual([expect.objectContaining({ name: '', externalRef: '1708-003' })]);
  });

  it('skips a component at 0°, 0°, where no place stands, in either form of the list (#2766)', () => {
    const json = transformRecord(record({
      components_list: JSON.stringify([
        { name: '', ref: '1708-003', latitude: 41.6718, longitude: 12.7273 },
        { name: 'Read from nothing', ref: '1708-098', latitude: 0, longitude: 0 },
      ]),
    }));
    const former = transformRecord(record({
      components_list: '{name: Villa Mairea, ref: 1752-013, latitude: 61.5974091666, longitude: 21.8745822223}\n'
        + '{name: Read from nothing, ref: 1752-098, latitude: 0, longitude: 0}',
    }));

    expect(json?.locations.map(location => location.externalRef)).toEqual(['1708-003']);
    expect(former?.locations.map(location => location.externalRef)).toEqual(['1752-013']);
  });

  it('still reads the form the dataset wrote before 2026-10-20, commas in a name included', () => {
    const site = transformRecord(record({
      components_list: '{name: Villa Mairea, Pori, ref: 1752-013, latitude: 61.5974091666, longitude: 21.8745822223}\n'
        + '{name: İstisuchay Valley (Southern HNP), ref: 1584bis-017, latitude: 38.4549666667, longitude: 48.6793027778}',
    }));

    expect(site?.locations.map(location => [location.name, location.externalRef])).toEqual([
      ['Villa Mairea, Pori', '1752-013'],
      ['İstisuchay Valley (Southern HNP)', '1584bis-017'],
    ]);
  });

  it("mends the list's typesetting in a component's name, and keeps the site's own name as the list writes it (#1965)", () => {
    // The Rideau Canal (1221) and the Volcanoes of Kamchatka (765bis), as the list writes them.
    const site = transformRecord(record({
      id_no: '1221',
      name_en: 'Rideau Canal,Ottawa',
      components_list: components(
        { name: 'Shoal Tower,Kingston', ref: '1221-005', latitude: 44.2297, longitude: -76.4766 },
        { name: 'Southern Kamchatka" Regional Nature Park (two parcels)', ref: '765bis-005', latitude: 51.5, longitude: 157.2 },
        { name: 'Jebel Barisha [Deirouné]', ref: '1348-004', latitude: 36.2, longitude: 36.6 },
      ),
    }));

    expect(site?.name).toBe('Rideau Canal,Ottawa');
    // Each point keeps its own reference and coordinate: a mended name moves no point.
    expect(site?.locations.map(location => [location.name, location.externalRef, location.lat, location.lon])).toEqual([
      ['Shoal Tower, Kingston', '1221-005', 44.2297, -76.4766],
      ['Southern Kamchatka Regional Nature Park (two parcels)', '765bis-005', 51.5, 157.2],
      ['Jebel Barisha [Deirouné]', '1348-004', 36.2, 36.6],
    ]);
  });

  it("gives a component's name a capital first letter, unless its first word carries one (#2137)", () => {
    // Components of the Rock Art of the Mediterranean Basin (874) and of
    // Samarra Archaeological City (276rev), as the list writes them.
    const site = transformRecord(record({
      components_list: components(
        { name: 'mas de Torres', ref: '874-264', latitude: 41.4129, longitude: 0.0471 },
        { name: 'al-Huwaysilat Upper', ref: '276rev-009', latitude: 34.2945, longitude: 43.7888 },
      ),
    }));

    expect(site?.locations.map(location => location.name)).toEqual(['Mas de Torres', 'al-Huwaysilat Upper']);
  });

  it('fails a site whose list is in neither form, rather than read it as no components', () => {
    expect(() => transformRecord(record({ components_list: 'Carnuntum; Enns' }))).toThrow('Components list is not JSON');
    expect(() => transformRecord(record({ components_list: '{"name": "Carnuntum"}' }))).toThrow('not a list');
  });
});

/** A component name the portal sends decoded twice (#1405). */
describe("a component's name", () => {
  const namesOf = (name: string) =>
    transformRecord(record({
      geo_point_2d: { lat: 59.33, lon: 17.55 },
      components_list: components({ name, ref: '555-002', latitude: 59.3333, longitude: 17.55 }),
    }))?.locations.map(location => location.name);

  it('is read once where the portal decoded it twice', () => {
    // Birka and Hovgården (555): the export sends "HovgÃ¥rden", the bytes c3 a5 of "å" as two characters.
    expect(namesOf('HovgÃ¥rden')).toEqual(['Hovgården']);
  });

  it('is kept where it only looks so, or its bytes are not UTF-8', () => {
    expect(namesOf('Kåfjord')).toEqual(['Kåfjord']);
    expect(namesOf('Ã©tude Ãx')).toEqual(['Ã©tude Ãx']);
  });
});

describe("a site's states parties", () => {
  it('reads the JSON list the dataset writes since 2026-10-20, and the pieces the portal splits it into', () => {
    // 1567 (France and Belgium) and the Silk Roads' 1675, copied from the export.
    expect(parseDelimitedField('["FR", "BE"]')).toEqual(['FR', 'BE']);
    expect(parseDelimitedField(['["Tajikistan"', '"Uzbekistan"', '"Turkmenistan"]']))
      .toEqual(['Tajikistan', 'Uzbekistan', 'Turkmenistan']);
    expect(statesPartiesOf(record({ iso_codes: '["IN"]' }))).toEqual(['IN']);
  });

  it('holds the codes in upper case, and none where the dataset gives none', () => {
    expect(statesPartiesOf(record({ iso_codes: 'fr, be' }))).toEqual(['FR', 'BE']);
    expect(statesPartiesOf(record({ iso_codes: '[]' }))).toBeNull();
    expect(statesPartiesOf(record())).toBeNull();
  });

  it('still reads the forms before it', () => {
    expect(parseDelimitedField('FR,ES')).toEqual(['FR', 'ES']);
    expect(parseDelimitedField(['France', 'Spain'])).toEqual(['France', 'Spain']);
    expect(parseDelimitedField(undefined)).toEqual([]);
  });

  it('fails a list that is not well-formed JSON, rather than write it as a country', () => {
    expect(() => parseDelimitedField('["FR"')).toThrow();
    expect(() => parseDelimitedField(['["France"', '"Belgium"'])).toThrow();
  });
});
