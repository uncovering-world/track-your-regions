import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * A work's article (#1608, #2717), as the treasure writer stores it: the URL
 * and a flag saying whether the run asked, resolved through the statement
 * rather than by position, as `treasureWriter.test.ts` resolves the gate.
 */

vi.mock('../../../db/index.js', () => {
  const query = vi.fn();
  return {
    pool: { query, connect: vi.fn(async () => ({ query, release: vi.fn() })) },
    rollbackQuietly: vi.fn(),
  };
});
vi.mock('../curationDecay.js', () => ({ retirePassAfterNewContent: vi.fn() }));
vi.mock('./linkWithdrawal.js', () => ({ reconcileLinks: vi.fn().mockResolvedValue({ returned: [], withdrawn: [] }) }));

import { pool } from '../../../db/index.js';
import { upsertVenueTreasures } from './treasureWriter.js';
import type { ProcessedContent } from '../types.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

const MONA_LISA: ProcessedContent = {
  externalId: 'Q12418', name: 'Mona Lisa', treasureType: 'painting', artists: ['Leonardo da Vinci'],
  made: { year: 1503, month: null, day: null, span: null, circa: false }, imageUrl: null, sitelinksCount: 140,
};

/** What the upsert of one work bound for the article: the URL, and whether the run asked. */
async function articleSent(offered: Partial<ProcessedContent>): Promise<{ url: unknown; asked: unknown; sql: string }> {
  mockedQuery.mockReset();
  mockedQuery.mockResolvedValue({ rows: [] });
  mockedQuery.mockResolvedValueOnce({ rows: [] }); // the snapshot of what the works held
  mockedQuery.mockResolvedValueOnce({ rows: [{ first: false }] }); // whether these are the museum's first works
  mockedQuery.mockResolvedValueOnce({ rows: [{ id: 900, name: 'Mona Lisa' }] }); // the upsert
  mockedQuery.mockResolvedValueOnce({ rows: [{ treasure_id: 900 }] }); // the link

  await upsertVenueTreasures(77, [{ ...MONA_LISA, ...offered }], { fetched: new Map(), stored: new Map() },
    { syncLogId: 1, withdrawalSkippedReason: null, sourceId: 2 }, []);

  const [sql, params] = mockedQuery.mock.calls[2] as [string, unknown[]];
  const flag = Number(/wikipedia_url = CASE WHEN \$(\d+)::boolean/.exec(sql)![1]) - 1;
  const url = Number(/NOW\(\), NOW\(\),\s*\$(\d+),/.exec(sql)![1]) - 1;
  return { url: params[url], asked: params[flag], sql };
}

beforeEach(() => mockedQuery.mockReset());

describe("a work's article", () => {
  it('is stored where the run read one', async () => {
    const sent = await articleSent({ wikipediaUrl: 'https://en.wikipedia.org/wiki/Mona_Lisa' });
    expect({ url: sent.url, asked: sent.asked }).toEqual({ url: 'https://en.wikipedia.org/wiki/Mona_Lisa', asked: true });
  });

  it('is stored in its own edition where the run chose another language', async () => {
    const sent = await articleSent({ wikipediaUrl: 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin' });
    expect({ url: sent.url, asked: sent.asked }).toEqual({ url: 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin', asked: true });
  });

  it('is stored as none where the run read the work and found none', async () => {
    const sent = await articleSent({ wikipediaUrl: null });
    expect({ url: sent.url, asked: sent.asked }).toEqual({ url: null, asked: true });
  });

  it("is left as the row holds it where the run did not ask", async () => {
    const sent = await articleSent({});
    expect(sent.asked).toBe(false);
    expect(sent.sql).toContain('ELSE treasures.wikipedia_url END');
  });
});

describe("what placed a link, on its placement (ADR-0225 narrowing ADR-0166 decision 3)", () => {
  /** What the link statement bound for the placement: its evidence and the source that handed the work over. */
  const placementSent = (): { sql: string; evidence: unknown; handedBy: unknown } => {
    const [sql, params] = mockedQuery.mock.calls[3] as [string, unknown[]];
    return { sql, evidence: params[4], handedBy: params[5] };
  };

  it('says the shelf where only English Wikipedia files the work at the museum (the Dead Sea Scrolls)', async () => {
    await articleSent({ placedBy: 'shelf' });
    expect(placementSent()).toMatchObject({ evidence: 'shelf', handedBy: null });
  });

  it("says the venue's side where the venue's statements found the work (the Pergamon Altar, typed altar)", async () => {
    await articleSent({ placedBy: 'venue_side' });
    expect(placementSent()).toMatchObject({ evidence: 'venue_side', handedBy: null });
  });

  it('names the source that handed the work over (the Ecstasy of Saint Teresa, refused by Public art)', async () => {
    await articleSent({ handedBy: { sourceId: 3, words: 'Public art: held in the Cornaro Chapel' }, placedBy: 'venue_side' });
    expect(placementSent()).toMatchObject({ evidence: 'hand_over', handedBy: 3 });
  });

  it("says the work's own statement otherwise (the Mona Lisa), and a later run's answer replaces the stored one", async () => {
    await articleSent({});
    const sent = placementSent();
    expect(sent).toMatchObject({ evidence: 'statement', handedBy: null });
    expect(sent.sql.replace(/\s+/g, ' ')).toContain(
      'ON CONFLICT (link_id, membership_id) DO UPDATE SET evidence = EXCLUDED.evidence, handed_by_source_id = EXCLUDED.handed_by_source_id',
    );
  });

  it('keeps no shelf mark in the metadata, which holds the credit alone', async () => {
    const { sql } = await articleSent({ placedBy: 'shelf' });
    const [, params] = mockedQuery.mock.calls[2] as [string, unknown[]];
    expect(params[8]).toBeNull();
    expect(sql).not.toContain('placedBy');
  });
});
