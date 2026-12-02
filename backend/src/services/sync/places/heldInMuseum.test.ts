/**
 * #2721: a place an admitted museum holds is the museum's work. Statements as
 * the development subset holds them on 2026-12-02 (best rank, no end).
 */

import { describe, it, expect, vi } from 'vitest';

const query = vi.fn();
vi.mock('../../../db/index.js', () => ({ pool: { query: (...args: unknown[]) => query(...args) } }));

import { readAdmittedMuseums, heldInMuseum, refuseHeldInMuseums, statementsThrough, type HeldStatements } from './heldInMuseum.js';
import type { FilteredEntity } from '../syncContract.js';

const PERGAMON_ALTAR = 'Q158058';
const PERGAMON_MUSEUM = 'Q157298';
const TEMPLE_OF_DENDUR = 'Q1186970';
const MET = 'Q160236';
const ST_GEORGES_CHAPEL = 'Q2449634';
const WINDSOR_CASTLE = 'Q42646';
const AKROTIRI = 'Q421232';
const PALAIS_SAINT_PIERRE = 'Q2820699';
const LYON_FINE_ARTS = 'Q511';

const museums = new Map([
  [PERGAMON_MUSEUM, 'Pergamon Museum'],
  [MET, 'Metropolitan Museum of Art'],
  [WINDSOR_CASTLE, 'Windsor Castle'],
  [LYON_FINE_ARTS, 'Museum of Fine Arts of Lyon'],
]);

const statements = (over: Partial<HeldStatements>): HeldStatements => ({ locations: [], collections: [], parents: [], ...over });

const OWN: Record<string, HeldStatements> = {
  // Located in the Pergamon Museum since 1930; in the collection of the Antikensammlung Berlin.
  [PERGAMON_ALTAR]: statements({ locations: [PERGAMON_MUSEUM], collections: ['Q475394'] }),
  // Located in the Met and, by a statement nobody ended, in Dendur; in the Met's collection since 1968.
  [TEMPLE_OF_DENDUR]: statements({ locations: [MET, 'Q22350866'], collections: [MET] }),
  // Located in Windsor and in Windsor Castle, and part of the castle.
  [ST_GEORGES_CHAPEL]: statements({ locations: ['Q464955', WINDSOR_CASTLE], parents: [WINDSOR_CASTLE] }),
  // Located in the village of Akrotiri, part of Santorini: under its shelter, where it was dug.
  [AKROTIRI]: statements({ locations: ['Q24475205'], parents: ['Q129296'] }),
};

const AROUND: Record<string, Pick<HeldStatements, 'locations' | 'parents'>> = {
  [PERGAMON_MUSEUM]: { locations: ['Q2013767'], parents: ['Q700216'] },
  [MET]: { locations: [], parents: [] },
  [WINDSOR_CASTLE]: { locations: ['Q464955'], parents: ['Q1459037'] },
  // The museum is located in the palace it fills.
  [LYON_FINE_ARTS]: { locations: [PALAIS_SAINT_PIERRE], parents: [] },
};
const around = new Map(Object.entries(AROUND));

describe('heldInMuseum', () => {
  it('hands the Pergamon Altar to the museum it stands in', () => {
    expect(heldInMuseum(PERGAMON_ALTAR, OWN[PERGAMON_ALTAR], museums, around)).toEqual({
      why: { code: 'inside-a-venue', evidence: { container: PERGAMON_MUSEUM, containerLabel: 'Pergamon Museum', holder: 'museum' } },
      heldIn: [PERGAMON_MUSEUM],
    });
  });

  it('hands the Temple of Dendur to the Met, once, whatever else its location names', () => {
    expect(heldInMuseum(TEMPLE_OF_DENDUR, OWN[TEMPLE_OF_DENDUR], museums, around)?.heldIn).toEqual([MET]);
  });

  it('keeps St George\'s Chapel, part of the castle that is the museum', () => {
    expect(heldInMuseum(ST_GEORGES_CHAPEL, OWN[ST_GEORGES_CHAPEL], museums, around)).toBeNull();
  });

  it('keeps Akrotiri, whose location is no museum', () => {
    expect(heldInMuseum(AKROTIRI, OWN[AKROTIRI], museums, around)).toBeNull();
  });

  it('keeps a place a museum was built inside: the Museum of Fine Arts of Lyon is located in the Palais Saint-Pierre', () => {
    // The palace states nothing of the museum in the subset; posed here, the
    // museum's own location still says it stands inside the palace.
    expect(heldInMuseum(PALAIS_SAINT_PIERRE, statements({ locations: [LYON_FINE_ARTS] }), museums, around)).toBeNull();
  });

  it('reads a collection alone as held by the museum', () => {
    expect(heldInMuseum(TEMPLE_OF_DENDUR, statements({ collections: [MET] }), museums, around)?.why).toEqual({
      code: 'held-by', evidence: { owner: MET, ownerLabel: 'Metropolitan Museum of Art', holder: 'museum', how: 'in the collection of' },
    });
  });

  it('holds nothing when the museum is not admitted', () => {
    expect(heldInMuseum(PERGAMON_ALTAR, OWN[PERGAMON_ALTAR], new Map(), around)).toBeNull();
  });
});

describe('refuseHeldInMuseums', () => {
  const read = vi.fn(async (qids: string[]) => new Map(qids.flatMap((qid) => {
    const known = OWN[qid] ?? (AROUND[qid] && statements(AROUND[qid]));
    return known ? [[qid, known] as const] : [];
  })));

  it('moves what a museum holds to the refusals with the museums that hold it, and asks nothing of a museum row', async () => {
    const items = [
      { qid: PERGAMON_ALTAR, label: 'Pergamon Altar', type: 'site' },
      { qid: AKROTIRI, label: 'Akrotiri', type: 'site' },
      { qid: PERGAMON_MUSEUM, label: 'Pergamon Museum', type: 'museum' },
    ];
    const filtered: FilteredEntity[] = [];
    const refused = await refuseHeldInMuseums(items, filtered, read, museums,
      { id: (i) => i.qid, name: (i) => i.label, type: (i) => i.type, judged: (i) => i.type !== 'museum' }, '[Archaeology]');
    expect(refused).toBe(1);
    expect(items.map((i) => i.qid)).toEqual([AKROTIRI, PERGAMON_MUSEUM]);
    expect(filtered).toEqual([{
      externalId: PERGAMON_ALTAR, name: 'Pergamon Altar', type: 'site', heldIn: [PERGAMON_MUSEUM],
      why: { code: 'inside-a-venue', evidence: { container: PERGAMON_MUSEUM, containerLabel: 'Pergamon Museum', holder: 'museum' } },
    }]);
    expect(read.mock.calls[0][0]).toEqual([PERGAMON_ALTAR, AKROTIRI]);
  });
});

describe('statementsThrough', () => {
  it('takes what the gather read, and asks Wikidata only for the rest, pausing before each batch', async () => {
    const sparql = vi.fn(async () => []);
    const pause = vi.fn(async () => undefined);
    const read = statementsThrough(sparql, new Map([[PERGAMON_ALTAR, OWN[PERGAMON_ALTAR]]]), pause);
    const answer = await read([PERGAMON_ALTAR, PERGAMON_MUSEUM]);
    expect(answer.get(PERGAMON_ALTAR)).toBe(OWN[PERGAMON_ALTAR]);
    expect(answer.has(PERGAMON_MUSEUM)).toBe(true);
    const asked = sparql.mock.calls.map((call) => String((call as unknown[])[0])).join('\n');
    expect(asked).toContain(PERGAMON_MUSEUM);
    expect(asked).not.toContain(PERGAMON_ALTAR);
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('asks nothing when the gather read every item', async () => {
    const sparql = vi.fn(async () => []);
    await statementsThrough(sparql, new Map([[AKROTIRI, OWN[AKROTIRI]]]))([AKROTIRI]);
    expect(sparql).not.toHaveBeenCalled();
  });
});

describe('readAdmittedMuseums', () => {
  it('names each museum once, by the name the catalogue shows', async () => {
    query.mockResolvedValueOnce({ rows: [{ external_id: PERGAMON_MUSEUM, name: 'Pergamon Museum' }] });
    expect(await readAdmittedMuseums()).toEqual(new Map([[PERGAMON_MUSEUM, 'Pergamon Museum']]));
    expect(query.mock.calls[0][1]).toEqual([2, 5]);
  });
});
