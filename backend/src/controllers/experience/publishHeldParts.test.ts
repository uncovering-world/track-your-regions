/**
 * Tests for publishing the held fields of an object's parts (ADR-0037).
 *
 * The held-proposal half of publishing, one level down: a place's name, a
 * work's attribution, picture and credit, kept out of rows readers can already
 * see and recorded in the changeset's contents record. Its own file beside
 * `publishController.test.ts`, which had reached the length the lint draws the
 * line at; the client and the helpers are shared through
 * `publishController.fixtures.ts`, so every file testing publishing describes
 * one server.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tidyLabelSql } from '../../services/sync/labelFold.js';

// The pairing drain opens a connection of its own, outside the fake client.
vi.mock('../../services/sync/mergeProposalFinder.js', () => ({
  drainPairing: vi.fn(async () => ({ places: 0, wholeCatalogue: false, open: 0, fromWikidata: 0, fromList: 0 })),
}));

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  // Mirrors the real one, returning the rollback's own failure — which is what
  // `client.release()` needs to destroy a client carrying an open transaction.
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

// Mocked as a module rather than through the pool: placement opens its own
// transaction on its own connection, so driving it through the fake client would
// prove nothing about whether it ran off this one.
vi.mock('../../services/sync/regionAssignmentService.js', () => ({
  worldViewsWithGeometry: vi.fn(async () => [1, 4]),
  assignRegionsForExperiences: vi.fn(async () => 3),
}));

import {
  grantScope, makeClient, membershipWrite, mockedConnect, mockedQuery, none, noWrites, only, type ProposedPart, publish,
} from './publishController.fixtures.js';


beforeEach(() => {
  mockedQuery.mockReset();
  mockedConnect.mockReset();
});

/**
 * The held fields of an object's parts (ADR-0037): a place's name, a work's
 * attribution, picture and credit, kept out of rows readers can already see
 * and recorded in the changeset's contents record. Publishing is the one
 * writer that applies them, and what is worth pinning is the same set of
 * promises the object's held fields carry — the value comes from the run's own
 * record, a claim is skipped rather than refused, an unwritable field refuses
 * the whole call, the staleness check covers a proposal held on parts alone —
 * plus the two a part adds: the row is the one `partRecord.ts` resolves, locked,
 * and a part the record names that no row answers to is reported, not 409ed.
 */
describe('publishing the held fields of an object\'s parts', () => {
  const MONTSEGUR: ProposedPart = {
    item: { name: 'Château de Montésgur', ref: '1755-004' },
    fields: [{ field: 'name', old: 'Château de Montésgur', new: 'Château de Montségur', held: true }],
  };
  const MONTSEGUR_ROW = {
    id: 88, name: 'Château de Montésgur', ordinal: 4, curated_fields: [], latitude: 42.88, longitude: 1.83,
  };
  const OLD_FILE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Wine%20Glass.jpg';
  const NEW_FILE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Wine%20Glass%202.jpg';
  const NEW_CREDIT = { author: 'Someone Else', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };
  const WINE_GLASS: ProposedPart = {
    item: { name: 'The Wine Glass', ref: 'Q782639' },
    fields: [
      { field: 'artists', old: ['Johannes Vermeer'], new: ['Jan Vermeer van Haarlem the Elder'], held: true },
      { field: 'image_url', old: OLD_FILE, new: NEW_FILE, held: true },
      { field: 'metadata.imageCredit', old: { author: 'Mbzt' }, new: NEW_CREDIT, held: true },
    ],
  };
  const WINE_GLASS_ROW = { id: 3102, name: 'The Wine Glass', curated_fields: [] };
  const HELD_ROW = { curation_state: 'verified', pending_change_sync_log_id: 64 };

  it('writes a held place name onto the row the record resolves to, locked', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [MONTSEGUR] } },
      parts: { location: MONTSEGUR_ROW },
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    // Resolved and locked through the one rule the card resolves by, scoped to
    // this experience — a reference alone is duplicated on nine objects.
    const lock = only(queries, 'FOR UPDATE OF rec');
    expect(lock.sql).toContain('WHERE crec.whole_id = $1');
    expect(lock.params).toEqual([5, '1755-004', 'Château de Montésgur']);
    const write = only(queries, 'SET reported_name = COALESCE($3::text');
    // The line's record, the site it has to be a part of (the lock's), and its name.
    expect(write.params).toEqual([88, 5, 'Château de Montségur', null, null]);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{ kind: 'locations', name: 'Château de Montésgur', fields: ['name'], claimedFieldsSkipped: [] }],
    }));
    expect(JSON.parse(String(only(queries, 'INSERT INTO experience_curation_log').params[4])))
      .toMatchObject({ parts: [{ kind: 'locations', name: 'Château de Montésgur', fields: ['name'] }] });
  });

  it('writes a held place name as a person would type it, however the run recorded it', async () => {
    grantScope();
    // A rename recorded before the writers tidied (#835): the record carries
    // the run of spaces the run saw, the column holds the tidied name since
    // migration 047, and publishing must not put the run back.
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [{
        item: { name: 'Geoagiu  / Drumul Romanilor', ref: '906-002' },
        fields: [{ field: 'name', old: 'Geoagiu  / Drumul Romanilor', new: 'Geoagiu  / Drumul  Romanilor (Germisara)', held: true }],
      }] } },
      parts: { location: { ...MONTSEGUR_ROW, id: 9972, name: 'Geoagiu / Drumul Romanilor' } },
    });

    await publish({ expectedSyncLogId: 64 }, client);

    const write = only(queries, 'SET reported_name = COALESCE($3::text');
    expect(write.params).toEqual([9972, 5, 'Geoagiu / Drumul Romanilor (Germisara)', null, null]);
  });

  it("writes a held component's own picture, its credit, its subtitle (#1270) and its article (#1963) on its part", async () => {
    grantScope();
    const riesi = 'http://commons.wikimedia.org/wiki/Special:FilePath/Riesi%20Pfahlbau.jpg';
    const credit = { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };
    const article = 'https://en.wikipedia.org/wiki/Riesi';
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [{
        item: { name: 'Riesi', ref: '1363-002' },
        fields: [
          { field: 'image_url', old: null, new: riesi, held: true },
          { field: 'metadata.imageCredit', old: null, new: credit, held: true },
          { field: 'subtitle', old: null, new: 'prehistoric pile dwelling in Switzerland', held: true },
          { field: 'metadata.wikipediaUrl', old: null, new: article, held: true },
        ],
      }] } },
      parts: { location: { ...MONTSEGUR_ROW, id: 9203, name: 'Riesi' } },
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    // A part's own fields, on its row (ADR-0156 decision 3), through its one writer.
    const write = only(queries, 'UPDATE experiences e');
    expect(write.params[0]).toBe(5);
    expect(JSON.parse(write.params[1] as string)).toEqual([{
      part_id: 600,
      fields: {
        image_url: riesi, 'metadata.imageCredit': credit,
        subtitle: 'prehistoric pile dwelling in Switzerland', 'metadata.wikipediaUrl': article,
      },
      add_claims: [], drop_claims: [],
    }]);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{
        kind: 'locations', name: 'Riesi', fields: ['image_url', 'metadata.imageCredit', 'subtitle', 'metadata.wikipediaUrl'], claimedFieldsSkipped: [],
      }],
    }));
  });

  it("records no answer for a kept-out subtitle of a part the changeset names by its reference alone", async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [{
        item: { name: null, ref: '1363-002' },
        fields: [{ field: 'subtitle', old: null, new: 'prehistoric pile dwelling in Switzerland', held: true }],
      }] } },
      parts: { location: { ...MONTSEGUR_ROW, id: 9203, name: 'Riesi' } },
      partKeptOut: true,
    });

    await publish({ expectedSyncLogId: 64 }, client);

    expect(queries.find(q => q.sql.includes('INSERT INTO experience_held_decisions'))?.params ?? [])
      .not.toContain(JSON.stringify('prehistoric pile dwelling in Switzerland'));
  });

  it("names a held subtitle a curator's choice of the part's item kept out as skipped, and records no answer for it", async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [{
        item: { name: 'Riesi', ref: '1363-002' },
        fields: [
          { field: 'name', old: 'Riesi', new: 'Riesi pile dwelling', held: true },
          { field: 'subtitle', old: null, new: 'prehistoric pile dwelling in Switzerland', held: true },
        ],
      }] } },
      parts: { location: { ...MONTSEGUR_ROW, id: 9203, name: 'Riesi' } },
      partKeptOut: true,
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{ kind: 'locations', name: 'Riesi', fields: ['name'], claimedFieldsSkipped: ['subtitle'] }],
    }));
    const insert = only(queries, 'INSERT INTO experience_held_decisions');
    expect(insert.params).toContain(JSON.stringify('Riesi pile dwelling'));
    expect(insert.params).not.toContain(JSON.stringify('prehistoric pile dwelling in Switzerland'));
  });

  it('writes a held work\'s title and makers as a person would type them', async () => {
    grantScope();
    // A record written by a backend that did not tidy (#835): the title and
    // the makers carry the runs the run saw, and publishing must not put them
    // back into the columns migration 047 cleaned. The made date is not a name.
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { treasures: { changed: [{
        item: { name: 'St. John  on Patmos', ref: 'Q2390197' },
        fields: [
          { field: 'name', old: 'St. John  on Patmos', new: ' St. John  on  Patmos (Berlin) ', held: true },
          { field: 'artists', old: ['Hieronymus Bosch'], new: [' Hieronymus  Bosch ', 'Workshop  of Bosch'], held: true },
          { field: 'made', old: { year: 1489, month: null, day: null, span: null, circa: false },
            new: { year: 1505, month: null, day: null, span: null, circa: false }, held: true },
        ],
      }] } },
      parts: { treasure: { id: 3122, name: 'St. John on Patmos', curated_fields: [] } },
    });

    await publish({ expectedSyncLogId: 64 }, client);

    const write = only(queries, 'UPDATE treasures SET name');
    // The work, then the venue whose token the write spends (experience 5).
    expect(write.params).toEqual([
      3122, 5, 'St. John on Patmos (Berlin)', ['Hieronymus Bosch', 'Workshop of Bosch'], 1505, null, null, null, false, null, null, null, null, false,
    ]);
  });

  it('writes a held work\'s attribution and picture with the credit the run fetched for it', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { treasures: { changed: [WINE_GLASS] } },
      parts: { treasure: WINE_GLASS_ROW },
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    // Through this experience's own link, so a record naming a work another
    // venue holds writes nothing here.
    const lock = only(queries, 'AS artists_curated');
    expect(lock.sql).toContain('et.experience_id = $1');
    expect(lock.sql).toContain('FOR UPDATE');
    // Every work the publish writes was taken first, ascending, in one
    // statement, so two venues sharing works meet them in one order (#1095).
    // The first ordered lock names the held work beside the pending ones; the
    // one publishContents takes after it finds those rows already held.
    const ordered = queries.find((q) => q.sql.includes('ORDER BY t.id'));
    expect(ordered?.sql).toContain('FOR UPDATE');
    expect(ordered?.params).toContainEqual(['Q782639']);
    expect(queries.indexOf(ordered!)).toBeLessThan(queries.indexOf(lock));
    const write = only(queries, 'UPDATE treasures SET artists');
    expect(write.sql).toContain('image_url = $');
    // The credit rides with the picture: a hosted picture carries a credit, and
    // the next run is not the thing publishing this one.
    expect(write.sql).toContain("'imageCredit'");
    expect(write.sql).toContain('updated_at = NOW()');
    // And only through a link of the venue whose lock this transaction holds.
    expect(write.sql).toContain('et.experience_id = $2');
    expect(write.params).toEqual([3102, 5, ['Jan Vermeer van Haarlem the Elder'], NEW_FILE, JSON.stringify(NEW_CREDIT)]);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{
        kind: 'treasures', name: 'The Wine Glass',
        fields: ['artists', 'image_url', 'metadata.imageCredit'], claimedFieldsSkipped: [],
      }],
    }));
  });

  it('publishes one field of one part, named as the record names it', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { treasures: { changed: [WINE_GLASS] } },
      parts: { treasure: WINE_GLASS_ROW },
    });

    const res = await publish({
      heldParts: [{ kind: 'treasures', ref: 'Q782639', name: 'The Wine Glass', fields: ['image_url', 'metadata.imageCredit'] }],
      expectedSyncLogId: 64,
    }, client);

    // #722, and the case ADR-0037 was written from: Wikidata moved this
    // painting to an obscure namesake and changed its photograph in the same
    // run. The picture can be taken and the attribution left standing.
    const write = only(queries, 'UPDATE treasures SET image_url');
    expect(write.sql).not.toContain('artists = ');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{
        kind: 'treasures', name: 'The Wine Glass',
        fields: ['image_url', 'metadata.imageCredit'], claimedFieldsSkipped: [],
      }],
      heldLeftOpen: 1,
    }));
    // The attribution is still the open question, so the card stays.
    expect(membershipWrite(queries).sql)
      .not.toContain('pending_change_sync_log_id = NULL');
  });

  it('takes a work\'s picture and its credit as one answer', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { treasures: { changed: [WINE_GLASS] } },
      parts: { treasure: WINE_GLASS_ROW },
    });

    const res = await publish({
      heldParts: [{ kind: 'treasures', ref: 'Q782639', name: 'The Wine Glass', fields: ['image_url'] }],
      expectedSyncLogId: 64,
    }, client);

    // A hosted picture carries a credit, and a per-row answer must not be the
    // thing that separates them (#722): naming one names the other, so the work
    // cannot end up showing a new photograph under the old photographer's name.
    // The attribution, which is a different fact, stays open.
    const write = only(queries, 'UPDATE treasures SET image_url');
    expect(write.sql).toContain(`'imageCredit'`);
    expect(write.sql).not.toContain('artists = ');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{
        kind: 'treasures', name: 'The Wine Glass',
        fields: ['image_url', 'metadata.imageCredit'], claimedFieldsSkipped: [],
      }],
      heldLeftOpen: 1,
    }));
  });

  it('accepts a selection naming both halves of the pair where the run held one', async () => {
    grantScope();
    // The record's own shape decides which rows exist: a run that changed a
    // work's picture without changing its credit holds one of the two. A card
    // echoing the pair back must not be refused for naming the row the matcher
    // already reached through its partner — an unmatched entry refuses the
    // whole call.
    const PICTURE_ONLY: ProposedPart = {
      item: { name: 'The Wine Glass', ref: 'Q782639' },
      fields: [{ field: 'image_url', old: OLD_FILE, new: NEW_FILE, held: true }],
    };
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { treasures: { changed: [PICTURE_ONLY] } },
      parts: { treasure: WINE_GLASS_ROW },
    });

    const res = await publish({
      heldParts: [{
        kind: 'treasures', ref: 'Q782639', name: 'The Wine Glass',
        fields: ['image_url', 'metadata.imageCredit'],
      }],
      expectedSyncLogId: 64,
    }, client);

    expect(res.status).not.toHaveBeenCalledWith(409);
    expect(only(queries, 'UPDATE treasures SET image_url').params).toEqual([3102, 5, NEW_FILE]);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{
        kind: 'treasures', name: 'The Wine Glass',
        fields: ['image_url'], claimedFieldsSkipped: [],
      }],
    }));
  });

  it('does not lock a part no row of the selection names', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [MONTSEGUR] }, treasures: { changed: [WINE_GLASS] } },
      parts: { location: MONTSEGUR_ROW, treasure: WINE_GLASS_ROW },
    });

    await publish({
      heldParts: [{ kind: 'locations', ref: '1755-004', name: 'Château de Montésgur', fields: ['name'] }],
      expectedSyncLogId: 64,
    }, client);

    // A lock taken for a row this call does not answer is a lock for nothing,
    // and it would hold a work's row for the length of an unrelated write.
    expect(none(queries, 'FROM treasures t')).toBe(true);
  });

  it('skips a part field somebody already answered', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { treasures: { changed: [WINE_GLASS] } },
      parts: { treasure: WINE_GLASS_ROW },
      answered: [{ kind: 'treasures', ref: 'Q782639', name: 'The Wine Glass', field: 'artists' }],
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    // Refused: the namesake is not the painter. The picture and its credit are
    // still the run's to give, and the whole-card button writes those alone.
    const write = only(queries, 'UPDATE treasures SET image_url');
    expect(write.sql).not.toContain('artists = ');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{
        kind: 'treasures', name: 'The Wine Glass',
        fields: ['image_url', 'metadata.imageCredit'], claimedFieldsSkipped: [],
      }],
      heldLeftOpen: 0,
    }));
  });

  it('leaves a part\'s field the curator has since claimed as they wrote it, and says so', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { treasures: { changed: [WINE_GLASS] } },
      parts: { treasure: { ...WINE_GLASS_ROW, curated_fields: ['artists'] } },
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    // Skipped, not refused: whose attribution it is and whether readers may see
    // the rest are different questions, and both can be open at once.
    // Named by its first assignment: the object publish also passes the
    // museum's unread works with `UPDATE treasures SET curation_state`.
    const write = only(queries, 'UPDATE treasures SET image_url');
    expect(write.sql).not.toContain('artists =');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [expect.objectContaining({
        fields: ['image_url', 'metadata.imageCredit'], claimedFieldsSkipped: ['artists'],
      })],
    }));
  });

  it('refuses the whole call over a part field it cannot write, leaving the pointer standing', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [{
        item: MONTSEGUR.item,
        fields: [{ field: 'description', old: 'A castle', new: 'A Cathar castle', held: true }],
      }] } },
      parts: { location: MONTSEGUR_ROW },
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    // A line holds no description of its own, so a record carrying one is a
    // shape this code has never seen: the safety net the object's own writer
    // has, since nothing held may be dropped in silence.
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('description'),
      pendingChangeSyncLogId: 64,
    }));
    expect(noWrites(queries)).toBe(true);
  });

  it('applies the staleness check to a proposal held on parts alone', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [MONTSEGUR] } },
      parts: { location: MONTSEGUR_ROW },
    });

    // The card names the run; a caller naming nothing was shown nothing to
    // answer, and publishing would apply a value the curator never saw.
    const res = await publish({}, client);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ pendingChangeSyncLogId: 64 }));
    expect(noWrites(queries)).toBe(true);
  });

  it('writes the parts on a fields-only publish and never on a contents publish', async () => {
    grantScope();
    const fields = makeClient({
      row: HELD_ROW, contents: { locations: { changed: [MONTSEGUR] } }, parts: { location: MONTSEGUR_ROW },
    });
    await publish({ fieldsOnly: true, expectedSyncLogId: 64 }, fields.client);
    expect(only(fields.queries, 'SET reported_name = COALESCE($3::text').params).toEqual([88, 5, 'Château de Montségur', null, null]);
    expect(none(fields.queries, 'UPDATE source_records rec SET curation_state')).toBe(true);

    grantScope();
    const contents = makeClient({
      row: HELD_ROW, contents: { locations: { changed: [MONTSEGUR] } }, parts: { location: MONTSEGUR_ROW },
    });
    await publish({ contentsOnly: true }, contents.client);
    // A contents publish leaves the object's row, its pointer and its held
    // proposal exactly as they were — a part's held field is part of that.
    expect(none(contents.queries, 'SET reported_name = COALESCE($3::text')).toBe(true);
    expect(none(contents.queries, 'FOR UPDATE OF rec')).toBe(true);
  });

  it('reports a part the record names that no offered row answers to, and publishes the rest', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [MONTSEGUR] }, treasures: { changed: [WINE_GLASS] } },
      parts: { location: null, treasure: WINE_GLASS_ROW },
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    // The source withdrew the place after proposing the rename: the row is
    // shown to nobody, so there is nothing to apply and nothing to refuse — and
    // 409ing would leave a card no answer can clear.
    expect(none(queries, 'SET reported_name = COALESCE($3::text')).toBe(true);
    expect(only(queries, 'UPDATE treasures SET artists').params[0]).toBe(3102);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      partsNotFound: [{ kind: 'locations', name: 'Château de Montésgur', reason: 'withdrawn' }],
      appliedParts: [expect.objectContaining({ kind: 'treasures' })],
    }));
    expect(queries.at(-1)?.sql).toBe('COMMIT');
  });

  // Maloti-Drakensberg Park lists its two halves under one reference,
  // `985ter-001`: Sehlabathebe National Park (Lesotho) and uKhahlamba
  // Drakensberg Park (South Africa). The record names a part by reference and
  // name, so the name decides between them — until a curator renames one from
  // the held card, which claims `name` on it and leaves no row answering to the
  // record's name (#833).
  const UKHAHLAMBA: ProposedPart = {
    item: { name: 'uKhahlamba Drakensberg Park', ref: '985ter-001' },
    fields: [{ field: 'name', old: 'uKhahlamba Drakensberg Park', new: 'Ukhahlamba-Drakensberg Park', held: true }],
  };

  it('finds a place the curator renamed from the card by the claim the rename left, not by the lowest id', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [UKHAHLAMBA] } },
      parts: { location: { id: 7486, name: 'uKhahlamba-Drakensberg Park', curated_fields: ['name'] } },
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    // The one rule the card resolves by: the record's name first, then the
    // curator's claim, and the lowest id only among rows the name admits. The
    // mocked lane cannot run the statement, so it pins the terms and their
    // order; the rule itself was run on the live rows 7485/7486, where the old
    // ordering handed this record to Sehlabathebe.
    const lock = only(queries, 'FOR UPDATE OF rec');
    expect(lock.params).toEqual([5, '985ter-001', 'uKhahlamba Drakensberg Park']);
    expect(lock.sql).toMatch(/ORDER BY cand\.named DESC, cand\.renamed DESC, cand\.id/);
    expect(lock.sql).toContain("('name' = ANY(cpart.curated_fields)) AS renamed");
    // And the name term compares by the store rule on both sides: the record
    // holds the name as the run saw it, which before #835 could carry the run
    // of spaces migration 047 has since taken out of the row.
    expect(lock.sql.replace(/\s+/g, ' ')).toContain(
      `${tidyLabelSql('crec.reported_name')} IS NOT DISTINCT FROM ${tidyLabelSql('$3')}`.replace(/\s+/g, ' '),
    );
    // The stored name is the curator's, so the run's own proposal — a different
    // spelling — is skipped as claimed rather than written over the correction.
    expect(none(queries, 'SET reported_name = COALESCE($3::text')).toBe(true);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      appliedParts: [{
        kind: 'locations', name: 'uKhahlamba Drakensberg Park', fields: [], claimedFieldsSkipped: ['name'],
      }],
    }));
  });

  it('reports a place the rule cannot tell from its sibling, and writes onto neither', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: HELD_ROW,
      contents: { locations: { changed: [UKHAHLAMBA] } },
      // Both halves renamed since the run: the rule returns the lower id with
      // `identified` false rather than pretending the tie was decided.
      parts: { location: { id: 7485, name: 'Sehlabathebe NP', curated_fields: ['name'], identified: false } },
    });

    const res = await publish({ expectedSyncLogId: 64 }, client);

    expect(none(queries, 'SET reported_name = COALESCE($3::text')).toBe(true);
    expect(res.status).not.toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      partsNotFound: [{ kind: 'locations', name: 'uKhahlamba Drakensberg Park', reason: 'ambiguous' }],
      // Unanswered, so still open: the outcome line sends the curator back to
      // the card for a look at the siblings, and the card has to be there.
      heldLeftOpen: 1,
    }));
    expect(membershipWrite(queries).sql)
      .not.toContain('pending_change_sync_log_id = NULL');
  });
});
