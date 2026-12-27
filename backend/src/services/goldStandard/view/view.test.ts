/**
 * The traveller's view of the gold (#3277), on a small Berlin and reads written by hand: each check reads its
 * expectation from a gold statement and judges what the list and the card show.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readCoverageFiles } from '../../catalogueCoverage/files.js';
import { repoFile } from '../../../testSupport/repoFile.js';
import type { Alignment } from '../compare/align.js';
import type { CatalogueSubject } from '../compare/types.js';
import { goldRegistry } from '../registry.js';
import { validateGold, type GoldRead } from '../validate.js';
import { listIds } from '../../../scripts/goldStandardView.js';
import type { ViewCheck } from './check.js';
import { noLongerStands, renderView, venuesToday, VIEW_CHECKS, viewCity, viewWants, type CardRead, type ViewReads } from './view.js';

const coverage = readCoverageFiles(repoFile('db', 'catalogue-coverage'));
const registry = goldRegistry();
const SITE = 'https://www.smb.museum/';

const BERLIN: Record<string, string> = {
  'city.yaml': 'complete: false\nfields: {name: 1, alias: 1, type: 1, shape: 1, location: 1, part_of: 1, held_at: 1, iconic: 1, picture: 1, stood: 1}\n',
  'museum-island.yaml': `subject: place
expectation: museum-island
ids: {wikidata: Q151963}
statements:
  name: Museum Island
  shape: area
  location: {lat: 52.5169, lon: 13.4019}
  stood: {from: "1830"}
kinds:
  world-heritage: {type: cultural}
sources: [${SITE}]
`,
  'neues-museum.yaml': `subject: place
expectation: neues-museum
ids: {wikidata: Q157316}
statements:
  name: Neues Museum
  alias: [New Museum]
  shape: point
  location: {lat: 52.52, lon: 13.3978}
  part_of: {value: museum-island, role: component}
  picture: Neues_Museum_Berlin.jpg
  stood: {from: "1855"}
kinds:
  archaeology: {}
sources: [${SITE}]
`,
  'palast-der-republik.yaml': `subject: place
expectation: null
statements:
  name: Palast der Republik
  shape: point
  location: {lat: 52.5175, lon: 13.4022}
  stood: {from: "1976", until: "2008", reason: demolished}
kinds:
  monuments-and-memorials: {}
sources: [${SITE}]
`,
  'nefertiti-bust.yaml': `subject: work
expectation: bust-of-nefertiti
ids: {wikidata: Q582172}
statements:
  name: Nefertiti Bust
  held_at: [{value: neues-museum, from: "2009-10-16"}, {value: museum-island, from: "1924", until: "1939"}]
  iconic: true
sources: [${SITE}]
`,
};

function held(sort: 'place' | 'work', id: number, name: string): CatalogueSubject {
  return { sort, id, name, names: [name], ids: { wikidata: [], whc: [], osm: [] }, point: null, statements: {}, kinds: {} };
}

function card(id: number, name: string, extra: Partial<CardRead> = {}): CardRead {
  return {
    id, name, image_url: null, image_credit: null, part_of: null, lies_within: [],
    regions: [{ id: 7, name: 'Berlin' }, { id: 1, name: 'Europe' }], leaf_region_names: ['Berlin'],
    commemorates: [], depicts: [], time: { stood: [], founded: null }, date_inscribed: null, joined_list: null, kinds: [], ...extra,
  };
}

let dir: string;
let gold: GoldRead;
let alignment: Alignment;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gold-view-'));
  mkdirSync(join(dir, 'berlin'));
  writeFileSync(join(dir, 'gap-classes.yaml'), '[]\n');
  for (const [name, text] of Object.entries(BERLIN)) writeFileSync(join(dir, 'berlin', name), text);
  gold = validateGold(dir, registry, coverage);
  const found = (key: string, catalogue: CatalogueSubject) => ({ gold: gold.subjects.get(`berlin/${key}`)!, catalogue, by: 'wikidata' as const });
  alignment = {
    found: [
      found('museum-island', held('place', 2, 'Museum Island')),
      found('neues-museum', held('place', 1, 'Neues Museum')),
      found('palast-der-republik', held('place', 3, 'Palast der Republik')),
      found('nefertiti-bust', held('work', 1, 'Nefertiti Bust')),
    ],
    otherShape: [], missing: [], shared: [], goldOf: new Map(),
  };
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Reads in which every check agrees: the traveller sees what the gold says. */
function agreeing(): ViewReads {
  return {
    cards: new Map([
      [1, card(1, 'New Museum', {
        image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Neues%20Museum%20Berlin.jpg', image_credit: { author: 'A', license: 'CC BY-SA 4.0' },
        part_of: { id: 2, name: 'Museum Island' },
      })],
      [2, card(2, 'Museum Island')],
      [3, card(3, 'Palast der Republik')],
    ]),
    lists: new Map([[7, { name: 'Berlin', head: new Set([1, 2]), tail: new Set<number>(), noLonger: new Set([3]), facts: new Map() }]]),
    works: new Map([[1, [{ id: 1, is_iconic: true }]]]),
  };
}

const view = (reads: ViewReads): ViewCheck[] => viewCity(
  { city: 'berlin', subjects: gold.subjects, declared: gold.declared.get('berlin')!, registry, alignment, kindSlugs: new Map([[1, 'world-heritage']]) }, reads,
);
/** The outcomes of the checks this file holds; the facts a card composes are `cardFacts.test.ts`'s. */
const OWN = Object.values(VIEW_CHECKS) as string[];
const outcomes = (reads: ViewReads): Record<string, string> => Object.fromEntries(view(reads).filter((check) => OWN.includes(check.name))
  .map((check) => [check.name, `${check.counts.agree}/${check.counts.differ}/${check.counts.missing}`]));

describe('what the gold says a traveller meets', () => {
  it('reads standing from stood, and the venue a work is held at today from its open held_at', () => {
    expect(gold.problems).toEqual([]);
    expect(noLongerStands(gold.subjects.get('berlin/palast-der-republik')!)).toBe(true);
    expect(noLongerStands(gold.subjects.get('berlin/neues-museum')!)).toBe(false);
    expect(venuesToday(gold.subjects.get('berlin/nefertiti-bust')!)).toEqual(['berlin/neues-museum']);
  });

  it('asks for each found place\'s card and for the cards of a work\'s venue and its wholes', () => {
    const wants = viewWants('berlin', gold.subjects, alignment);
    expect(wants.places.sort()).toEqual([1, 2, 3]);
    expect(wants.venues.sort()).toEqual([1, 2]);
  });
});

describe('viewCity', () => {
  it('agrees where the list and the card show what the gold says', () => {
    expect(outcomes(agreeing())).toEqual({
      'on its region\'s list': '3/0/0',
      'name on the card': '3/0/0',
      'picture on the card': '1/0/0',
      'the picture\'s credit': '1/0/0',
      'its whole on the card': '1/0/0',
      'a work on its venue\'s card': '1/0/0',
      'the Iconic badge': '1/0/0',
    });
  });

  it('finds each check\'s difference when the reads show otherwise', () => {
    const reads = agreeing();
    reads.cards.set(1, card(1, 'Neues Museum (Berlin)', {
      image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Altes%20Museum.jpg', image_credit: null,
      lies_within: [{ id: 9, name: 'Mitte' }],
    }));
    reads.lists.set(7, { name: 'Berlin', head: new Set([2, 3]), tail: new Set<number>(), noLonger: new Set<number>(), facts: new Map() });
    reads.works.set(1, [{ id: 1, is_iconic: false }]);
    expect(outcomes(reads)).toEqual({
      'on its region\'s list': '1/1/1',
      'name on the card': '2/1/0',
      'picture on the card': '0/1/0',
      'the picture\'s credit': '0/1/0',
      'its whole on the card': '0/0/1',
      'a work on its venue\'s card': '1/0/0',
      'the Iconic badge': '0/1/0',
    });
  });

  it('takes a work on its venue\'s whole\'s card, and a whole the place lies within', () => {
    const reads = agreeing();
    reads.works.set(1, []);
    reads.works.set(2, [{ id: 1, is_iconic: true }]);
    reads.cards.set(1, { ...reads.cards.get(1)!, part_of: null, lies_within: [{ id: 2, name: 'Museum Island' }] });
    const report = outcomes(reads);
    expect(report['a work on its venue\'s card']).toBe('1/0/0');
    expect(report['its whole on the card']).toBe('1/0/0');
    reads.works.set(2, []);
    expect(outcomes(reads)['a work on its venue\'s card']).toBe('0/0/1');
  });

  it('finds a standing place on the list though another kind\'s section of what no longer stands holds it too, and a place in no region on no list', () => {
    const reads = agreeing();
    reads.lists.set(7, { name: 'Berlin', head: new Set([1, 2, 3]), tail: new Set<number>(), noLonger: new Set([1, 3]), facts: new Map() });
    expect(outcomes(reads)['on its region\'s list']).toBe('3/0/0');
    reads.cards.set(2, { ...reads.cards.get(2)!, leaf_region_names: null });
    expect(outcomes(reads)['on its region\'s list']).toBe('2/0/1');
  });

  it('renders one row a check, the cases that did not agree, and where on the list the places stand', () => {
    const reads = agreeing();
    reads.cards.set(3, card(3, 'Palace of the Republic'));
    const checks = view(reads);
    const text = renderView(checks, '# Berlin');
    expect(text).toContain('| name on the card | name | strict | 2 | 1 | 0 |');
    expect(text).toContain('| palast-der-republik | differ | Palast der Republik | Palace of the Republic |');
    // every subject's outcome is recorded, an agreement too, and the report lists only the rest
    expect(checks.find((check) => check.field === 'name')!.cases.map((entry) => entry.outcome).sort()).toEqual(['agree', 'agree', 'differ']);
    expect(text).not.toMatch(/\n\| [^|]+ \| agree \|/);
    expect(text).toContain('On the first screen 2, in the tail 0, under "no longer there" 1.');
  });

  it('reads the card and the rows of its region\'s list for the facts a card composes', () => {
    const reads = agreeing();
    const site = { name: 'Museum Island', latitude: null, longitude: null, image_url: null, gone: false };
    reads.lists.set(7, listIds({
      id: 7, name: 'Berlin', tail: [],
      head: [{ ...site, id: 2, kind_id: 3, kind_name: 'Public art', in_danger: false, danger_since: null }, { ...site, id: 2, kind_id: 1, kind_name: 'World Heritage Sites', in_danger: true, danger_since: 2016 }],
      noLonger: [
        { ...site, id: 1, kind_id: 1, kind_name: 'World Heritage Sites', in_danger: false, danger_since: null, no_longer: { cause: 'delisted', ending: 'delisted', until: null } },
        { ...site, id: 3, kind_id: 6, kind_name: 'Monuments & memorials', in_danger: false, danger_since: null, no_longer: { cause: 'delisted', ending: 'dropped', until: null } },
      ],
    }));
    expect(reads.lists.get(7)!.facts.get(2)).toEqual({ inDanger: true, dangerSince: 2016, delisted: null });
    expect(reads.lists.get(7)!.facts.get(1)!.delisted).not.toBeNull();
    expect(reads.lists.get(7)!.facts.get(3)!.delisted).toBeNull();
    reads.cards.set(2, card(2, 'Museum Island', { kinds: [{ kind_id: 1, kind_name: 'World Heritage Sites', type: 'natural' }] }));
    const cases = view(reads).find((check) => check.field === 'type')!.cases;
    expect(cases).toEqual([{ gold: 'museum-island', outcome: 'differ', goldSays: 'world-heritage: Cultural', viewShows: 'World Heritage Sites: Natural' }]);
  });

  it('says that a check has no case, or that its field is not annotated, rather than printing zeros', () => {
    const reads = agreeing();
    reads.cards.set(2, card(2, 'Museum Island', { time: { stood: [{ from: { year: 1830, month: null, day: null, span: null, circa: false, opening: false } }], founded: null } }));
    const text = renderView(view(reads), '# Berlin');
    expect(text).toContain('| its type in a kind | type | strict | no case in this city |  |  |');
    expect(text).toContain('| the danger badge | danger | strict | not annotated in this city |  |  |');
    expect(text).toContain('| the start on its dates line | stood | strict | 1 | 0 | 2 |');
    expect(text).not.toContain('## the danger badge');
  });

  it('lists apart what it counts neither as right nor as wrong', () => {
    const [check] = view(agreeing());
    const text = renderView([{ ...check!, counts: { agree: 0, differ: 0, missing: 0 }, cases: [], apart: [{ gold: 'nikolaikirche', why: '#3209', goldSays: 'a', viewShows: 'b' }] }], '#');
    expect(text).toContain('| none counted |');
    expect(text).toContain('Counted neither as right nor as wrong: 1.\n\n| gold | why | the gold says | the traveller sees |');
    expect(text).toContain('| nikolaikirche | #3209 | a | b |');
  });
});
