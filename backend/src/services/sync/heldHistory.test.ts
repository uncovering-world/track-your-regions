import { beforeEach, describe, expect, it, vi } from 'vitest';

const { client, write } = vi.hoisted(() => ({
  client: { query: vi.fn(), release: vi.fn() },
  write: vi.fn(),
}));
vi.mock('../../db/index.js', () => ({ pool: { connect: async () => client, query: vi.fn() } }));
vi.mock('./heritageWrites.js', async (actual) => ({ ...(await actual<typeof import('./heritageWrites.js')>()), writeHeritage: write }));

import { writeHeldHistory } from './heldHistory.js';
import type { HeritageReading } from './heritageWrites.js';

const day = (year: number, month: number | null = null, dayOf: number | null = null) => ({
  year, month, day: dayOf, span: null, circa: false, property: null, statement: null,
});

/** Liverpool – Maritime Mercantile City as the intake reads it from Wikidata: 2004 – 21 July 2021, in danger from 2012. */
const liverpool: HeritageReading = {
  criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 136,
  listing: { from: day(2004), ended: true, until: day(2021, 7, 21), ending: 'delisted' },
  openStay: null,
  stated: [{ from: day(2012), ended: false, until: null }],
  // A site struck off the List: the dataset no longer holds it.
  statesParties: null,
};

/** The client's answers in the order the write asks: the lock, the gate, then the record's three tables. */
function answers(listings: Array<Record<string, unknown>> = []) {
  client.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM experiences WHERE id')) return { rows: [{ id: 7, name: 'Liverpool – Maritime Mercantile City' }] };
    if (sql.includes('AS held')) return { rows: [{ gated: true, held: true, claimed: null }] };
    if (sql.includes('FROM record_listings')) return { rows: listings };
    return { rows: [] };
  });
}

describe('the history of a site held as former', () => {
  beforeEach(() => {
    client.query.mockReset();
    write.mockReset().mockResolvedValue({ written: [], held: [], claimed: [] });
  });

  it('writes its history under the place\'s lock, through the gate the upsert reads', async () => {
    answers();
    await writeHeldHistory({ recordId: 41, experienceId: 7 }, liverpool);
    expect(write).toHaveBeenCalledWith(client, { id: 7 }, 41, liverpool, { gated: true, held: true, claimed: [] });
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  it('fills in a held former site with no rows: its listing to 21 July 2021 and its stay, past the gate as first dates', async () => {
    answers();
    const { changeSet, name } = await writeHeldHistory({ recordId: 41, experienceId: 7 }, liverpool, { dryRun: true });
    expect(name).toBe('Liverpool – Maritime Mercantile City');
    const listing = changeSet.changedFields.find((c) => c.field === 'heritage.listing');
    expect(listing?.passedTheGate).toBe('first-date');
    expect(listing?.new).toEqual([expect.objectContaining({ ended: true, until: day(2021, 7, 21), ending: 'delisted' })]);
    const stays = changeSet.changedFields.find((c) => c.field === 'heritage.danger');
    // Closed on the day the listing ended, as the record keeps it.
    expect(stays?.new).toEqual([expect.objectContaining({ from: day(2012), ended: true, until: day(2021, 7, 21) })]);
    expect(changeSet.heldFields).toEqual([]);
    expect(changeSet.changeType).toBe('updated');
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(write).not.toHaveBeenCalled();
  });

  it('never proposes again a listing end a curator decided', async () => {
    // A curator closed the listing on the missing card before the run read the history.
    answers([{
      from_year: 2004, from_month: null, from_day: null, from_span: null, from_circa: false, from_property: null, from_statement: null,
      ended: true, until_year: 2021, until_month: null, until_day: null, until_span: null, until_circa: false,
      until_property: null, until_statement: null, ending: 'delisted', source_id: 11, decided_by: 3,
    }]);
    const { changeSet } = await writeHeldHistory({ recordId: 41, experienceId: 7 }, liverpool, { dryRun: true });
    expect([...changeSet.changedFields, ...changeSet.heldFields].map((c) => c.field)).not.toContain('heritage.listing');
  });
});
