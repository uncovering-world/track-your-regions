/**
 * The draw of a city's quality review (#3286): how large each stratum's sample is, that the seeded draw is the same
 * for the same seed, which places of the lists stand in the survey circle, and which verdicts a gold place takes from
 * gold:compare and gold:view.
 */
import { describe, expect, it } from 'vitest';
import type { Alignment } from '../compare/align.js';
import type { CityReport, FieldReport } from '../compare/report.js';
import type { CatalogueSubject } from '../compare/types.js';
import type { ListRow, RegionList } from '../publicReads.js';
import type { GoldSubject } from '../validate.js';
import type { ViewCheck } from '../view/check.js';
import { VIEW_CHECKS } from '../view/view.js';
import { drawIds, drawStrata, goldJudgements, listedPlaces, sampleSize, Z_95, type GoldOutcomes } from './draw.js';

/** Rome's survey circle (db/catalogue-coverage/regions.jsonl). */
const ROME = { lat: 41.9, lon: 12.49, radius_km: 35 };

function row(id: number, kind: string, at: { lat: number; lon: number } | null = { lat: 41.9, lon: 12.49 }, extra: Partial<ListRow> = {}): ListRow {
  return { id, name: `Place ${id}`, kind_id: 5, kind_name: kind, latitude: at?.lat ?? null, longitude: at?.lon ?? null, image_url: null, gone: false, in_danger: false, danger_since: null, ...extra };
}

function list(id: number, parts: Partial<Omit<RegionList, 'id' | 'name'>>): RegionList {
  return { id, name: `Region ${id}`, head: [], tail: [], noLonger: [], ...parts };
}

describe('sampleSize', () => {
  it('sizes a stratum for ±15 points at 95% with the finite population correction', () => {
    expect(sampleSize(105)).toBe(31);
    expect(sampleSize(67)).toBe(27);
    expect(sampleSize(23)).toBe(16);
    expect(sampleSize(1_000_000)).toBe(43);
  });

  it('reviews a stratum no larger than its sample in full', () => {
    expect(sampleSize(0)).toBe(0);
    expect(sampleSize(1)).toBe(1);
    expect(sampleSize(2)).toBe(2);
    expect(sampleSize(5)).toBe(5);
  });

  it('holds every stratum\'s 95% interval to ±15 points at the widest share', () => {
    for (let population = 2; population <= 400; population += 1) {
      const n = sampleSize(population);
      expect(n, `a stratum of ${population}`).toBeLessThanOrEqual(population);
      const halfWidth = Z_95 * Math.sqrt((0.25 / n) * ((population - n) / (population - 1)));
      expect(halfWidth, `a stratum of ${population}`).toBeLessThanOrEqual(0.15);
    }
  });
});

describe('drawIds', () => {
  const ids = Array.from({ length: 105 }, (_, at) => 1000 + at * 7);

  it('draws the same places for the same seed, whatever order the ids come in', () => {
    const drawn = drawIds(ids, 31, 42);
    expect(drawn).toHaveLength(31);
    expect(new Set(drawn).size).toBe(31);
    expect(drawn.every((id) => ids.includes(id))).toBe(true);
    expect(drawn).toEqual([...drawn].sort((a, b) => a - b));
    expect(drawIds([...ids].reverse(), 31, 42)).toEqual(drawn);
  });

  it('draws other places for another seed', () => {
    expect(drawIds(ids, 31, 43)).not.toEqual(drawIds(ids, 31, 42));
  });
});

describe('listedPlaces', () => {
  it('keeps the places in the circle and a row nothing places outside it, and drops the rest', () => {
    const places = listedPlaces([list(1, {
      head: [
        row(1, 'Archaeology'),
        row(2, 'Archaeology', { lat: 42.1, lon: 12.49 }), // about 22 km north: inside
        row(3, 'Archaeology', { lat: 42.42, lon: 12.1 }), // Viterbo's side, about 67 km: outside
        row(4, 'World Heritage Sites', null),
        row(5, 'World Heritage Sites', null, { focus: { anchorPoint: [12.1, 42.42] } }),
        row(6, 'World Heritage Sites', null, { focus: { anchorPoint: [12.48, 41.89] } }),
      ],
    })], ROME);
    expect(places.map((place) => place.row.id).sort()).toEqual([1, 2, 4, 6]);
    expect(places.find((place) => place.row.id === 6)?.point).toBeNull();
  });

  it('takes a place once, in the first section that shows it, and marks one any list shows as no longer there', () => {
    const places = listedPlaces([
      list(2, { tail: [row(1, 'Places of worship')], noLonger: [row(2, 'Museums')] }),
      list(1, { head: [row(1, 'Places of worship'), row(2, 'Places of worship')], noLonger: [row(3, 'Places of worship')] }),
    ], ROME);
    const of = (id: number) => places.find((place) => place.row.id === id)!;
    expect(of(1)).toMatchObject({ section: 'head', stratum: 'head', region: 'Region 1', noLongerThere: false });
    expect(of(2)).toMatchObject({ section: 'head', stratum: 'head', noLongerThere: true });
    expect(of(3)).toMatchObject({ section: 'noLonger', stratum: 'noLonger:Places of worship', noLongerThere: true });
  });
});

describe('drawStrata', () => {
  const lists = [list(1, {
    head: Array.from({ length: 50 }, (_, at) => row(at + 1, 'Squares & streets')),
    tail: [
      ...Array.from({ length: 105 }, (_, at) => row(1000 + at, 'Places of worship')),
      ...Array.from({ length: 3 }, (_, at) => row(2000 + at, 'Archaeology', null)),
    ],
  })];

  it('reviews the head in full and samples each other stratum, the head first', () => {
    const { strata, drawn } = drawStrata(listedPlaces(lists, ROME), 7);
    expect(strata).toEqual([
      { stratum: 'head', population: 50, drawn: 50, without_point: 0 },
      { stratum: 'tail:Archaeology', population: 3, drawn: 3, without_point: 3 },
      { stratum: 'tail:Places of worship', population: 105, drawn: 31, without_point: 0 },
    ]);
    expect(drawn).toHaveLength(84);
  });

  it('draws the same sheet for the same seed, and another for another', () => {
    const ids = (seed: number) => drawStrata(listedPlaces(lists, ROME), seed).drawn.map((place) => place.row.id);
    expect(ids(7)).toEqual(ids(7));
    expect(ids(8)).not.toEqual(ids(7));
  });
});

describe('goldJudgements', () => {
  const subject = (slug: string): GoldSubject => ({ key: `rome/${slug}`, city: 'rome', slug, file: `${slug}.yaml`, data: {} as GoldSubject['data'] });
  const place = (id: number): CatalogueSubject => ({
    sort: 'place', id, name: `Place ${id}`, names: [], ids: { wikidata: [], whc: [], osm: [] }, point: null, statements: {}, kinds: {},
  });
  const field = (name: string, cases: FieldReport['cases']): FieldReport => ({ name, goldClass: 'strict', counts: {} as FieldReport['counts'], cases });
  const check = (name: string, cases: ViewCheck['cases']): ViewCheck => ({ name, field: '', goldClass: 'strict', counts: { agree: 0, differ: 0, missing: 0 }, cases, declared: true, apart: [], notes: [] });
  const said = { goldSays: 'g', catalogueSays: 'c' };
  const shown = { goldSays: 'g', viewShows: 'v' };

  const alignment: Alignment = {
    found: [{ gold: subject('pantheon'), catalogue: place(1), by: 'wikidata' }, { gold: subject('trevi'), catalogue: place(2), by: 'wikidata' }],
    shared: [{ gold: subject('trevi-basin'), with: subject('trevi'), catalogue: place(2) }],
    otherShape: [], missing: [],
    goldOf: new Map([['place:1', 'rome/pantheon'], ['place:2', 'rome/trevi'], ['place:3', 'world/elsewhere']]),
  };
  const outcomes: GoldOutcomes = {
    city: 'rome',
    alignment,
    compare: {
      kinds: field('kinds', [{ gold: 'pantheon', outcome: 'agree', ...said }, { gold: 'trevi', outcome: 'differ', ...said }]),
      fields: [field('location', [{ gold: 'pantheon', outcome: 'review', ...said }, { gold: 'pantheon in places-of-worship', outcome: 'differ', ...said }])],
    } as CityReport,
    view: [
      check(VIEW_CHECKS.name, [{ gold: 'pantheon', outcome: 'agree', ...shown }]),
      check(VIEW_CHECKS.whole, [{ gold: 'pantheon', outcome: 'agree', ...shown }, { gold: 'pantheon', outcome: 'missing', ...shown }]),
      check(VIEW_CHECKS.listed, [{ gold: 'trevi', outcome: 'agree', ...shown }]),
    ],
  };

  it('takes an agreement as right, a review as can\'t tell, a disagreement as wrong, and no case as not judged', () => {
    const { gold, checks } = goldJudgements(1, outcomes);
    expect(gold).toBe('rome/pantheon');
    expect(checks.one_place).toEqual({ verdict: 'right', source: 'gold:compare', note: null });
    expect(checks.kind).toEqual({ verdict: 'right', source: 'gold:compare', note: null });
    expect(checks.name).toEqual({ verdict: 'right', source: 'gold:view', note: null });
    expect(checks.pin).toMatchObject({ verdict: 'cant_tell', source: 'gold:compare' });
    expect(checks.whole).toEqual({ verdict: 'wrong', source: 'gold:view', note: 'the gold says g; the traveller sees v' });
    expect(checks.picture).toEqual({ verdict: null, source: null, note: null });
    expect(checks.no_longer_there.verdict).toBeNull();
  });

  it('leaves a pin to the reviewer where only one side holds a point, a place drawn by its outline', () => {
    const outline: GoldOutcomes = {
      ...outcomes,
      compare: { ...outcomes.compare, fields: [field('location', [{ gold: 'pantheon', outcome: 'only in the gold', ...said }])] } as CityReport,
    };
    expect(goldJudgements(1, outline).checks.pin).toEqual({ verdict: null, source: null, note: null });
    const moved: GoldOutcomes = {
      ...outcomes,
      compare: { ...outcomes.compare, fields: [field('location', [{ gold: 'pantheon', outcome: 'differ', ...said }])] } as CityReport,
    };
    expect(goldJudgements(1, moved).checks.pin.verdict).toBe('wrong');
  });

  it('judges a place that holds two gold subjects as one wrong on being one place', () => {
    const { checks } = goldJudgements(2, outcomes);
    expect(checks.one_place).toEqual({ verdict: 'wrong', source: 'gold:compare', note: 'holds trevi, trevi-basin as one place' });
    expect(checks.kind.verdict).toBe('wrong');
    expect(checks.no_longer_there.verdict).toBe('right');
  });

  it('leaves every verdict to the reviewer on a place the city\'s gold did not find', () => {
    for (const id of [3, 4]) {
      const { checks } = goldJudgements(id, outcomes);
      expect(Object.values(checks).every((judgement) => judgement.verdict === null)).toBe(true);
    }
    expect(goldJudgements(3, outcomes).gold).toBe('world/elsewhere');
    expect(goldJudgements(4, outcomes).gold).toBeNull();
  });
});
