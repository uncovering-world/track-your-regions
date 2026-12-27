/**
 * What the archaeology run answers for the museums its source holds a record of
 * and the run does not write (#3252), and which of the finds placed nowhere its
 * own rule refused, against `pipelineFixture.ts`'s world.
 */

import { describe, expect, it } from 'vitest';
import { collect, item, world, type World } from './pipelineFixture.js';

describe('the finds at the places the run does not write', () => {
  it('answers the finds of the museums it holds a record of and does not admit (#3252)', async () => {
    // The Uffizi is refused and holds the Venus de' Medici; the National Palace
    // Museum holds nothing here, and only a link of the source's asks after it.
    const recorded = ['Q51252', 'Q540668', 'Q6373', 'Q22647'];
    const out = await collect(world(), { recorded });

    expect(item(out, 'Q51252')).toBeUndefined();
    expect(out.unwritten.map((venue) => [venue.qid, venue.artworks.map((find) => find.externalId)])).toEqual([['Q51252', ['Q774967']]]);
    // Placed anywhere, at a museum it writes or not: what the floor there counts.
    // The Rosetta Stone is at the British Museum, which Art Museums keeps out by name.
    expect(out.placedToday).toEqual(expect.arrayContaining(['Q774967', 'Q465762', 'Q48584']));

    const linked = await collect(world(), { recorded, previousPlacements: { Q11126402: ['Q540668'] } });
    expect(linked.unwritten).toContainEqual({ qid: 'Q540668', artworks: [] });
    expect(linked.placedToday).not.toContain('Q11126402');
  });

  it('names no find at a site it writes, unless a link already stands there (#3252)', async () => {
    // The Pompeii Lakshmi's statement names the dig itself.
    const out = await collect(world(), { recorded: ['Q43332'] });
    expect(out.items.find((one) => one.qid === 'Q43332')?.type).toBe('site');
    expect(out.unwritten).toEqual([]);

    const linked = await collect(world(), { recorded: ['Q43332'], previousPlacements: { Q24269542: ['Q43332'] } });
    expect(linked.unwritten.map((venue) => venue.qid)).toEqual(['Q43332']);
  });
});

describe('the finds placed nowhere that the run\'s own rule refused (ADR-0339)', () => {
  const [LOUVRE, UFFIZI] = ['Q19675', 'Q51252'];
  // The fixture's own work, stated at no museum.
  const WORK = 'Q900001';
  const SCULPTURE = 'Q860861';
  const STELE = 'Q178743';
  const bust = { label: 'A bust', sitelinks: 15, cls: SCULPTURE, clsLabel: 'sculpture', broadRoot: SCULPTURE, classes: [SCULPTURE], statements: [] };
  const refusedOf = async (find: Partial<World['finds'][string]> | null, venue: string, opts: Parameters<typeof collect>[1] = {}) => {
    const w = world();
    if (find) w.finds[WORK] = { ...bust, ...find };
    const out = await collect(w, { previousPlacements: { [WORK]: [venue] }, ...opts });
    expect(out.placedToday).not.toContain(WORK);
    return [...out.refusedFinds];
  };

  it('names a sculpture of 1538, which the run read and its find rule refuses', async () => {
    expect(await refusedOf({ year: 1538 }, UFFIZI)).toEqual([WORK]);
    expect(await refusedOf({ year: 1538 }, LOUVRE)).toEqual([WORK]);
  });

  it('leaves a work it read nothing of, or no class of, to the floor', async () => {
    expect(await refusedOf(null, UFFIZI)).toEqual([]);
    expect(await refusedOf({ year: 1538, cls: undefined, broadRoot: undefined, classes: [] }, UFFIZI)).toEqual([]);
  });

  it('leaves a find its rule takes to the floor: placed nowhere, it may have been missed', async () => {
    expect(await refusedOf({ year: -300 }, UFFIZI)).toEqual([]);
  });

  it('leaves to the floor what a museum it admits would keep whatever the rule says', async () => {
    // An undated sculpture in a museum of archaeology (ADR-0229).
    expect(await refusedOf({}, LOUVRE)).toEqual([]);
    expect(await refusedOf({}, UFFIZI)).toEqual([WORK]);
    // A work another kind handed over there (ADR-0102).
    const handedOver = (venue: string) => ({
      handOvers: new Map([[WORK, { sourceId: 3, by: 'Public art', reason: 'inside-a-venue', heldIn: [venue] }]]),
    });
    expect(await refusedOf({ year: 1538 }, LOUVRE, handedOver(LOUVRE))).toEqual([]);
    expect(await refusedOf({ year: 1538 }, UFFIZI, handedOver(UFFIZI))).toEqual([WORK]);
  });

  it('names a find below the fame floor only where the readership was read and does not name it', async () => {
    const stele = { sitelinks: 5, cls: STELE, clsLabel: 'stele', broadRoot: undefined, classes: [STELE] };
    expect(await refusedOf(stele, UFFIZI)).toEqual([WORK]);
    expect(await refusedOf(stele, UFFIZI, { underFloorFinds: async () => ['Q900002'] })).toEqual([WORK]);
    // No year of readers read, and one the readers name.
    expect(await refusedOf(stele, UFFIZI, { underFloorFinds: async () => [] })).toEqual([]);
    expect(await refusedOf(stele, UFFIZI, { underFloorFinds: async () => [WORK] })).toEqual([]);
  });
});
