/**
 * Tests for the one column publishing cannot assign from a changeset entry.
 *
 * `metadata` is reported **one key at a time** since ADR-0039, as
 * `metadata.<key>`, and `nextMetadata` resolves the selected keys into one
 * column. Its own file beside `publishController.test.ts`, which had reached
 * the length the lint draws the line at; the client and the helpers are shared
 * through `publishController.fixtures.ts`, so every file testing publishing
 * describes one server.
 *
 * The rule worth pinning hardest is the credit's (#722): it is the credit of
 * the *stored picture*. On all but one of the cards that hold one there is no
 * picture change at all, so the pin stays null and the credit's own entry
 * decides.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// The pairing drain opens a connection of its own, outside the fake client.
vi.mock('../../services/sync/mergeProposalFinder.js', () => ({
  drainPairing: vi.fn(async () => ({ places: 0, wholeCatalogue: false, open: 0, fromWikidata: 0, fromList: 0 })),
}));

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

// Placement opens its own transaction on its own connection, so driving it
// through the fake client would prove nothing; mocked as a module, as the two
// sibling files mock it.
vi.mock('../../services/sync/regionAssignmentService.js', () => ({
  worldViewsWithGeometry: vi.fn(async () => [1, 4]),
  assignRegionsForExperiences: vi.fn(async () => 3),
}));

/** A place-owned key beside the credit, and the run's rewrite of it. */
const U1 = 'https://whc.unesco.org/en/list/1264';
const U2 = 'https://whc.unesco.org/en/list/1264/';

import {
  grantScope, makeClient, mockedConnect, mockedQuery, none, only, publish,
} from './publishController.fixtures.js';

beforeEach(() => {
  mockedQuery.mockReset();
  mockedConnect.mockReset();
});

describe('the metadata column, which no single entry describes', () => {
  const heldKeys = (row: Record<string, unknown>, proposal: unknown[]) => makeClient({
    row: { curation_state: 'auto', pending_change_sync_log_id: 53, ...row },
    proposal: proposal as never,
  });

  /**
   * The picture this call wrote, or undefined where it wrote none.
   *
   * Asserted beside the credit in every test that publishes `imageUrl`: these
   * are about what the credit does *when the picture lands*, and they would all
   * pass over a publication that never wrote it.
   */
  const picture = (queries: Array<{ sql: string; params: unknown[] }>) => {
    const update = only(queries, 'UPDATE experiences');
    const at = /image_url = \$(\d+)/.exec(update.sql);
    return at ? update.params[Number(at[1]) - 1] : undefined;
  };

  const written = (queries: Array<{ sql: string; params: unknown[] }>) => {
    const update = only(queries, 'UPDATE experiences');
    const index = Number(/metadata = \$(\d+)/.exec(update.sql)![1]) - 1;
    return JSON.parse(String(update.params[index]));
  };

  it('answers a site\'s danger stays alone and leaves the place\'s own key open (#2648)', async () => {
    grantScope();
    // Bamiyan's card under a gated source: the run holds a stay from 2003 and
    // a key of the place's own, each its own row, so a curator can take the
    // stay alone. The stays are the World Heritage membership's, written to
    // its own table.
    const stay = { from: { year: 2003, month: null, day: null }, ended: false, until: null };
    const { client, queries } = heldKeys({ metadata: { unescoUrl: U1 } }, [
      { field: 'heritage.danger', old: null, new: [stay], held: true },
      { field: 'metadata.wikipediaUrl', new: 'https://en.wikipedia.org/wiki/Bamiyan', held: true },
    ]);

    const res = await publish({ heldFields: ['heritage.danger'], expectedSyncLogId: 53 }, client);

    // The stay, as UNESCO's run would have written it, onto the membership published.
    const stays = only(queries, 'INSERT INTO record_danger_periods');
    expect(stays.params[0]).toBe(77);
    expect(JSON.parse(String(stays.params[1]))).toEqual([expect.objectContaining({ from_year: 2003, ended: false, source_id: 1 })]);
    // And nothing of the place's: its own metadata is not written at all.
    expect(queries.some(q => q.sql.includes('UPDATE experiences') && /metadata = \$/.test(q.sql))).toBe(false);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedFields: ['heritage.danger'], heldLeftOpen: 1,
    }));
    expect(none(queries, 'pending_change_sync_log_id = NULL')).toBe(true);
  });

  it('publishes a place\'s makers as its rows, and nothing of them onto its metadata (#2651)', async () => {
    grantScope();
    // The Statue of Liberty's card, held for a list the run read: the makers
    // are rows of their own, written whole after the place's columns.
    const makers = [{ label: 'Frédéric Auguste Bartholdi', role: 'creator' }, { label: 'Gustave Eiffel', role: 'creator' }];
    const { client, queries } = heldKeys({ metadata: { sitelinksCount: 120 } }, [
      { field: 'makers', old: null, new: makers, held: true },
      { field: 'metadata.website', old: null, new: 'https://example.org', held: true },
    ]);

    await publish({ heldFields: ['makers', 'metadata.website'], expectedSyncLogId: 53 }, client);

    expect(written(queries)).toEqual({ sitelinksCount: 120, website: 'https://example.org' });
    const insert = queries.find(q => q.sql.includes('INSERT INTO experience_makers'));
    expect(JSON.parse(insert?.params?.[1] as string)).toEqual([
      { ordinal: 0, item: null, label: 'Frédéric Auguste Bartholdi', role: 'creator', article: null },
      { ordinal: 1, item: null, label: 'Gustave Eiffel', role: 'creator', article: null },
    ]);
  });

  it('writes the credit where the run offers the picture the row already has', async () => {
    grantScope();
    // A curator published the picture row earlier, so the run still proposes
    // it and the stored value already matches. The credit beside it belongs to
    // what the row shows.
    const { client, queries } = heldKeys({
      image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20citadel.jpg', metadata: {},
    }, [
      { field: 'imageUrl', new: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20citadel.jpg', held: true },
      { field: 'metadata.imageCredit', new: { author: 'JUNG Mi-gyeong' }, held: true },
    ]);

    await publish({ heldFields: ['metadata.imageCredit'], expectedSyncLogId: 53 }, client);

    expect(written(queries)).toEqual({ imageCredit: { author: 'JUNG Mi-gyeong' } });
  });

  it('keeps the credit where the run says nothing about it', async () => {
    grantScope();
    const { client, queries } = heldKeys({
      image_url: 'https://whc.unesco.org/document/141884',
      metadata: { imageCredit: { author: 'JUNG Mi-gyeong' } },
    }, [{ field: 'imageUrl', new: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20citadel.jpg', held: true }]);

    await publish({ expectedSyncLogId: 53 }, client);

    // A key is reported only where it differs, so a run saying nothing about
    // the credit is *asserting* the stored one — the same photographer for the
    // new picture. Reading the silence as "no credit offered" would delete a
    // credit the run stands behind, on every call that publishes a picture.
    // This is `creditPin`'s first guard and the module's most-exercised path.
    expect(picture(queries)).toBe('http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20citadel.jpg');
    expect(none(queries, 'metadata = ')).toBe(true);
  });

  it('keeps the stored credit where the picture is not published', async () => {
    grantScope();
    const { client, queries } = heldKeys({
      metadata: { unescoUrl: U1, imageCredit: { author: 'Someone Else' } },
    }, [
      { field: 'imageUrl', new: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20citadel.jpg', held: true },
      { field: 'metadata.unescoUrl', old: U1, new: U2, held: true },
      { field: 'metadata.imageCredit', old: { author: 'Someone Else' }, new: { author: 'JUNG Mi-gyeong' }, held: true },
    ]);

    await publish({ heldFields: ['metadata.unescoUrl'], expectedSyncLogId: 53 }, client);

    // A credit naming the photographer of a picture nobody is shown is a false
    // statement about a real person.
    expect(written(queries)).toEqual({
      unescoUrl: U2, imageCredit: { author: 'Someone Else' },
    });
  });

  it('leaves a claimed credit alone even where the picture lands', async () => {
    grantScope();
    const { client, queries } = heldKeys({
      curated_fields: ['metadata.imageCredit'],
      metadata: { imageCredit: { author: 'The curator’s own' } },
    }, [
      { field: 'imageUrl', new: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20citadel.jpg', held: true },
      { field: 'metadata.imageCredit', old: { author: 'The curator’s own' }, new: { author: 'JUNG Mi-gyeong' }, held: true },
    ]);

    await publish({ heldFields: ['imageUrl'], expectedSyncLogId: 53 }, client);

    // A curator who claimed the credit on its own has answered this already —
    // `editExperience` claims it where the edit put a value in it — and their
    // value wins over the rule that ties it to the picture.
    expect(written(queries)).toEqual({ imageCredit: { author: 'The curator’s own' } });
  });

  it('applies a key the source dropped', async () => {
    grantScope();
    const { client, queries } = heldKeys({ metadata: { a: 1, website: 'w' } }, [
      { field: 'metadata.website', old: 'w', held: true },
    ]);

    await publish({ expectedSyncLogId: 53 }, client);

    // Recorded as an entry with no value. Kept, the run would propose the same
    // removal every time, and this endpoint would clear the pointer without
    // ever applying it.
    expect(written(queries)).toEqual({ a: 1 });
  });

  describe('once every key is a fact of its own', () => {
    it('skips a key a curator claimed after the run, under its own name', async () => {
      grantScope();
      // A claim on a metadata key names the key (ADR-0077 decision 3), so the
      // skip list reaches it through `claimKeyFor` like any other claim, and
      // publishing reports the site's page as the curator's rather than
      // applying the source's over it.
      const { client } = heldKeys(
        { metadata: { unescoUrl: U1 }, curated_fields: ['metadata.unescoUrl'] },
        [{ field: 'metadata.unescoUrl', old: U1, new: 'https://whc.unesco.org/en/list/208/gallery', held: true }],
      );

      const res = await publish({ expectedSyncLogId: 53 }, client);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        claimedFieldsSkipped: ['metadata.unescoUrl'], appliedFields: [],
      }));
    });

    it('answers the picture and its credit together, as a work already did', async () => {
      grantScope();
      // The asymmetry this removes: a work's credit was a field of its own and
      // was paired with its picture, while the object's rode inside the
      // catch-all and could be refused while the photograph landed -- a
      // photograph on the site under nobody's name. Now the object's credit is
      // `metadata.imageCredit`, so naming the picture answers both.
      const { client, queries } = heldKeys(
        { metadata: { imageCredit: { author: 'The old photograph\u2019s' } }, image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20by%20day.jpg' },
        [
          { field: 'imageUrl', old: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20by%20day.jpg', new: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20at%20dusk.jpg', held: true },
          {
            field: 'metadata.imageCredit',
            old: { author: 'The old photograph\u2019s' },
            new: { author: 'JUNG Mi-gyeong' },
            held: true,
          },
        ],
      );

      const res = await publish({ heldFields: ['imageUrl'], expectedSyncLogId: 53 }, client);

      expect(picture(queries)).toBe('http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20at%20dusk.jpg');
      expect(written(queries)).toEqual({ imageCredit: { author: 'JUNG Mi-gyeong' } });
      // The write alone proves nothing -- the credit pin would land it anyway.
      // What the pairing decides is whether the credit was *answered*: without
      // it the row stays open, the pointer stands, and the card comes back
      // asking about a credit already on the site.
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ heldLeftOpen: 0 }));
      const answers = queries
        .filter(q => q.sql.includes('INSERT INTO experience_held_decisions'))
        .map(q => q.params[3]);
      expect(answers.sort()).toEqual(['imageUrl', 'metadata.imageCredit']);
    });

    it('drops a stored credit when the picture lands and the run offers none', async () => {
      grantScope();
      // The run changed the photograph and fetched no credit for it -- the
      // ordinary Commons miss. The stored credit names a photograph nobody will
      // see, so it may not stay; nobody is credited and the catalogue check
      // says so, which is the honest outcome.
      const { client, queries } = heldKeys(
        { metadata: { imageCredit: { author: 'The old photograph\u2019s' } }, image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20by%20day.jpg' },
        [
          { field: 'imageUrl', old: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20by%20day.jpg', new: 'http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20at%20dusk.jpg', held: true },
          {
            field: 'metadata.imageCredit',
            old: { author: 'The old photograph\u2019s' },
            new: undefined,
            held: true,
          },
        ],
      );

      await publish({ heldFields: ['imageUrl'], expectedSyncLogId: 53 }, client);

      expect(picture(queries)).toBe('http://commons.wikimedia.org/wiki/Special:FilePath/Bam%20at%20dusk.jpg');
      expect(written(queries)).toEqual({});
    });

    it('refuses to publish a picture the product may not show', async () => {
      grantScope();
      // A card filed before ADR-0043 can still be carrying the portal's own
      // photograph as its proposal, and publishing it would put back what a
      // repair has just taken off the row. Two of these stood on this database
      // when the rule landed. Refused whole rather than published without the
      // picture: dropping a value while clearing the pointer would leave it
      // proposed by every run and applied by none.
      const { client, queries } = heldKeys({ image_url: null }, [
        { field: 'imageUrl', old: null, new: 'https://whc.unesco.org/document/141884', held: true },
      ]);

      const res = await publish({ heldFields: ['imageUrl'], expectedSyncLogId: 53 }, client);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        error: expect.stringContaining('imageUrl'),
      }));
      none(queries, 'UPDATE experiences');
    });

    it('writes a key the source named __proto__, rather than losing it to the prototype', async () => {
      grantScope();
      // The key comes from the source, and every source key is an entry of its
      // own now. Plain assignment would hit the accessor on `Object.prototype`:
      // the value lands on the object's prototype, `JSON.stringify` never sees
      // it, and the column is written without the fact the curator just
      // published -- success reported, nothing stored.
      const { client, queries } = heldKeys(
        { metadata: { a: 1 } },
        [{ field: 'metadata.__proto__', old: undefined, new: { hostile: true }, held: true }],
      );

      await publish({ heldFields: ['metadata.__proto__'], expectedSyncLogId: 53 }, client);

      // Asserted by own-property, not against a literal: `{ __proto__: ... }`
      // in an object literal sets the prototype too, so the expectation would
      // have been `{ a: 1 }` and would have passed against the defect.
      const stored = written(queries) as Record<string, unknown>;
      expect(Object.hasOwn(stored, '__proto__')).toBe(true);
      expect(Object.getOwnPropertyDescriptor(stored, '__proto__')?.value)
        .toEqual({ hostile: true });
      expect(stored.a).toBe(1);
    });

    it('names the credit on its own where the run holds no picture change', async () => {
      grantScope();
      // All but one of the cards holding a credit hold no picture change at all:
      // the run fetched the photographer of the picture the page has been
      // showing all along, and publishing that one fact names them.
      const { client, queries } = heldKeys(
        { metadata: {}, image_url: 'https://shown' },
        [{
          field: 'metadata.imageCredit', old: undefined,
          new: { author: 'Graciela Gonzalez Brigas' }, held: true,
        }],
      );

      await publish({ heldFields: ['metadata.imageCredit'], expectedSyncLogId: 53 }, client);

      expect(picture(queries)).toBeUndefined();
      expect(written(queries)).toEqual({ imageCredit: { author: 'Graciela Gonzalez Brigas' } });
    });
  });
});
