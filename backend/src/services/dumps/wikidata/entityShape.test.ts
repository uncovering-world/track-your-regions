import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { shapeFindings } from '../shapeCheck.js';
import { at, dumpLine, item } from './dumpLineFixture.js';
import { ENTITY_SHAPE } from './entityShape.js';

/** The real dump's lines: the cut of the 2026-12-07 dump the subset's cut spec builds from (`cuts/README.md`). */
async function cutLines(): Promise<string[]> {
  const text = gunzipSync(await readFile(new URL('../cuts/wikidata/wikidata-20261207-all.json.gz', import.meta.url))).toString('utf8');
  return text.split('\n').filter(line => line !== '');
}

/** Cologne Cathedral, Q4176, as the dump writes it. */
const cathedral = dumpLine('Q4176', 'Cologne Cathedral', [
  { property: 31, value: item(56242215), qualifier: { property: 642, item: 33506 } },
  { property: 625, value: at(50.9413, 6.9583) },
  { property: 1435, value: item(9259) },
], { sitelinks: { enwiki: 'Cologne Cathedral', dewiki: 'Kölner Dom' }, descriptions: { en: 'cathedral in Cologne, Germany' } });

/** A sample of `n` lines, the JSON array's brackets around them as in the dump. */
const sample = (line: string, n = 10) => ['[', ...Array<string>(n).fill(line), ']'];

describe("the shape of Wikidata's JSON dump the subset build relies on (#2077)", () => {
  it("holds on every record of the real dump's cut", async () => {
    const lines = await cutLines();
    expect(lines.length).toBeGreaterThan(20);
    expect(shapeFindings(lines, ENTITY_SHAPE)).toEqual([]);
  });

  it('holds on a line written as the dump writes it, and reads no record in the brackets', () => {
    expect(shapeFindings(sample(cathedral), ENTITY_SHAPE)).toEqual([]);
    expect(shapeFindings(['[', ']'], ENTITY_SHAPE)).toEqual([]);
  });

  it('names a dump that writes the id before the type, which the scan would read as no entity', () => {
    const moved = cathedral.replace('{"type":"item","id":"Q4176",', '{"id":"Q4176","type":"item",');
    expect(shapeFindings(sample(moved), ENTITY_SHAPE)).toEqual([
      "the first pass's scan does not read the entity's type and id first in 10 of 10 records",
    ]);
  });

  it("names a dump that writes a hash on a statement's main snak, which the scan would read as a qualifier's", () => {
    const hashed = cathedral.replaceAll('"mainsnak":{"snaktype":"value",', '"mainsnak":{"hash":"0f","snaktype":"value",');
    expect(shapeFindings(sample(hashed), ENTITY_SHAPE)).toEqual([
      "a statement with a value is missed by the first pass's scan in 10 of 10 records",
      "a statement's item value is missed by the first pass's scan in 10 of 10 records",
    ]);
  });

  it('names a dump that moved what the compact form keeps: a label\'s text, a sitelink\'s title, a statement\'s rank', () => {
    const renamed = cathedral
      .replace('"language":"en","value":"Cologne Cathedral"', '"language":"en","text":"Cologne Cathedral"')
      .replace('"site":"enwiki","title":', '"site":"enwiki","name":')
      .replaceAll('"rank":"normal"', '"rank":1');
    expect(shapeFindings(sample(renamed), ENTITY_SHAPE)).toEqual([
      "a statement's id, rank or main snak is not where the subset reads it in 10 of 10 records",
      "a label's or a description's text is not where the subset reads it in 10 of 10 records",
      "a sitelink's title is not where the subset reads it in 10 of 10 records",
    ]);
  });

  it('lets one odd record in a hundred through', () => {
    const moved = cathedral.replace('{"type":"item","id":"Q4176",', '{"id":"Q4176","type":"item",');
    expect(shapeFindings([...Array<string>(99).fill(cathedral), moved], ENTITY_SHAPE)).toEqual([]);
    expect(shapeFindings([...Array<string>(98).fill(cathedral), moved, moved], ENTITY_SHAPE)).toHaveLength(1);
  });
});
