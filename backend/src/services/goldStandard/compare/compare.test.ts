/**
 * The comparison of the catalogue with the gold (#3249), on a small Berlin and a
 * catalogue written by hand: how subjects are aligned, how a field is judged by
 * its class, and what the report says was not compared. Rome's own gold is read
 * whole against an empty catalogue, so every statement it holds goes through the
 * comparison's reading.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readCoverageFiles } from '../../catalogueCoverage/files.js';
import { repoFile } from '../../../testSupport/repoFile.js';
import { WHOLE_GOLD_MS, wholeGold } from '../../../testSupport/wholeGold.js';
import { endsAgree } from '../edtf.js';
import { goldRegistry } from '../registry.js';
import { validateGold, type GoldRead, type GoldSubject } from '../validate.js';
import { align, foldName, goldPoint, nameSimilarity } from './align.js';
import { commonsFile, edtfEnd, madeStatement, makerStatement, periodOf, workOf } from './catalogue.js';
import { compareField, goldStatements } from './fields.js';
import { compareCity, expectedWithin, renderCityReport, table, type Case, type FieldReport } from './report.js';
import type { CatalogueSubject } from './types.js';

const coverage = readCoverageFiles(repoFile('db', 'catalogue-coverage'));
const registry = goldRegistry();
const liveOf = (form: string): Set<string> => new Set(coverage.kinds.filter((kind) => kind.status === 'live' && kind.form === form).map((kind) => kind.slug));
const LIVE = { place: liveOf('place'), work: liveOf('work') };
const SITE = 'https://www.smb.museum/';

const BERLIN: Record<string, string> = {
  'city.yaml': 'complete: false\nfields: {name: 1, alias: 1, shape: 1, location: 1, part_of: 1, within: 1, maker: 2, held_at: 1, iconic: 1, picture: 1, construction: 1, type: 1, listed: 1}\n',
  'museum-island.yaml': `subject: place
expectation: museum-island
ids: {wikidata: Q151963}
statements:
  name: [{value: Museum Island, lang: en}, {value: Museumsinsel, lang: de}]
  alias: [Spree Island]
  shape: area
  location: {lat: 52.5169, lon: 13.4019}
kinds:
  world-heritage: {type: cultural, listed: {from: "1999"}}
sources: [${SITE}]
`,
  'neues-museum.yaml': `subject: place
expectation: neues-museum
ids: {wikidata: Q157316}
statements:
  name: Neues Museum
  shape: point
  location: {lat: 52.52, lon: 13.3978}
  part_of: {value: museum-island, role: component}
  construction: {from: "1843", until: "1855"}
kinds:
  archaeology: {}
sources: [${SITE}]
`,
  'pergamon-museum.yaml': `subject: place
expectation: pergamon-museum
ids: {wikidata: Q157298}
statements:
  name: Pergamon Museum
  shape: point
  location: {lat: 52.5212, lon: 13.3966}
  part_of: {value: museum-island, role: component}
kinds:
  archaeology: {}
sources: [${SITE}]
`,
  'bust-of-nefertiti.yaml': `subject: work
expectation: bust-of-nefertiti
ids: {wikidata: Q582172}
statements:
  name: Bust of Nefertiti
  maker: {value: Thutmose, role: artist}
  held_at: [{value: neues-museum, from: "2009-10"}]
  iconic: true
  picture: "Nofretete Neues Museum.jpg"
kinds:
  notable-works: {}
sources: [${SITE}]
`,
  'currywurst.yaml': `subject: place
expectation: currywurst
ids: {wikidata: Q176063}
statements:
  name: Currywurst
  shape: none
sources: [https://www.berlin.de/]
`,
};

/** A gold subject written in the test, its file never read. */
function subject(key: string, data: Record<string, unknown>): GoldSubject {
  const [city, slug] = key.split('/') as [string, string];
  return { key, city, slug, file: `${key}.yaml`, data: data as unknown as GoldSubject['data'] };
}

function place(id: number, name: string, extra: Partial<CatalogueSubject> = {}): CatalogueSubject {
  return { sort: 'place', id, name, names: [name], ids: { wikidata: [], whc: [], osm: [] }, point: null, statements: { name: [{ value: name }] }, kinds: {}, ...extra };
}

const CATALOGUE: CatalogueSubject[] = [
  place(1, 'Neues Museum', {
    ids: { wikidata: ['Q157316'], whc: [], osm: [] }, point: { lat: 52.5201, lon: 13.3979 },
    statements: { name: [{ value: 'Neues Museum' }], shape: [{ value: 'point' }], location: [{ value: { lat: 52.5201, lon: 13.3979 } }] },
    kinds: { 'archaeology': {}, 'art-museums': {} },
  }),
  place(2, 'Museumsinsel', {
    point: { lat: 52.517, lon: 13.402 },
    statements: { name: [{ value: 'Museumsinsel' }], shape: [{ value: 'point' }] },
    kinds: { 'world-heritage': { type: [{ value: 'cultural' }], listed: [{ from: '1999' }] } },
  }),
  place(3, 'Alte Nationalgalerie', { point: { lat: 52.5208, lon: 13.3983 } }),
  {
    sort: 'work', id: 1, name: 'Nefertiti Bust', names: ['Nefertiti Bust'], ids: { wikidata: ['Q582172'], whc: [], osm: [] }, point: null,
    statements: {
      name: [{ value: 'Nefertiti Bust' }], maker: [{ value: 'Thutmose', role: 'creator' }], held_at: [{ value: 'place:1', from: '2009-10-16' }],
      iconic: [{}], picture: [{ value: 'Nofretete Neues Museum.jpg' }],
    },
    kinds: {},
  },
];

let dir: string;
let gold: GoldRead;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gold-compare-'));
  mkdirSync(join(dir, 'berlin'));
  writeFileSync(join(dir, 'gap-classes.yaml'), '[]\n');
  for (const [name, text] of Object.entries(BERLIN)) writeFileSync(join(dir, 'berlin', name), text);
  gold = validateGold(dir, registry, coverage);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('align', () => {
  it('finds by item, then by name beside the point; a part of a found whole is held in another shape; the rest are missing with what stands near', () => {
    expect(gold.problems).toEqual([]);
    const alignment = align('berlin', gold.subjects, CATALOGUE);
    expect(alignment.found.map((entry) => [entry.gold.slug, entry.catalogue.id, entry.by]).sort()).toEqual([
      ['bust-of-nefertiti', 1, 'wikidata'], ['museum-island', 2, 'name and point'], ['neues-museum', 1, 'wikidata'],
    ]);
    expect(alignment.otherShape).toEqual([{ gold: gold.subjects.get('berlin/pergamon-museum'), why: 'held only as its whole, Museumsinsel' }]);
    expect(alignment.missing.map((entry) => entry.gold.slug)).toEqual(['currywurst']);
    expect(alignment.goldOf.get('place:1')).toBe('berlin/neues-museum');
  });

  it('lists a missing place\'s unclaimed neighbours within the radius, nearest first', () => {
    const withoutIsland = CATALOGUE.filter((held) => held.id !== 2 || held.sort !== 'place');
    const alignment = align('berlin', gold.subjects, withoutIsland);
    const pergamon = alignment.missing.find((entry) => entry.gold.slug === 'pergamon-museum');
    expect(pergamon?.near.map((near) => near.catalogue.name)).toEqual(['Alte Nationalgalerie']);
  });

  it('finds by name and point only in a kind both hold: a café named for the church beside it is not the church', () => {
    const otherKind = CATALOGUE.map((held) => (held.sort === 'place' && held.id === 2 ? { ...held, kinds: { 'places-of-worship': {} } } : held));
    const alignment = align('berlin', gold.subjects, otherKind);
    expect(alignment.found.map((entry) => entry.gold.slug)).not.toContain('museum-island');
    expect(alignment.otherShape.find((entry) => entry.gold.slug === 'museum-island')?.why).toBe('held only as its parts, Neues Museum');
  });

  it('marks a found place a curator has not passed yet', () => {
    const waiting = CATALOGUE.map((held) => (held.sort === 'place' && held.id === 1 ? { ...held, waiting: true as const } : held));
    const report = compareCity('berlin', gold.subjects, gold.declared.get('berlin')!, registry, align('berlin', gold.subjects, waiting), LIVE, (key) => key);
    expect(renderCityReport(report)).toMatch(/\| of the found, waiting for a curator \| 1 \| 0 \| 0 \|/);
  });

  it('holds one catalogue place that two gold subjects\' items lead to as one, for the second: never found twice', () => {
    const merged = CATALOGUE.map((held) => (held.sort === 'place' && held.id === 1 ? { ...held, ids: { wikidata: ['Q157316', 'Q157298'], whc: [], osm: [] } } : held));
    const alignment = align('berlin', gold.subjects, merged);
    expect(alignment.found.filter((entry) => entry.catalogue.sort === 'place' && entry.catalogue.id === 1).map((entry) => entry.gold.slug)).toEqual(['neues-museum']);
    expect(alignment.otherShape.find((entry) => entry.gold.slug === 'pergamon-museum')?.why).toBe('held as one place with neues-museum');
    expect(alignment.shared.map((entry) => [entry.gold.slug, entry.with.slug, entry.catalogue.id])).toEqual([['pergamon-museum', 'neues-museum', 1]]);
  });

  it('knows the catalogue place a subject of world/ is, for a relation to name, without counting it', () => {
    const louvre = subject('world/louvre', { subject: 'place', ids: { wikidata: 'Q19675' }, statements: { name: 'Louvre' } });
    const subjects = new Map([...gold.subjects, [louvre.key, louvre]]);
    const alignment = align('berlin', subjects, [...CATALOGUE, place(9, 'Louvre', { ids: { wikidata: ['Q19675'], whc: [], osm: [] } })]);
    expect(alignment.goldOf.get('place:9')).toBe('world/louvre');
    expect(alignment.found.map((entry) => entry.gold.key)).not.toContain('world/louvre');
  });

  it('places a subject at its open location, a withdrawn one and an ended one left out', () => {
    const moved = subject('berlin/x', { statements: { location: [
      { value: { lat: 1, lon: 1 }, withdrawn: true }, { value: { lat: 2, lon: 2 }, until: '1990' }, { value: { lat: 3, lon: 3 }, from: '1990', until: '..' },
    ] } });
    expect(goldPoint(moved)).toEqual({ lat: 3, lon: 3 });
  });

  it('reads St and Saint as one word, and leaves st inside a word', () => {
    expect(nameSimilarity("St Peter's Square", "Saint Peter's Square")).toBe(1);
    expect(foldName('St. Øst Stø')).toBe('saint øst stø');
  });

  it('holds a name alike by its trigrams, whatever its accents and case', () => {
    expect(nameSimilarity('Palazzo Altemps', 'palazzo altemps')).toBe(1);
    expect(nameSimilarity('Basilica di San Clemente', 'Basilica of San Clemente')).toBeGreaterThan(0.5);
    expect(nameSimilarity('Pantheon', 'Colosseum')).toBeLessThan(0.2);
  });
});

describe('compareCity', () => {
  const report = (): ReturnType<typeof compareCity> => {
    const alignment = align('berlin', gold.subjects, CATALOGUE);
    return compareCity('berlin', gold.subjects, gold.declared.get('berlin')!, registry, alignment, LIVE, (key) => key);
  };
  const field = (name: string) => report().fields.find((entry) => entry.name === name)!;
  const differences = (entry: FieldReport): Case[] => entry.cases.filter((held) => held.outcome !== 'agree');

  it('judges a strict field whole, a name as one of the gold\'s, and a work\'s maker and venue without the roles the live model lacks', () => {
    expect(field('shape').counts).toMatchObject({ agree: 1, differ: 1 });
    expect(differences(field('shape'))).toEqual([{ gold: 'museum-island', outcome: 'differ', goldSays: 'area', catalogueSays: 'point' }]);
    expect(field('shape').cases.filter((entry) => entry.outcome === 'agree').map((entry) => entry.gold)).toEqual(['neues-museum']);
    expect(field('name').counts).toMatchObject({ agree: 2, differ: 1 });
    expect(field('maker').counts.agree).toBe(1);
    expect(field('held_at').counts.agree).toBe(1);
    expect(field('iconic').counts.agree).toBe(1);
    expect(differences(field('part_of'))).toEqual([{ gold: 'neues-museum', outcome: 'only in the gold', goldSays: 'museum-island', catalogueSays: '—' }]);
  });

  it('takes the catalogue\'s one name when the gold lists it as an alias, and not otherwise', () => {
    const named = (name: string): CatalogueSubject[] => CATALOGUE.map((held) => (held.sort === 'place' && held.id === 2 ? { ...held, statements: { ...held.statements, name: [{ value: name }] } } : held));
    const outcome = (name: string) => compareCity('berlin', gold.subjects, gold.declared.get('berlin')!, registry, align('berlin', gold.subjects, named(name)), LIVE, (key) => key)
      .fields.find((entry) => entry.name === 'name')!.cases.find((entry) => entry.gold === 'museum-island')?.outcome ?? 'agree';
    expect(outcome('Spree Island')).toBe('agree');
    expect(outcome('Fischerinsel')).toBe('differ');
  });

  it('takes a name from the aliases of a subject the gold names by aliases alone', () => {
    const island = gold.subjects.get('berlin/museum-island')!;
    const aliasOnly = new Map(gold.subjects);
    aliasOnly.set(island.key, { ...island, data: { ...island.data, statements: { ...island.data.statements, name: undefined } } });
    // found by its item, so the name alone is compared
    const named = (name: string): CatalogueSubject[] => CATALOGUE.map((held) => (held.sort === 'place' && held.id === 2
      ? { ...held, ids: { wikidata: ['Q151963'], whc: [], osm: [] }, statements: { ...held.statements, name: [{ value: name }] } } : held));
    const outcome = (name: string) => compareCity('berlin', aliasOnly, gold.declared.get('berlin')!, registry, align('berlin', aliasOnly, named(name)), LIVE, (key) => key)
      .fields.find((entry) => entry.name === 'name')!.cases.find((entry) => entry.gold === 'museum-island')?.outcome ?? 'agree';
    expect(outcome('Spree Island')).toBe('agree');
    expect(outcome('Fischerinsel')).toBe('only in the catalogue');
  });

  it('takes a venue\'s whole where the gold names the venue, and leaves a start one side does not know uncompared', () => {
    const heldAt = (statement: { value: string; from?: string }) => {
      const catalogue = CATALOGUE.map((held) => (held.sort === 'work' ? { ...held, statements: { ...held.statements, held_at: [statement] } } : held));
      return compareCity('berlin', gold.subjects, gold.declared.get('berlin')!, registry, align('berlin', gold.subjects, catalogue), LIVE, (key) => key)
        .fields.find((entry) => entry.name === 'held_at')!.cases.find((entry) => entry.gold === 'bust-of-nefertiti')?.outcome ?? 'agree';
    };
    expect(heldAt({ value: 'place:2', from: '2009-10' })).toBe('agree');
    expect(heldAt({ value: 'place:1' })).toBe('agree');
    expect(heldAt({ value: 'place:1', from: '1990' })).toBe('differ');
    expect(heldAt({ value: 'place:3' })).toBe('differ');
  });

  describe.each([
    ['a work', 'bust-of-nefertiti', 'Thutmose', 'artist'],
    ['a place', 'neues-museum', 'Friedrich August Stüler', 'architect'],
  ])('a maker held by attribution, on %s', (_, slug, name, role) => {
    /** The maker case where the gold states `written` and the catalogue holds `held`, its marks as its tables have them. */
    const makerCase = (written: Record<string, unknown>[], held: { name: string; attributed: boolean }[]): Case => {
      const key = `berlin/${slug}`;
      const base = gold.subjects.get(key)!;
      const stated = { ...base, data: { ...base.data, statements: { ...base.data.statements, maker: written } } } as GoldSubject;
      const [wikidata] = [base.data.ids!.wikidata].flat() as [string];
      const catalogue = base.data.subject === 'work'
        ? workOf({
          id: 1, name: 'Nefertiti Bust', external_id: wikidata, image_url: null, wikipedia_url: null, treasure_type: null, is_iconic: false, found_at_item: null, made: null,
          artists: held.map((maker) => maker.name), attributed_artists: held.filter((maker) => maker.attributed).map((maker) => maker.name),
        })
        : place(1, 'Neues Museum', {
          ids: { wikidata: [wikidata], whc: [], osm: [] },
          statements: { maker: held.map((maker) => makerStatement({ maker_label: maker.name, role, attributed: maker.attributed })) },
        });
      const subjects = new Map([[key, stated]]);
      return compareCity('berlin', subjects, { maker: 2 }, registry, align('berlin', subjects, [catalogue]), LIVE, (found) => found).fields[0]!.cases[0]!;
    };

    it('agrees with a card that says attributed too', () => {
      expect(makerCase([{ value: name, role, attributed: true }], [{ name, attributed: true }]).outcome).toBe('agree');
    });

    it('is a mistake on a card that names the maker for certain, told as a guess stated as a fact', () => {
      expect(makerCase([{ value: name, role, attributed: true }], [{ name, attributed: false }]))
        .toEqual({ gold: slug, outcome: 'differ', goldSays: `${name} (attributed)`, catalogueSays: `${name}: states a guess as a fact` });
    });

    it('is told the other way round where the gold is certain and the card is not', () => {
      expect(makerCase([{ value: name, role }], [{ name, attributed: true }]))
        .toEqual({ gold: slug, outcome: 'differ', goldSays: name, catalogueSays: `${name} (attributed): states a fact as a guess` });
    });

    it('is a maker the catalogue lacks where the card names nobody, or somebody else', () => {
      expect(makerCase([{ value: name, role, attributed: true }], []).outcome).toBe('only in the gold');
      expect(makerCase([{ value: name, role, attributed: true }], [{ name: 'Somebody Else', attributed: false }]))
        .toMatchObject({ outcome: 'differ', catalogueSays: 'Somebody Else' });
    });

    it('takes a maker of one phase for certain and of another by attribution as certain', () => {
      const both = [{ value: name, role }, { value: name, attributed: true }];
      expect(makerCase(both, [{ name, attributed: false }]).outcome).toBe('agree');
    });
  });

  it('compares the live kinds and each kind\'s statements, and lists what it could not compare', () => {
    const result = report();
    expect(differences(result.kinds)).toEqual([{ gold: 'neues-museum', outcome: 'differ', goldSays: 'archaeology', catalogueSays: 'archaeology, art-museums' }]);
    expect(result.fields.find((entry) => entry.name === 'type')?.counts.agree).toBe(1);
    expect(result.fields.find((entry) => entry.name === 'listed')?.counts.agree).toBe(1);
    expect(result.notLive.map((entry) => entry.name)).toContain('construction');
    expect(result.fields.map((entry) => entry.name)).not.toContain('construction');
    expect(result.notAnnotated).toContain('website');
    expect(result.notAnnotated).not.toContain('editions');
    const text = renderCityReport(result);
    expect(text).toMatch(/\| found by name and point \| 1 \| 0 \| 0 \|/);
    expect(text).toMatch(/\| pergamon-museum \| held only as its whole, Museumsinsel \|/);
    // an agreement is counted and recorded, and the report lists only the rest
    expect(result.kinds.cases.some((entry) => entry.outcome === 'agree')).toBe(true);
    expect(text).toContain('| neues-museum | differ | archaeology | archaeology, art-museums |');
    expect(text).not.toMatch(/\n\| [^|]+ \| agree \|/);
  });

  it('expects a place within every place it reaches through within and part_of, save its direct whole', { timeout: WHOLE_GOLD_MS }, () => {
    expect(expectedWithin(gold.subjects.get('berlin/neues-museum')!, gold.subjects)).toEqual([]);
    const rome = wholeGold().subjects;
    const titus = expectedWithin(rome.get('rome/arch-of-titus')!, rome);
    expect(titus).toContain('rome/parco-archeologico-del-colosseo');
    expect(titus).not.toContain('rome/roman-forum');
  });

  it('expects no place within a route that a place around it is a stop of', () => {
    const inner = subject('berlin/a', { statements: { within: 'b' } });
    const stop = subject('berlin/b', { statements: { part_of: [{ value: 'drive', role: 'member' }, { value: 'group', role: 'member' }] } });
    const subjects = new Map([inner, stop, subject('berlin/drive', { statements: { shape: 'line', within: 'park' } }),
      subject('berlin/group', { statements: { shape: 'none' } }), subject('berlin/park', { statements: {} })].map((held) => [held.key, held]));
    expect(expectedWithin(inner, subjects)).toEqual(['berlin/b', 'berlin/group']);
    expect(expectedWithin(stop, subjects)).toEqual([]);
  });

  it('leaves a withdrawn whole out of what a place is expected within', () => {
    const inner = subject('berlin/a', { statements: { within: [{ value: 'b', withdrawn: true }, { value: 'c' }] } });
    const subjects = new Map([inner, subject('berlin/b', { statements: {} }), subject('berlin/c', { statements: {} })].map((held) => [held.key, held]));
    expect(expectedWithin(inner, subjects)).toEqual(['berlin/c']);
  });

  it('reads every statement of Rome\'s gold, against an empty catalogue', { timeout: WHOLE_GOLD_MS }, () => {
    const rome = wholeGold();
    const alignment = align('rome', rome.subjects, []);
    const result = compareCity('rome', rome.subjects, rome.declared.get('rome')!, registry, alignment, LIVE, (key) => key);
    expect(alignment.found).toEqual([]);
    expect(alignment.missing.length + alignment.otherShape.length).toBe([...rome.subjects.values()].filter((subject) => subject.city === 'rome').length);
    expect(result.notLive.map((entry) => entry.name)).toEqual(expect.arrayContaining(['construction', 'access']));
  });
});

describe('the report\'s tables', () => {
  it('keeps a cell\'s backslash, pipe and line break from breaking its row', () => {
    expect(table(['a'], [['x|y\\|z\nw']]).split('\n')[2]).toBe('| x\\|y\\\\\\|z w |');
  });
});

describe('compareField', () => {
  const construction = registry.fields.construction!;
  const picture = registry.fields.picture!;

  it('holds a period\'s ends each at the coarser precision', () => {
    expect(compareField(construction, [{ from: '1843', until: '1855' }], [{ from: '1843-05', until: '1855' }])?.outcome).toBe('agree');
    expect(compareField(construction, [{ from: '184X' }], [{ from: '1846' }])?.outcome).toBe('agree');
    expect(compareField(construction, [{ from: '1843', until: '1855' }], [{ from: '1843' }])?.outcome).toBe('differ');
  });

  it('sends an acceptable value the gold says nothing of to review, never to an error', () => {
    expect(compareField(picture, [{ value: 'A.jpg' }, { value: 'B.jpg' }], [{ value: 'B.jpg' }])?.outcome).toBe('agree');
    expect(compareField(picture, [{ value: 'A.jpg' }], [{ value: 'C.jpg' }])?.outcome).toBe('review');
    expect(compareField(picture, [{ rule: 'any photograph of the facade' }], [{ value: 'C.jpg' }])?.outcome).toBe('review');
    expect(compareField(picture, [], [{ value: 'C.jpg' }])?.outcome).toBe('review');
  });

  it.each([
    ['https://www.neuesmuseum.example/en/', 'http://neuesmuseum.example/en', 'agree'],
    ['https://en.wikipedia.org/wiki/Hagia_Eirene_(İstanbul)', 'https://en.wikipedia.org/wiki/Hagia_Eirene_(%C4%B0stanbul)', 'agree'],
    ['https://neuesmuseum.example/en/', 'https://neuesmuseum.example/de/', 'review'],
    ['https://neuesmuseum.example/100%', 'https://neuesmuseum.example/100%', 'agree'],
    ['https://neuesmuseum.example/a%2Fb', 'https://neuesmuseum.example/a%252Fb', 'review'],
    ['https://neuesmuseum.example/?page=exhibit/', 'https://neuesmuseum.example/?page=exhibit', 'review'],
    ['https://neuesmuseum.example/en/?page=exhibit', 'https://neuesmuseum.example/en?page=exhibit', 'agree'],
  ])('holds %s and %s to the page each opens: %s', (gold, catalogue, outcome) => {
    expect(compareField(registry.fields.website!, [{ value: gold }], [{ value: catalogue }])?.outcome).toBe(outcome);
  });

  it('holds an outline to one of its OpenStreetMap objects, and one of another source to the ground the two share', () => {
    const outline = registry.fields.outline!;
    const dataset = { dataset: 'https://daten.berlin.de/datensaetze/ortsteile', feature: 'Museumsinsel', licence: 'CC BY 4.0' };
    expect(compareField(outline, [{ value: { osm: ['way/1', 'way/2'] } }], [{ value: { osm: ['way/2'] } }])?.outcome).toBe('agree');
    expect(compareField(outline, [{ value: { osm: 'way/1' } }], [{ value: { osm: ['way/2'], common_ground: 0.9 } }])?.outcome).toBe('review');
    expect(compareField(outline, [{ value: dataset }], [{ value: { osm: ['way/2'], common_ground: 0.5 } }])?.outcome).toBe('agree');
    expect(compareField(outline, [{ value: dataset }], [{ value: { osm: ['way/2'], common_ground: 0.49 } }])?.outcome).toBe('review');
    expect(compareField(outline, [{ value: dataset }], [{ value: { osm: ['way/2'] } }])?.outcome).toBe('review');
    expect(compareField(outline, goldStatements(dataset, outline, gold.subjects.get('berlin/museum-island')!), [])?.gold).toEqual([{ value: dataset }]);
  });

  it('compares only the end of a use whose value the gold does not know', () => {
    expect(compareField(registry.fields.use!, [{ until: '1943' }], [{ value: 'hospital', from: '1900', until: '1943' }])?.outcome).toBe('agree');
    expect(compareField(registry.fields.use!, [{ until: '1950' }], [{ value: 'hospital', from: '1900', until: '1943' }])?.outcome).toBe('differ');
  });

  it('says which side alone states a strict field, and nothing where neither does', () => {
    expect(compareField(construction, [], [{ from: '1843' }])?.outcome).toBe('only in the catalogue');
    expect(compareField(construction, [{ from: '1843' }], [])?.outcome).toBe('only in the gold');
    expect(compareField(construction, [], [])).toBeNull();
  });
});

describe('the catalogue\'s periods and pictures in the gold\'s form', () => {
  it('writes an end as the subset does: signed years, a decade, a century, a circa', () => {
    expect(edtfEnd({ year: -250, span: null, circa: false })).toBe('-0250');
    expect(edtfEnd({ year: 1349, month: 9, day: 9, span: null, circa: false })).toBe('1349-09-09');
    expect(edtfEnd({ year: 1840, span: 'decade', circa: false })).toBe('184X');
    expect(edtfEnd({ year: 1850, span: 'century', circa: true })).toBe('18XX~');
    expect(edtfEnd({ year: 1900, span: 'century', circa: false })).toBe('18XX');
  });

  it('writes when a work was made as one date or a range, and compares both ends (#3354)', () => {
    const on = (year: number) => ({ year, month: null, day: null, span: null, circa: false });
    const made = goldRegistry().fields.made;
    const pieta = [{ from: '1498', until: '1499' }];
    expect(madeStatement(on(1498))).toEqual({ from: '1498' });
    expect(madeStatement({ ...on(1498), until: on(1499) })).toEqual({ from: '1498', until: '1499' });
    expect(compareField(made, pieta, [madeStatement({ ...on(1498), until: on(1499) })])?.outcome).toBe('agree');
    expect(compareField(made, pieta, [madeStatement({ ...on(1498), until: on(1500) })])?.outcome).toBe('review');
    expect(compareField(made, pieta, [madeStatement(on(1498))])?.outcome).toBe('review');
  });

  it('gives an open period no until, and one ended at a day not known an empty one', () => {
    const base = { from_year: 1191, from_span: null, from_circa: false, until_year: null, until_span: null, until_circa: false };
    expect(periodOf({ ...base, ended: false })).toEqual({ from: '1191' });
    expect(periodOf({ ...base, ended: true })).toEqual({ from: '1191', until: '' });
    expect(endsAgree('', '1943')).toBe(true);
    expect(endsAgree(undefined, '1943')).toBe(false);
  });

  it('reads a Commons file\'s name from its URL', () => {
    expect(commonsFile('https://commons.wikimedia.org/wiki/Special:FilePath/Colosseo_2020.jpg?width=640')).toBe('Colosseo 2020.jpg');
    expect(commonsFile('https://upload.wikimedia.org/wikipedia/commons/a/ab/Pantheon%2C_Rome.jpg')).toBe('Pantheon, Rome.jpg');
    expect(commonsFile(null)).toBeUndefined();
  });
});
