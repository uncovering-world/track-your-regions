import { describe, expect, it } from 'vitest';
import type { PoolWork, RawStatement } from './queries.js';
import { unplacedWorksOf } from './unplacedWorks.js';

const work = (qid: string, label: string, sitelinks: number): PoolWork => ({
  qid, label, sitelinks, imageUrl: null, creators: [], made: null, type: 'sculpture', typeQid: null,
} as PoolWork);
const at = (qid: string, venue: string, ended = false): RawStatement =>
  ({ work: qid, venue, property: 'P276', rank: 'normal', ended } as RawStatement);
const entity = (qid: string) => `http://www.wikidata.org/entity/${qid}`;

const KELLS = work('Q204221', 'Book of Kells', 53);
const POLLOCK = work('Q1769529', 'No. 5, 1948', 22);
const MADURODAM = work('Q747322', 'Madurodam', 33);

describe('the works the run asks a curator about', () => {
  it('asks the famous and unplaced, best known first, with where their items say they are', async () => {
    const asked: string[] = [];
    const run = async (query: string) => {
      asked.push(query);
      return [{ e: { type: 'uri', value: entity(MADURODAM.qid) } }];
    };
    const placed = work('Q128910', 'The Last Supper', 84);
    const lost = work('Q41553', 'Colossus of Rhodes', 92);
    const little = work('Q1', 'A little-known work', 21);
    const works = await unplacedWorksOf(run as never, {
      pool: new Map([POLLOCK, KELLS, MADURODAM, placed, lost, little].map(w => [w.qid, w])),
      statements: new Map([[KELLS.qid, [at(KELLS.qid, 'Q258464'), at(KELLS.qid, 'Q999', true)]]]),
      placed: { [placed.qid]: ['Q244952'] },
      unseen: { [lost.qid]: { reason: 'destroyed' } },
    }, qid => ({ Q258464: 'Library of Trinity College Dublin', Q999: 'Abbey of Kells' })[qid]);
    expect(works.map(w => [w.name, w.statedAt])).toEqual([
      ['Book of Kells', ['Library of Trinity College Dublin']],
      ['No. 5, 1948', []],
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).not.toContain(placed.qid);
  });
});
