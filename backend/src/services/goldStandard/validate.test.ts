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

const DECLARED = 'fields: {name: 1, shape: 1, location: 1, outline: 1, part_of: 1, construction: 1, maker: 1, held_at: 1, iconic: 1, placed_in: 1, type: 1, criterion: 1, listed: 1}\n';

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

function write(files: Record<string, string>, gaps = '[]\n', classes = '[]\n'): void {
  mkdirSync(join(dir, 'berlin'), { recursive: true });
  writeFileSync(join(dir, 'gaps.yaml'), gaps);
  writeFileSync(join(dir, 'gap-classes.yaml'), classes);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'berlin', name), text);
}

/** The problems of Berlin with `name` replaced by `text` (or removed, for null), and other files added. */
function problemsWith(changes: Record<string, string | null>, gaps?: string, classes?: string): string[] {
  const files = { ...BERLIN };
  for (const [name, text] of Object.entries(changes)) {
    if (text === null) delete files[name];
    else files[name] = text;
  }
  write(files, gaps, classes);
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

  it('refuses a file that is no <slug>.yaml, and a skipped slug that is no survey line', () => {
    const problems = problemsWith({ 'Neues_Museum.yaml': BERLIN['currywurst.yaml'] ?? '', 'notes.yml': 'x: 1\n' }).join('\n');
    expect(problems).toMatch(/berlin\/Neues_Museum\.yaml: a gold folder holds <slug>\.yaml files only/);
    expect(problems).toMatch(/berlin\/notes\.yml: a gold folder holds <slug>\.yaml files only/);
    const typo = problemsWith({ 'city.yaml': `complete: false\n${DECLARED}skipped: [{slug: pergamon-alter, reason: "closed"}]\n` });
    expect(typo.join('\n')).toMatch(/pergamon-alter is skipped, but it is no line of expectations\/berlin\.jsonl/);
  });

  it('refuses a reference to no gold file, and to a work where a place stands', () => {
    const missing = BERLIN['bust-of-nefertiti.yaml']?.replace('value: neues-museum', 'value: egyptian-museum-charlottenburg') ?? '';
    expect(problemsWith({ 'bust-of-nefertiti.yaml': missing }).join('\n')).toMatch(/held_at names egyptian-museum-charlottenburg, which no gold file is/);
    const wrongSort = BERLIN['currywurst.yaml']?.replace('placed_in: Germany > Berlin', 'placed_in: Germany > Berlin\n  replica_of: bust-of-nefertiti') ?? '';
    expect(problemsWith({ 'currywurst.yaml': wrongSort }).join('\n')).toMatch(/replica_of names bust-of-nefertiti, a work, where a place stands/);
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

  it('refuses a gap whose class is not defined, a class defined twice, and a class no gap is in', () => {
    const unlisted = `${BERLIN['bust-of-nefertiti.yaml'] ?? ''}unmodelled:\n  - {fact: "the bust lacks its left eye", missing: "a work's state"}\n`;
    const gap = (name: string): string => `- {fact: "the bust lacks its left eye", subject: berlin/bust-of-nefertiti, class: ${name}, missing: "a work's state"}\n`;
    const defined = (...names: string[]): string => names.map((name) => `- {class: ${name}, definition: "a definition"}\n`).join('');
    expect(problemsWith({ 'bust-of-nefertiti.yaml': unlisted }, gap('work-state'), defined('work-state'))).toEqual([]);
    expect(problemsWith({ 'bust-of-nefertiti.yaml': unlisted }, gap('work-sate'), defined('work-state')))
      .toEqual(['gaps.yaml: berlin/bust-of-nefertiti: work-sate is no class of gap-classes.yaml', 'gap-classes.yaml: work-state holds no gap; remove it with its last entry']);
    expect(problemsWith({ 'bust-of-nefertiti.yaml': unlisted }, gap('work-state'), defined('work-state', 'work-state')))
      .toEqual(['gap-classes.yaml: work-state is defined twice']);
    expect(problemsWith({ 'bust-of-nefertiti.yaml': unlisted }, `- {fact: "the bust lacks its left eye", subject: berlin/bust-of-nefertiti, missing: "a work's state"}\n`, defined('work-state')).join('\n'))
      .toMatch(/gaps\.yaml/);
  });

  it('refuses a folder no survey region names, a city with no city.yaml, and a gap naming no subject', () => {
    expect(problemsWith({ 'city.yaml': null }).join('\n')).toMatch(/berlin\/city\.yaml: the file is missing/);
    const classes = '- {class: work-state, definition: "the state a work is in"}\n';
    const gaps = '- {fact: "the bust is shown under a glass of its own", subject: berlin/glass-case, class: work-state, missing: "a work inside a work"}\n';
    expect(problemsWith({}, gaps, classes).join('\n')).toMatch(/gaps\.yaml: berlin\/glass-case is no gold file/);
    const unlisted = `${BERLIN['bust-of-nefertiti.yaml'] ?? ''}unmodelled:\n  - {fact: "the bust lacks its left eye", missing: "a work's state"}\n`;
    expect(problemsWith({ 'bust-of-nefertiti.yaml': unlisted }).join('\n')).toMatch(/unmodelled "the bust lacks its left eye" is not in gaps\.yaml under berlin\/bust-of-nefertiti/);
    const listed = '- {fact: "the bust lacks its left eye", subject: berlin/bust-of-nefertiti, class: work-state, missing: "a work\'s state"}\n';
    expect(problemsWith({ 'bust-of-nefertiti.yaml': unlisted }, listed, classes)).toEqual([]);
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
