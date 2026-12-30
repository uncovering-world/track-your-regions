import { describe, expect, it } from 'vitest';
import type { CommemoratedSubject } from '@tyr/shared/commemorates';
import { Experience, ExperienceDetail } from '../../api/responses/experiences.js';
import {
  creditOf, experienceDetailOf, experienceOf, treasureOf, type ExperienceDetailRow, type ExperienceListRow, type TreasureRow,
  withoutLastYears,
} from './experienceAnswerRows.js';

/** The Acropolis's one kind, as `placeKindsSql` builds it. */
const ACROPOLIS_IN_ARCHAEOLOGY = {
  kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, type: 'site', source_id: 5, external_id: 'Q131013',
  source_membership: 'present' as const,
};

/** The Acropolis of Athens as the by-id read's driver hands it over. */
const ACROPOLIS: ExperienceDetailRow = {
  id: 14723, source_id: 5, external_id: 'Q131013', name: 'Acropolis of Athens', name_local: { el: 'Ακρόπολη Αθηνών' },
  subtitle: null, description: 'citadel on a rocky outcrop above Athens', description_source: null, description_adapted: false, type: 'site',
  leaf_region_names: ['Attica'], image_url: null, image_credit: null, metadata: { sitelinks: 120 }, date_inscribed: '1987',
  article_name: null,
  created_at: new Date('2026-09-13T10:00:00.000Z'), updated_at: new Date('2026-09-14T11:30:00.000Z'),
  source_membership: 'present', gone: false, missing_since: null, longitude: 23.7263, latitude: 37.9715, focus: null,
  shape: 'point', pin: [23.7263, 37.9715], extent: null, shape_min_zoom: null, shape_by: 'kinds', holds_line: false,
  boundary_geojson: { type: 'MultiPolygon', coordinates: [[[[23.72, 37.97], [23.73, 37.97], [23.73, 37.98], [23.72, 37.97]]]] },
  area_km2: 0.03, outline: { origin: 'osm', objects: ['way/1'], licence: null, by_curator: false }, outline_claimed: false, kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, source_name: 'Archaeology',
  source_description: null, kinds: [ACROPOLIS_IN_ARCHAEOLOGY],
  part_of_id: null, part_of_name: null, part_of_places: null, part_of_listed: null, part_of_kind_id: null, part_of_regions: null,
  has_own_pin: true,
  leaf_count: null,
  cast_group: false,
  lies_within: [],
  holds_within: [],
  replaced_by: [],
  replaces: [],
  square: false,
  time: null,
  address: null, address_en: null, address_from_map: false, address_typed: false,
};

describe('experienceDetailOf', () => {
  it('answers an object the schema accepts, its timestamps as ISO strings', () => {
    const detail = experienceDetailOf(ACROPOLIS, []);
    expect(detail.created_at).toBe('2026-09-13T10:00:00.000Z');
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(detail))).success).toBe(true);
  });

  it("serves a line's pin on its deck and the frame of its line, with no coordinate of its own", () => {
    // The Øresund Bridge once its own line took its coordinate (ADR-0218 decision 5).
    const oresund = experienceDetailOf({
      ...ACROPOLIS, shape: 'line', pin: [12.8143, 55.5679], extent: [12.7493, 55.5641, 12.8794, 55.5718], shape_min_zoom: 6.3164,
    }, []);
    expect(oresund).toMatchObject({ shape: 'line', pin: [12.8143, 55.5679], extent: [12.7493, 55.5641, 12.8794, 55.5718], shape_min_zoom: 6.5 });
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(oresund))).success).toBe(true);
  });

  it('does not serve a column the schema does not name', () => {
    const detail = experienceDetailOf({ ...ACROPOLIS, tags: ['acropolis'] } as ExperienceDetailRow, []);
    expect(detail).not.toHaveProperty('tags');
  });

  it('names the site a part belongs to and the point its card opens it at, and nothing for a place of its own', () => {
    expect(experienceDetailOf(ACROPOLIS, []).part_of).toBeNull();
    const karnak = experienceDetailOf({
      ...ACROPOLIS, part_of_id: 153, part_of_name: 'Ancient Thebes with its Necropolis', part_of_places: 2,
      part_of_listed: true, part_of_kind_id: 1, part_of_regions: [],
    }, []);
    expect(karnak.part_of).toEqual({
      id: 153, name: 'Ancient Thebes with its Necropolis', places: 2, listed: true, kind_id: 1, regions: [],
    });
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(karnak))).success).toBe(true);
  });

  it('says what a place stands on and what stands on it, as the column and the square read them (#2125)', () => {
    const column = experienceDetailOf({
      ...ACROPOLIS,
      lies_within: [
        { id: 41138, name: 'Palace Square', square: true, basis: 'point', kind_id: 9, regions: [] },
        { id: 40241, name: 'Historic Centre of Saint Petersburg', square: false, basis: 'point', kind_id: null, regions: [] },
      ],
    }, []);
    expect(column.lies_within.map(outer => outer.name)).toEqual(['Palace Square', 'Historic Centre of Saint Petersburg']);
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(column))).success).toBe(true);
    const square = experienceDetailOf({
      ...ACROPOLIS, square: true, holds_within: [{ id: 11642, name: 'Alexander Column', kind_id: 6, regions: [] }],
    }, []);
    expect(square).toMatchObject({ square: true, holds_within: [{ id: 11642, name: 'Alexander Column' }] });
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(square))).success).toBe(true);
  });

  it('serves whom the place commemorates off its line, and none where it holds none (#2144, #2650)', () => {
    // The Lincoln Memorial (Q213559) commemorates Abraham Lincoln (Q91), read from its statement.
    const lincoln = {
      item: 'Q91', label: 'Abraham Lincoln', articleUrl: 'https://en.wikipedia.org/wiki/Abraham_Lincoln',
      readFrom: 'statement' as const, statement: 'Q213559$0a1b2c3d-0000-4000-8000-000000000001',
    };
    const memorial = experienceDetailOf(ACROPOLIS, [], undefined, { commemorates: { value: { via: 'commemorates', subjects: [lincoln] }, sourceIds: [6] } });
    expect(memorial.commemorates).toEqual([
      { qid: 'Q91', label: 'Abraham Lincoln', article_url: 'https://en.wikipedia.org/wiki/Abraham_Lincoln', role: null },
    ]);
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(memorial))).success).toBe(true);
    expect(experienceDetailOf(ACROPOLIS, []).commemorates).toEqual([]);
    // India Gate under a curator's word that it commemorates nobody the runs name.
    expect(experienceDetailOf(ACROPOLIS, [], undefined, { commemorates: { value: { via: 'curator', subjects: [] }, sourceIds: [] } }).commemorates)
      .toEqual([]);
  });

  it('says when a part of a World Heritage site joined the List, and nothing on any other place (#3560)', () => {
    const gracehill = experienceDetailOf({ ...ACROPOLIS, date_inscribed: null }, [], undefined, {}, [], undefined, { year: 2024, with_site: false });
    expect(gracehill).toMatchObject({ date_inscribed: null, joined_list: { year: 2024, with_site: false } });
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(gracehill))).success).toBe(true);
    expect(experienceDetailOf(ACROPOLIS, []).joined_list).toBeNull();
  });

  it('says what a person did at their marker, and an empty list where no run has read it (ADR-0277)', () => {
    const ada = { item: 'Q7259', label: 'Ada Lovelace', articleUrl: null, readFrom: 'map-tag' as const };
    const plaque = (subject: CommemoratedSubject, via: 'map-subject' | 'curator' = 'map-subject') =>
      experienceDetailOf(ACROPOLIS, [], undefined, { commemorates: { value: { via, subjects: [subject] }, sourceIds: [14] } });
    const read = plaque({ ...ada, acts: ['lived'], near: true, fromYear: 1843, untilYear: 1852 });
    expect(read.commemorates).toEqual([{ qid: 'Q7259', label: 'Ada Lovelace', article_url: null, role: null, acts: ['lived'], near: true, from_year: 1843, until_year: 1852 }]);
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(read))).success).toBe(true);
    expect(plaque(ada).commemorates).toMatchObject([{ acts: [], near: false }]);
    // A curator's own list says what they did there where the curator did, and else whom alone.
    expect(plaque({ ...ada, readFrom: undefined, acts: ['died'], near: false }, 'curator').commemorates[0]).toMatchObject({ acts: ['died'], near: false });
    expect(plaque({ ...ada, readFrom: undefined }, 'curator').commemorates[0]).not.toHaveProperty('acts');
  });

  it('says a curator typed the inscription only where one did (ADR-0279)', () => {
    const typed = experienceDetailOf({ ...ACROPOLIS, inscription_typed: true }, []);
    expect(typed.inscription_typed).toBe(true);
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(typed))).success).toBe(true);
    expect(experienceDetailOf({ ...ACROPOLIS, inscription_typed: false }, [])).not.toHaveProperty('inscription_typed');
  });

  it('serves the form a figure is shown in where the line says one (#2485)', () => {
    // The Lady Godiva equestrian statue (Q17540305) depicts Lady Godiva (Q106077) as an equestrian (Q2730732).
    const godiva = { item: 'Q106077', label: 'Lady Godiva', articleUrl: null, role: 'equestrian' };
    const statue = experienceDetailOf(ACROPOLIS, [], undefined, { depicts: { value: { via: 'depicts', subjects: [godiva] }, sourceIds: [3] } });
    expect(statue.depicts).toEqual([{ qid: 'Q106077', label: 'Lady Godiva', article_url: null, role: 'equestrian' }]);
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(statue))).success).toBe(true);
  });

  it('serves each kind of the place by its declared keys only', () => {
    const detail = experienceDetailOf({
      ...ACROPOLIS, kinds: [{ ...ACROPOLIS_IN_ARCHAEOLOGY, admission: 'admitted' } as typeof ACROPOLIS_IN_ARCHAEOLOGY],
    }, []);
    expect(detail.kinds).toEqual([ACROPOLIS_IN_ARCHAEOLOGY]);
  });
});

/** The Acropolis as a region's list reads it. */
const ACROPOLIS_ROW: ExperienceListRow = {
  id: 14723, name: 'Acropolis of Athens', subtitle: null, type: 'site',
  kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, kinds: null,
  image_url: null, image_credit: null, latitude: 37.9715, longitude: 23.7263, focus: null,
  in_danger: false, danger_since: null, location_count: 1, cast_group: false, has_parts: false, leaf_count: null, part_of: null, treasure_count: 0, finds_count: 6,
  person_known_worldwide: false, marked_lives: null, source_membership: 'present', gone: false, missing_since: null, is_new: false,
  address: null, address_en: null, address_from_map: false, address_typed: false,
};

/** A place Famous people's places holds, on its row under another kind: a house that is a museum too. */
const LIFE_ROW: ExperienceListRow = {
  ...ACROPOLIS_ROW,
  kinds: [ACROPOLIS_IN_ARCHAEOLOGY, { ...ACROPOLIS_IN_ARCHAEOLOGY, kind_id: 11, kind_name: "Famous people's places", kind_priority: 11, type: 'residence', source_id: 14 }],
};

describe('experienceOf', () => {
  it('writes the curator-only rejection keys as absent for a reader', () => {
    const wire = JSON.parse(JSON.stringify(experienceOf(ACROPOLIS_ROW)));
    expect(wire).not.toHaveProperty('is_rejected');
    // No kind offered to this caller is an empty list, never a missing key.
    expect(wire.kinds).toEqual([]);
    expect(Experience.safeParse(wire).success).toBe(true);
    // A place that is not a whole pays no bytes for a frame it has none of.
    expect(wire).not.toHaveProperty('focus');
  });

  it('says whose life a marker marks, the years only where they are known, and nothing on any other row (ADR-0280)', () => {
    const life = { qid: 'Q7312', label: 'Franz Schubert', description: null, acts: ['died' as const], near: false, from_year: null, until_year: 1828 };
    const marker = experienceOf({ ...LIFE_ROW, marked_lives: [life] });
    expect(marker.marked_lives).toEqual([{ qid: 'Q7312', label: 'Franz Schubert', acts: ['died'], near: false, until_year: 1828 }]);
    expect(Experience.safeParse(JSON.parse(JSON.stringify(marker))).success).toBe(true);
    expect(experienceOf({ ...LIFE_ROW, marked_lives: null })).not.toHaveProperty('marked_lives');
  });

  it('gives the address on the row and on the card alike, in English and as the map\'s only where it is (ADR-0312)', () => {
    const pushkin = { address: 'Галерная улица 53', address_en: null, address_from_map: true };
    const pirosmani = { address: 'ნიკო ფიროსმანის ქუჩა 29', address_en: 'Niko Pirosmani Street 29', address_from_map: false };
    for (const [held, sent] of [
      [pushkin, { text: 'Галерная улица 53', from_map: true }],
      [pirosmani, { text: 'ნიკო ფიროსმანის ქუჩა 29', text_en: 'Niko Pirosmani Street 29' }],
    ] as const) {
      const row = experienceOf({ ...LIFE_ROW, ...held });
      const card = experienceDetailOf({ ...ACROPOLIS, ...held }, []);
      expect(row.address).toStrictEqual(sent);
      expect(card.address).toStrictEqual(sent);
      expect(Experience.safeParse(JSON.parse(JSON.stringify(row))).success).toBe(true);
      expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(card))).success).toBe(true);
    }
    // A curator's word says so, "none" too, on the row and on the card (#1193).
    for (const [address, sent] of [['c/o Freud', { address: { text: 'c/o Freud' }, address_typed: true }], [null, { address_typed: true }]] as const) {
      const row = experienceOf({ ...LIFE_ROW, address, address_typed: true });
      const card = experienceDetailOf({ ...ACROPOLIS, address, address_typed: true }, []);
      expect(row).toMatchObject(sent);
      expect(card).toMatchObject(sent);
      expect('address' in row).toBe(address !== null);
      expect(Experience.safeParse(JSON.parse(JSON.stringify(row))).success).toBe(true);
      expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(card))).success).toBe(true);
    }
    expect(experienceOf(LIFE_ROW)).not.toHaveProperty('address_typed');
    expect(experienceOf(LIFE_ROW)).not.toHaveProperty('address');
    expect(experienceDetailOf(ACROPOLIS, [])).not.toHaveProperty('address');
    // As of a year it stood elsewhere, today's address is another place's.
    expect(experienceOf({ ...LIFE_ROW, ...pushkin, stood_at: { longitude: 30.3, latitude: 59.9 } })).not.toHaveProperty('address');
  });

  it('says nothing of a life on a place Famous people\'s places does not hold', () => {
    const life = { qid: 'Q7312', label: 'Franz Schubert', description: null, acts: ['died' as const], near: false, from_year: null, until_year: 1828 };
    const row = experienceOf({ ...ACROPOLIS_ROW, kinds: [ACROPOLIS_IN_ARCHAEOLOGY], marked_lives: [life], person_known_worldwide: true });
    expect(row).not.toHaveProperty('marked_lives');
    expect(row).not.toHaveProperty('person_known_worldwide');
  });

  it('says who a marked person was, and the place\'s own read says it whole (#3363)', () => {
    const description = 'Austrian dramatist and poet (1791-1872)';
    const life = { qid: 'Q154438', label: 'Franz Grillparzer', description, acts: ['lived' as const], near: false, from_year: 1812, until_year: 1813 };
    const row = experienceOf({ ...LIFE_ROW, marked_lives: [life] });
    expect(row.marked_lives?.[0].who).toBe('Austrian dramatist and poet');
    expect(Experience.safeParse(JSON.parse(JSON.stringify(row))).success).toBe(true);
    const subject = { item: 'Q154438', label: 'Franz Grillparzer', articleUrl: null, description, acts: ['lived' as const], near: false };
    const card = experienceDetailOf(ACROPOLIS, [], undefined, { commemorates: { value: { via: 'map-subject', subjects: [subject] }, sourceIds: [14] } });
    expect(card.commemorates[0].description).toBe(description);
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(card))).success).toBe(true);
  });

  it.each([
    ['Israeli politician, prime minister of Israel (1948–1953, 1955–1963) - (born1886–1973)', 'Israeli politician, prime minister of Israel'],
    ['Swiss physician and alchemist (c. 1493–1541)', 'Swiss physician and alchemist'],
    ['Prime Minister of India from 1947 to 1964', 'Prime Minister of India from 1947 to 1964'],
    ['German politician, Chancellor of West Germany (1949–1963), Zentrum and CDU', 'German politician, Chancellor of West Germany (1949–1963), Zentrum and CDU'],
    ['composer (Baroque)', 'composer (Baroque)'],
    ['(1791–1872)', ''],
  ])('leaves the last years in brackets out of "%s"', (description, short) => {
    expect(withoutLastYears(description)).toBe(short);
  });

  it('says that a person is known worldwide only where the row marks one who is (ADR-0277)', () => {
    const plaque = experienceOf({ ...LIFE_ROW, person_known_worldwide: true });
    expect(plaque.person_known_worldwide).toBe(true);
    expect(Experience.safeParse(JSON.parse(JSON.stringify(plaque))).success).toBe(true);
    for (const said of [false, null]) {
      expect(experienceOf({ ...LIFE_ROW, person_known_worldwide: said })).not.toHaveProperty('person_known_worldwide');
    }
  });

  it("leaves the card's keys to the place's own read, and each kind's source id with them (#657)", () => {
    const wire = JSON.parse(JSON.stringify(experienceOf({
      ...ACROPOLIS_ROW, kinds: [{ ...ACROPOLIS_IN_ARCHAEOLOGY, fame: 0.98 }],
    })));
    for (const key of ['external_id', 'description', 'description_source', 'description_adapted', 'leaf_region_names', 'created_at']) {
      expect(wire).not.toHaveProperty(key);
    }
    expect(wire.kinds).toHaveLength(1);
    expect(wire.kinds[0]).not.toHaveProperty('external_id');
    expect(wire.kinds[0]).toMatchObject({ kind_id: ACROPOLIS_IN_ARCHAEOLOGY.kind_id, source_id: ACROPOLIS_IN_ARCHAEOLOGY.source_id, fame: 0.98 });
    expect(Experience.safeParse(wire).success).toBe(true);
  });

  it("sends a credit's Commons file page only where the picture does not name it, and six decimals (#657)", () => {
    const picture = 'http://commons.wikimedia.org/wiki/Special:FilePath/Acropolis%20of%20Athens.jpg';
    const credit = {
      author: 'A. Savin', license: 'FAL', licenseUrl: 'http://artlibre.org/licence/lal/en', attributionRequired: true,
    };
    const onCommons = JSON.parse(JSON.stringify(experienceOf({
      ...ACROPOLIS_ROW, image_url: picture, latitude: 37.971532899999995, longitude: 23.725749600000002,
      image_credit: { ...credit, detailsUrl: 'https://commons.wikimedia.org/wiki/File:Acropolis_of_Athens.jpg' },
    })));
    expect(onCommons.image_credit).toEqual(credit);
    expect(onCommons).toMatchObject({ latitude: 37.971533, longitude: 23.72575 });
    expect(Experience.safeParse(onCommons).success).toBe(true);

    const elsewhere = experienceOf({
      ...ACROPOLIS_ROW, image_url: picture, image_credit: { ...credit, detailsUrl: 'https://example.org/acropolis' },
    });
    expect(elsewhere.image_credit).toMatchObject({ detailsUrl: 'https://example.org/acropolis' });
  });

  it('sends a whole with no coordinate and the frame of its places (#2122)', () => {
    // Seville's site is the cathedral, the Alcázar and the Archivo de Indias:
    // its row is framed by the three, and stands at none of them.
    const seville = { bbox: [-5.993096, 37.383833, -5.991556, 37.385742], anchorPoint: [-5.992326, 37.384788] };
    const row = {
      ...ACROPOLIS_ROW, id: 1175, name: 'Cathedral, Alcázar and Archivo de Indias in Seville', has_parts: true, leaf_count: 3,
      longitude: null, latitude: null, focus: { ...seville, extra: 1 } as unknown as ExperienceListRow['focus'],
    };
    const wire = JSON.parse(JSON.stringify(experienceOf(row)));
    expect(wire).toMatchObject({ longitude: null, latitude: null, focus: seville, leaf_count: 3 });
    expect(wire.focus).not.toHaveProperty('extra');
    expect(Experience.safeParse(wire).success).toBe(true);
  });
});

describe('creditOf', () => {
  it('keeps whether Commons says the credit is owed, so a reader drops one it is not', () => {
    expect(creditOf({ author: null, license: 'No restrictions', licenseUrl: null, detailsUrl: null, attributionRequired: false }))
      .toEqual({ author: null, license: 'No restrictions', licenseUrl: null, detailsUrl: null, attributionRequired: false });
  });
});

describe('treasureOf', () => {
  it('serves a stored credit by its declared keys only, and the made date and find spot as read', () => {
    const work = treasureOf({
      id: 3452, external_id: 'Q1126741', name: 'Mask of Agamemnon', treasure_type: 'funerary mask', artists: [], attributed_artists: [],
      artists_curated: false, made: { year: -1600, month: null, day: null, span: null, circa: true }, curated_fields: [], venue_count: 1, venues: null, image_url: null, sitelinks_count: 40,
      is_iconic: true,
      image_credit: { author: 'A photographer', license: 'CC BY 2.0', licenseUrl: null, detailsUrl: null, fetchedAt: '2026-09-13' },
      found_at: { qid: 'Q131594', label: 'Mycenae' },
      found_at_site: null,
      from_site: null,
      kind_ids: [5],
      wikipedia_url: 'https://en.wikipedia.org/wiki/Mask_of_Agamemnon',
      here_today: true,
      left_at: null,
      tickable: true,
    } as TreasureRow);
    expect(work.image_credit).toEqual({ author: 'A photographer', license: 'CC BY 2.0', licenseUrl: null, detailsUrl: null, attributionRequired: null });
    expect(work.found_at).toEqual({ qid: 'Q131594', label: 'Mycenae' });
    expect(work.made).toEqual({ year: -1600, month: null, day: null, span: null, circa: true });
    expect(work.wikipedia_url).toBe('https://en.wikipedia.org/wiki/Mask_of_Agamemnon');
  });
});

describe("what each kind calls a place (ADR-0331)", () => {
  const kind = (kind_id: number, kind_name: string) => ({
    kind_id, kind_name, kind_priority: kind_id, type: null, source_id: 1, external_id: 'Q1', source_membership: 'present' as const,
  });
  const MANOR: ExperienceDetailRow = {
    ...ACROPOLIS, name: 'Where Isaac Newton was born', kinds: [kind(6, 'Monuments & memorials'), kind(11, "Famous people's places")],
    naming_lives: [{ label: 'Isaac Newton', acts: ['born'], near: false }],
  };
  const named = (row: ExperienceDetailRow) => experienceDetailOf(row, []).kinds.map(entry => entry.place_name);

  it("is said of Famous people's places alone, where the place's name says only what happened there", () => {
    expect(named(MANOR)).toEqual([undefined, 'Isaac Newton: born here']);
    const detail = experienceDetailOf(MANOR, []);
    expect(detail.name).toBe('Where Isaac Newton was born');
    expect(ExperienceDetail.safeParse(JSON.parse(JSON.stringify(detail))).success).toBe(true);
    const listed = experienceOf(MANOR as unknown as ExperienceListRow);
    expect(listed.kinds.map(entry => entry.place_name)).toEqual([undefined, 'Isaac Newton: born here']);
  });

  it('is left out where it is the own name: a house with a name, a marker, and a place nobody is named at', () => {
    expect(named({ ...MANOR, name: 'Woolsthorpe Manor' })).toEqual([undefined, undefined]);
    expect(named({ ...MANOR, name: 'Isaac Newton: born here' })).toEqual([undefined, undefined]);
    expect(named({ ...MANOR, naming_lives: null })).toEqual([undefined, undefined]);
  });
});
