/**
 * The gold standard's validator (#3176), on a small Berlin written into a
 * temporary folder: the real registry and the real survey lists, and one gold
 * file per subject. The good Berlin passes whole, and each problem the gate
 * exists for is made once and found.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readCoverageFiles } from '../catalogueCoverage/files.js';
import { repoFile } from '../../testSupport/repoFile.js';
import { endsBeforeItStarts, isEdtf } from './edtf.js';
import { goldRegistry } from './registry.js';
import { validateGold } from './validate.js';

const coverage = readCoverageFiles(repoFile('db', 'catalogue-coverage'));
const registry = goldRegistry();

const MUSEUM_SITE = 'https://www.smb.museum/en/museums-institutions/neues-museum/home/';

const DECLARED = 'fields: {name: 1, shape: 1, location: 1, outline: 1, part_of: 1, construction: 1, maker: 2, held_at: 1, iconic: 1, placed_in: 1, type: 1, criterion: 1, listed: 1}\n';

const BERLIN: Record<string, string> = {
  'city.yaml': `complete: false\n${DECLARED}`,
  'museum-island.yaml': `
subject: place
expectation: museum-island
ids: {wikidata: Q151963, whc: "896"}
statements:
  name: [{value: Museum Island, lang: en}, {value: Museumsinsel, lang: de}]
  shape: area
  location: {lat: 52.5169, lon: 13.4019}
  outline: {rule: "the island north of the Spree's Kupfergraben, as UNESCO's property draws it"}
kinds:
  world-heritage:
    type: cultural
    criterion: [ii, iv]
    listed: {from: "1999"}
sources: [https://whc.unesco.org/en/list/896/]
`,
  'neues-museum.yaml': `
subject: place
expectation: neues-museum
ids: {wikidata: Q157316}
statements:
  name: Neues Museum
  shape: point
  location: {lat: 52.52, lon: 13.3978}
  part_of: {value: museum-island, role: component}
  construction: {from: "1843", until: "1855"}
kinds:
  art-museums: {}
  archaeology: {}
sources: [${MUSEUM_SITE}]
`,
  'bust-of-nefertiti.yaml': `
subject: work
expectation: bust-of-nefertiti
ids: {wikidata: Q582172}
statements:
  name: Bust of Nefertiti
  maker: {value: Thutmose, role: artist}
  held_at:
    - {value: neues-museum, from: "2009-10"}
  iconic: true
kinds:
  notable-works: {}
sources: [https://www.wikidata.org/wiki/Q582172, ${MUSEUM_SITE}]
`,
  'currywurst.yaml': `
subject: place
expectation: currywurst
ids: {wikidata: Q176063}
statements:
  name: Currywurst
  shape: none
  placed_in: Germany > Berlin
sources: [https://www.berlin.de/en/food-and-drink/]
`,
};

let dir: string;

function write(files: Record<string, string>, classes = '[]\n'): void {
  mkdirSync(join(dir, 'berlin'), { recursive: true });
  writeFileSync(join(dir, 'gap-classes.yaml'), classes);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'berlin', name), text);
}

/** The problems of Berlin with `name` replaced by `text` (or removed, for null), and other files added. */
function problemsWith(changes: Record<string, string | null>, classes?: string): string[] {
  const files = { ...BERLIN };
  for (const [name, text] of Object.entries(changes)) {
    if (text === null) delete files[name];
    else files[name] = text;
  }
  write(files, classes);
  return validateGold(dir, registry, coverage).problems;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gold-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('validateGold', () => {
  it('passes a Berlin written by the rules, and reads every subject', () => {
    write(BERLIN);
    const { subjects, problems } = validateGold(dir, registry, coverage);
    expect(problems).toEqual([]);
    expect([...subjects.keys()].sort()).toEqual(['berlin/bust-of-nefertiti', 'berlin/currywurst', 'berlin/museum-island', 'berlin/neues-museum']);
  });

  it('refuses a year written without quotes, which YAML reads as a number', () => {
    const text = BERLIN['neues-museum.yaml']?.replace('from: "1843"', 'from: 1843') ?? '';
    expect(problemsWith({ 'neues-museum.yaml': text }).join('\n')).toMatch(/neues-museum\.yaml: statements\.construction/);
  });

  it('refuses a date outside the subset and a period that ends before it starts', () => {
    const bad = BERLIN['neues-museum.yaml']?.replace('{from: "1843", until: "1855"}', '[{from: "1843-02-30"}, {from: "1855", until: "1843"}]') ?? '';
    const problems = problemsWith({ 'neues-museum.yaml': bad }).join('\n');
    expect(problems).toMatch(/from "1843-02-30" is not a date/);
    expect(problems).toMatch(/ends \(1843\) before it starts \(1855\)/);
  });

  it('refuses a role the field does not take, and a relation with no role where one is required', () => {
    const bad = BERLIN['neues-museum.yaml']?.replace('role: component', 'role: wing') ?? '';
    expect(problemsWith({ 'neues-museum.yaml': bad }).join('\n')).toMatch(/role wing is not one of/);
    const bare = BERLIN['neues-museum.yaml']?.replace('{value: museum-island, role: component}', 'museum-island') ?? '';
    expect(problemsWith({ 'neues-museum.yaml': bare }).join('\n')).toMatch(/part_of/);
  });

  it('takes a maker held by attribution, on a work and on a place, and refuses the mark on any other field', () => {
    const bust = BERLIN['bust-of-nefertiti.yaml']!;
    const museum = BERLIN['neues-museum.yaml']!;
    const attributed = { 'bust-of-nefertiti.yaml': bust.replace('role: artist}', 'role: artist, attributed: true}') };
    expect(problemsWith({ ...attributed, 'neues-museum.yaml': museum.replace('  shape: point', '  maker: {value: Friedrich August Stüler, attributed: true}\n  shape: point') })).toEqual([]);
    expect(problemsWith({ 'neues-museum.yaml': museum.replace('role: component}', 'role: component, attributed: true}') }).join('\n'))
      .toMatch(/part_of: attributed stands only on a maker/);
    expect(problemsWith({ 'bust-of-nefertiti.yaml': bust.replace('role: artist}', 'role: artist, attributed: false}') })).not.toEqual([]);
  });

  it('refuses the role only_inside of within, which #3181 retired: a place seen only inside another is its feature', () => {
    const bad = BERLIN['neues-museum.yaml']?.replace(
      '  part_of: {value: museum-island, role: component}',
      '  part_of: {value: museum-island, role: component}\n  within: {value: museum-island, role: only_inside}',
    ) ?? '';
    expect(bad).toContain('role: only_inside');
    expect(problemsWith({ 'neues-museum.yaml': bad }).join('\n')).toMatch(/neues-museum\.yaml: statements\.within.*the field takes no role/);
  });

  it('refuses a field the gold never states, and a field of a work on a place', () => {
    const machinery = BERLIN['currywurst.yaml']?.replace('shape: none', 'shape: none\n  editions: 46') ?? '';
    expect(problemsWith({ 'currywurst.yaml': machinery }).join('\n')).toMatch(/currywurst\.yaml: statements: Unrecognized key: "editions"/);
    const workField = BERLIN['currywurst.yaml']?.replace('shape: none', 'shape: none\n  iconic: true') ?? '';
    expect(problemsWith({ 'currywurst.yaml': workField }).join('\n')).toMatch(/Unrecognized key: "iconic"/);
  });

  it('refuses a type a kind does not have, a type under a kind with no vocabulary, and a World Heritage field elsewhere', () => {
    const bad = BERLIN['neues-museum.yaml']?.replace('archaeology: {}', 'archaeology: {type: temple}\n  world-heritage: {type: industrial}')
      .replace('art-museums: {}', 'art-museums: {type: gallery, criterion: [i]}') ?? '';
    const problems = problemsWith({ 'neues-museum.yaml': bad }).join('\n');
    expect(problems).toMatch(/temple is not a type of archaeology/);
    expect(problems).toMatch(/industrial is not a type of world-heritage/);
    expect(problems).toMatch(/art-museums has no type vocabulary/);
    expect(problems).toMatch(/criterion stands only under world-heritage/);
  });

  it('refuses a field of one value stated twice, and takes a withdrawn second statement', () => {
    const twice = BERLIN['currywurst.yaml']?.replace('shape: none', 'shape: [none, point]') ?? '';
    expect(problemsWith({ 'currywurst.yaml': twice }).join('\n')).toMatch(/shape: a field of one value, stated once/);
    const withdrawn = BERLIN['currywurst.yaml']?.replace('shape: none', 'shape: [none, {value: point, withdrawn: true}]') ?? '';
    expect(problemsWith({ 'currywurst.yaml': withdrawn })).toEqual([]);
  });

  it('refuses a standing that ends on a date with no reason, and takes a named, an unknown and an open end', () => {
    const standing = (stood: string) => problemsWith({
      'city.yaml': `complete: false\n${DECLARED.replace('shape: 1', 'shape: 1, stood: 1')}`,
      'neues-museum.yaml': BERLIN['neues-museum.yaml']?.replace('  shape: point', `  shape: point\n  stood: ${stood}`) ?? '',
    });
    expect(standing('{from: "05XX~", until: "07XX~"}').join('\n')).toMatch(/stood: it ends \(07XX~\) with no reason/);
    expect(standing('{from: "1843", until: "1945", reason: destroyed}')).toEqual([]);
    expect(standing("{from: \"1843\", until: ''}")).toEqual([]);
    expect(standing('{from: "1843", until: ".."}')).toEqual([]);
    expect(standing('{from: "1843"}')).toEqual([]);
  });

  it('refuses a file that is no <slug>.yaml, and a skipped slug that is no survey line', () => {
    const problems = problemsWith({ 'Neues_Museum.yaml': BERLIN['currywurst.yaml'] ?? '', 'notes.yml': 'x: 1\n' }).join('\n');
    expect(problems).toMatch(/berlin\/Neues_Museum\.yaml: a gold folder holds <slug>\.yaml files and shapes\/ only/);
    expect(problems).toMatch(/berlin\/notes\.yml: a gold folder holds <slug>\.yaml files and shapes\/ only/);
    const typo = problemsWith({ 'city.yaml': `complete: false\n${DECLARED}skipped: [{slug: pergamon-alter, reason: "closed"}]\n` });
    expect(typo.join('\n')).toMatch(/pergamon-alter is skipped, but it is no line of expectations\/berlin\.jsonl/);
  });

  it('refuses a reference to no gold file, and to a work where a place stands', () => {
    const missing = BERLIN['bust-of-nefertiti.yaml']?.replace('value: neues-museum', 'value: egyptian-museum-charlottenburg') ?? '';
    expect(problemsWith({ 'bust-of-nefertiti.yaml': missing }).join('\n')).toMatch(/held_at names egyptian-museum-charlottenburg, which no gold file is/);
    const wrongSort = BERLIN['currywurst.yaml']?.replace('placed_in: Germany > Berlin', 'placed_in: Germany > Berlin\n  replica_of: bust-of-nefertiti') ?? '';
    expect(problemsWith({ 'currywurst.yaml': wrongSort }).join('\n')).toMatch(/replica_of names bust-of-nefertiti, a work, where a place stands/);
  });

  it('lets a museum\'s cast name the work it is cast from, which is a place, and holds every other work to its sort', () => {
    const bust = BERLIN['bust-of-nefertiti.yaml'] ?? '';
    const naming = (field: string) => problemsWith({ 'bust-of-nefertiti.yaml': bust.replace('statements:', `statements:\n  ${field}: museum-island`) }).join('\n');
    expect(naming('copy_of')).not.toMatch(/copy_of names/);
    expect(problemsWith({ 'bust-of-nefertiti.yaml': bust.replace('statements:', 'statements:\n  copy_of: nowhere') }).join('\n')).toMatch(/copy_of names nowhere, which no gold file is/);
    const turned = BERLIN['neues-museum.yaml']?.replace('value: museum-island', 'value: bust-of-nefertiti') ?? '';
    expect(problemsWith({ 'neues-museum.yaml': turned }).join('\n')).toMatch(/part_of names bust-of-nefertiti, a work, where a place stands/);
  });

  it('refuses parts that go round', () => {
    const island = BERLIN['museum-island.yaml']?.replace('shape: area', 'shape: area\n  part_of: {value: neues-museum, role: feature}') ?? '';
    expect(problemsWith({ 'museum-island.yaml': island })).toContainEqual(expect.stringMatching(/^part_of goes round: /));
  });

  it('refuses a slug or a Wikidata item used twice', () => {
    const twin = BERLIN['neues-museum.yaml']?.replace('expectation: neues-museum', 'expectation: null') ?? '';
    expect(problemsWith({ 'neues-museum-twin.yaml': twin }).join('\n')).toMatch(/wikidata:Q157316 already identifies berlin\/neues-museum/);
    const sameLine = BERLIN['currywurst.yaml']?.replace('ids: {wikidata: Q176063}', '') ?? '';
    expect(problemsWith({ 'currywurst-2.yaml': sameLine }).join('\n')).toMatch(/expectation currywurst is already/);
  });

  it('lets a dish have a file in each of two cities, and a building in one alone', () => {
    const doner = (slug: string): string => (BERLIN['currywurst.yaml'] ?? '').replace('expectation: currywurst', `expectation: ${slug}`).replace('Q176063', 'Q20734');
    mkdirSync(join(dir, 'istanbul'));
    writeFileSync(join(dir, 'istanbul', 'city.yaml'), BERLIN['city.yaml'] ?? '');
    writeFileSync(join(dir, 'istanbul', 'doner.yaml'), doner('doner'));
    expect(problemsWith({ 'doener-kebab.yaml': doner('doener-kebab') })).toEqual([]);

    const museum = (BERLIN['neues-museum.yaml'] ?? '').replace('expectation: neues-museum', 'expectation: null').replace('value: museum-island', 'value: berlin/museum-island');
    writeFileSync(join(dir, 'istanbul', 'neues-museum.yaml'), museum);
    expect(problemsWith({ 'doener-kebab.yaml': doner('doener-kebab') }).join('\n')).toMatch(/wikidata:Q157316 already identifies/);
  });

  it('refuses a survey line that is not in the city, and a complete city that leaves one out', () => {
    const stray = BERLIN['currywurst.yaml']?.replace('expectation: currywurst', 'expectation: colosseum') ?? '';
    expect(problemsWith({ 'currywurst.yaml': stray }).join('\n')).toMatch(/expectation colosseum is no line of expectations\/berlin\.jsonl/);
    const complete = problemsWith({ 'city.yaml': `complete: true\n${DECLARED}skipped: [{slug: pergamon-altar, reason: "moved out of view until 2027"}]\n` });
    expect(complete.join('\n')).toMatch(/survey line pergamon-museum has no gold file and is not skipped/);
    expect(complete.join('\n')).not.toMatch(/survey line pergamon-altar/);
  });

  it('refuses a file whose Wikidata item is not its survey line\'s', () => {
    const other = BERLIN['neues-museum.yaml']?.replace('Q157316', 'Q157635') ?? '';
    expect(problemsWith({ 'neues-museum.yaml': other }).join('\n')).toMatch(/survey line neues-museum is Q157316, and the file names Q157635/);
    const none = BERLIN['neues-museum.yaml']?.replace('ids: {wikidata: Q157316}', '') ?? '';
    expect(problemsWith({ 'neues-museum.yaml': none }).join('\n')).toMatch(/the file names no Wikidata item/);
  });

  it('refuses a relation sourced by Wikidata alone, and a judgement with no note', () => {
    const wikidataOnly = BERLIN['bust-of-nefertiti.yaml']?.replace(`, ${MUSEUM_SITE}]`, ']') ?? '';
    expect(problemsWith({ 'bust-of-nefertiti.yaml': wikidataOnly }).join('\n')).toMatch(/held_at neues-museum is sourced by Wikidata alone/);
    const judged = wikidataOnly.replace('{value: neues-museum, from: "2009-10"}', '{value: neues-museum, from: "2009-10", source: judgement}');
    expect(problemsWith({ 'bust-of-nefertiti.yaml': judged }).join('\n')).toMatch(/a judgement carries its note/);
  });

  it('refuses a gap with no class or one not defined, a class defined twice, and a class no gap is in', () => {
    const missing = (cls: string): Record<string, string> => ({
      'bust-of-nefertiti.yaml': `${BERLIN['bust-of-nefertiti.yaml'] ?? ''}unmodelled:\n  - {fact: "the bust lacks its left eye", ${cls}missing: "a work's state"}\n`,
    });
    const defined = (...names: string[]): string => names.map((name) => `- {class: ${name}, verdict: prose, definition: "a definition"}\n`).join('');
    expect(problemsWith(missing('class: work-state, '), defined('work-state'))).toEqual([]);
    expect(problemsWith(missing('class: work-sate, '), defined('work-state')))
      .toEqual(['berlin/bust-of-nefertiti.yaml: work-sate is no class of gap-classes.yaml', 'gap-classes.yaml: work-state holds no gap; remove it with its last entry']);
    expect(problemsWith(missing('class: work-state, '), defined('work-state', 'work-state')))
      .toEqual(['gap-classes.yaml: work-state is defined twice']);
    expect(problemsWith(missing('class: work-state, '), '- {class: work-state, verdict: asked, definition: "asked of no issue"}\n').join('\n'))
      .toMatch(/gap-classes\.yaml: 0\.issues/);
    expect(problemsWith(missing(''), defined()).join('\n')).toMatch(/bust-of-nefertiti\.yaml: unmodelled\.0\.class/);
  });

  it('refuses a folder no survey region names and a city with no city.yaml', () => {
    expect(problemsWith({ 'city.yaml': null }).join('\n')).toMatch(/berlin\/city\.yaml: the file is missing/);
    mkdirSync(join(dir, 'atlantis'));
    expect(validateGold(dir, registry, coverage).problems.join('\n')).toMatch(/atlantis\/: no survey region has this slug/);
  });
});

describe('a city\'s declared fields (ADR-0270 decisions 2 and 3)', () => {
  const declaring = (fields: string): string => `complete: false\nfields: {${fields}}\n`;
  const all = DECLARED.slice('fields: {'.length, -'}\n'.length);

  it('refuses a statement in a field its city has not declared, on the subject and under a kind', () => {
    const problems = problemsWith({ 'city.yaml': declaring(all.replace(', iconic: 1', '').replace(', criterion: 1', '')) }).join('\n');
    expect(problems).toMatch(/bust-of-nefertiti\.yaml: iconic is stated, and berlin\/city\.yaml does not declare it/);
    expect(problems).toMatch(/museum-island\.yaml: criterion is stated, and berlin\/city\.yaml does not declare it/);
  });

  it('refuses a declared field the table lacks, holds at another version, or calls machinery', () => {
    const problems = problemsWith({ 'city.yaml': declaring(`${all}, height_m: 1, editions: 1, constructor: 1`) }).join('\n');
    expect(problems).toMatch(/berlin\/city\.yaml: height_m is declared, and the field table has no such field/);
    expect(problems).toMatch(/berlin\/city\.yaml: constructor is declared, and the field table has no such field/);
    expect(problems).toMatch(/editions is declared, and it is the pipeline's machinery/);
    const later = { ...registry, fields: { ...registry.fields, construction: { ...registry.fields.construction!, version: 2 } } };
    write(BERLIN);
    expect(validateGold(dir, later, coverage).problems.join('\n'))
      .toMatch(/construction is declared at version 1, and the field table holds it at 2: its meaning changed/);
  });

  it('names a field the table retired, in a file and in a declaration', () => {
    const fields = { ...registry.fields };
    delete fields.iconic;
    const retired = { ...registry, fields, retired: { iconic: 'renamed to famous (#0)' } };
    write(BERLIN);
    const problems = validateGold(dir, retired, coverage).problems.join('\n');
    expect(problems).toMatch(/bust-of-nefertiti\.yaml: statements: iconic is retired: renamed to famous/);
    expect(problems).toMatch(/berlin\/city\.yaml: iconic is declared, and the field table retired it: renamed to famous/);
  });
});

describe('a ground of another source than OpenStreetMap', () => {
  const SQUARE = [[[13.39, 52.51], [13.41, 52.51], [13.41, 52.52], [13.39, 52.51]]];
  const kept = (geometry: object, properties: object = {}): string => JSON.stringify({ type: 'Feature', properties, geometry });
  const withDataset = (value: string): string => (BERLIN['museum-island.yaml'] ?? '').replace(/outline: .*/, `outline: ${value}`);
  const NAMED = withDataset('{dataset: "https://daten.berlin.de/datensaetze/ortsteile", feature: Museumsinsel, licence: CC BY 4.0}');

  function readWith(island: string, shapes: Record<string, string>) {
    write({ ...BERLIN, 'museum-island.yaml': island });
    mkdirSync(join(dir, 'berlin', 'shapes'));
    for (const [name, text] of Object.entries(shapes)) writeFileSync(join(dir, 'berlin', 'shapes', name), text);
    return validateGold(dir, registry, coverage);
  }

  it('takes one named with its feature and licence, and gives the subject the shape kept of it', () => {
    const { subjects, problems } = readWith(NAMED, { 'museum-island.geojson': kept({ type: 'Polygon', coordinates: SQUARE }) });
    expect(problems).toEqual([]);
    expect(subjects.get('berlin/museum-island')?.shape?.type).toBe('Polygon');
  });

  it('refuses a dataset under an open licence whose shape is not in the folder', () => {
    expect(problemsWith({ 'museum-island.yaml': NAMED })).toEqual(['berlin/museum-island.yaml: names a dataset under an open licence, and keeps no shape of it in shapes/']);
  });

  it('refuses one with no licence, no feature or no page', () => {
    for (const bad of ['{dataset: "https://daten.berlin.de/x", feature: Museumsinsel}', '{dataset: "https://daten.berlin.de/x", licence: CC0}',
      '{dataset: Ortsteile, feature: Museumsinsel, licence: CC0}']) {
      expect(problemsWith({ 'museum-island.yaml': withDataset(bad) }).join('\n'), bad).toMatch(/museum-island\.yaml: statements\.outline/);
    }
  });

  it('refuses a kept shape no file names a dataset for: another subject\'s, an OpenStreetMap object\'s, a line where an outline is named', () => {
    const polygon = kept({ type: 'Polygon', coordinates: SQUARE });
    expect(readWith(NAMED, { 'neues-museum.geojson': polygon }).problems.join('\n')).toMatch(/shapes\/neues-museum\.geojson: the outline of berlin\/neues-museum\.yaml names no one dataset/);
    rmSync(join(dir, 'berlin'), { recursive: true });
    expect(readWith(withDataset('{osm: way/4}'), { 'museum-island.geojson': polygon }).problems.join('\n')).toMatch(/names no one dataset/);
    rmSync(join(dir, 'berlin'), { recursive: true });
    expect(readWith(NAMED, { 'museum-island.geojson': kept({ type: 'LineString', coordinates: SQUARE[0]! }) }).problems.join('\n')).toMatch(/the line of berlin\/museum-island\.yaml/);
  });

  it('refuses a licence it does not know, however open it sounds', () => {
    for (const licence of ['CC BY-NC 4.0', 'CC BY-ND 4.0', 'Not stated', 'open']) {
      expect(problemsWith({ 'museum-island.yaml': NAMED.replace('CC BY 4.0', licence) }).join('\n'), licence).toMatch(/licence/);
    }
  });

  it.each(['not stated', 'non-commercial'])('takes the address of a dataset whose licence is %s, and refuses to keep its shape', (licence) => {
    const silent = NAMED.replace('CC BY 4.0', licence);
    expect(problemsWith({ 'museum-island.yaml': silent })).toEqual([]);
    expect(readWith(silent, { 'museum-island.geojson': kept({ type: 'Polygon', coordinates: SQUARE }) }).problems.join('\n')).toContain(`the dataset's licence is "${licence}", so its shape is not kept`);
  });

  it('refuses a shape file that is no polygon or line of the world, or says itself what its statement says', () => {
    const open = [[[13.39, 52.51], [13.41, 52.51], [13.41, 52.52], [13.4, 52.52]]];
    const projected = [[[391000, 5820000], [392000, 5820000], [392000, 5821000], [391000, 5820000]]];
    for (const bad of ['not json', kept({ type: 'Point', coordinates: [13.4, 52.5] }), kept({ type: 'Polygon', coordinates: open }),
      kept({ type: 'Polygon', coordinates: projected }), kept({ type: 'Polygon', coordinates: SQUARE }, { licence: 'CC0' })]) {
      expect(readWith(NAMED, { 'museum-island.geojson': bad }).problems[0], bad).toMatch(/^berlin\/shapes\/museum-island\.geojson: /);
      rmSync(join(dir, 'berlin'), { recursive: true });
    }
    expect(readWith(NAMED, { 'Museum Island.json': '{}' }).problems.join('\n')).toMatch(/holds <slug>\.geojson files only/);
  });
});

describe('the EDTF subset', () => {
  it('takes the subset and refuses the rest', () => {
    for (const date of ['1855', '1855-02', '2024-02-29', '-0250', '196X', '19XX', '1911~', '-019X']) expect(isEdtf(date), date).toBe(true);
    for (const date of ['0000', '1855-13', '2023-02-29', '55', '1855/1860', 'Y-538800000', '']) expect(isEdtf(date), date).toBe(false);
    expect(isEdtf('', true)).toBe(true);
    expect(isEdtf('..', true)).toBe(true);
  });

  it('orders the ends of a period across the era and within a decade', () => {
    expect(endsBeforeItStarts('-0250', '-0300')).toBe(true);
    expect(endsBeforeItStarts('-0300', '-0250')).toBe(false);
    expect(endsBeforeItStarts('-0001', '0001')).toBe(false);
    expect(endsBeforeItStarts('1965', '196X')).toBe(false);
    expect(endsBeforeItStarts('1975', '196X')).toBe(true);
  });
});
