/**
 * Tests for what a run offers back when Wikidata did not answer.
 *
 * The run keeps what the rows already hold rather than proposing to take a
 * thousand pictures and links away, and the shape it keeps them in is the
 * index Wikidata's answer takes, so `transformRecord` has one path.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../../db/index.js';
import { factsForSite } from './unescoWikidata.js';
import { indexOfWhatIsStored, readingsOf } from './unescoSyncService.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const COMMONS = 'http://commons.wikimedia.org/wiki/Special:FilePath/Sydney%20Opera%20House%20Sails.jpg';

describe('indexOfWhatIsStored', () => {
  beforeEach(() => mockedQuery.mockReset());

  it('offers a site its own stored picture and article back', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [
      { external_id: '166', image_url: COMMONS, article: 'https://en.wikipedia.org/wiki/Sydney_Opera_House' },
    ] });

    const facts = factsForSite((await indexOfWhatIsStored()).facts, '166');

    expect(facts.article).toBe('https://en.wikipedia.org/wiki/Sydney_Opera_House');
    expect(facts.picture?.url).toBe(COMMONS);
  });

  it("offers back the article UNESCO's view reported, never the place's (#1975)", async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ external_id: '307', image_url: null, article: null }] });

    expect(factsForSite((await indexOfWhatIsStored()).facts, '307').article).toBeNull();
    expect(mockedQuery.mock.calls[0][0]).toContain('sm.reported_wikipedia_url AS article');
  });

  it("offers back the picture UNESCO's view reported, never the place's (#2049)", async () => {
    // Monte San Giorgio (WHC 1090): a Pachypleurosaurus fossil is accepted of
    // UNESCO's view, which now reports the lake. The row the query answers is the view's.
    const lake = 'http://commons.wikimedia.org/wiki/Special:FilePath/Lake%20Lugano.jpg';
    const fossil = 'http://commons.wikimedia.org/wiki/Special:FilePath/Pachypleurosaurus%20edwardsii.jpg';
    const lakeCredit = { author: 'A photographer', license: 'CC BY-SA 4.0' };
    mockedQuery.mockResolvedValueOnce({ rows: [
      { external_id: '1090', image_url: lake, image_credit: lakeCredit, accepted_image_url: fossil, article: null },
    ] });

    const { facts, credits } = await indexOfWhatIsStored();
    const picture = factsForSite(facts, '1090').picture;
    expect(picture?.url).toBe(lake);
    expect(mockedQuery.mock.calls[0][0]).toContain('sm.reported_image_url AS image_url');
    // The accepted picture is another picture of the item, as an answered run
    // sends it, so the run keeps the fossil rather than swapping in the lake
    // (`withItsAcceptedPicture`).
    expect(picture?.itemPictures).toEqual([fossil, lake].sort());
    // And the lake keeps the credit the view recorded for it.
    expect(credits.get(lake)).toEqual(lakeCredit);
    expect(credits.has(fossil)).toBe(false);
  });

  it('keeps what a held picture or article it offers back was read from (#2695)', async () => {
    // The Maison Carrée's held picture, proposed on 2026-12-05 off Q677659: a run
    // Wikidata does not answer proposes it again, with that reading.
    const held = { door: 'wikidata', of: 'Q677659', statement: 'P18', readAt: '2026-12-05' };
    mockedQuery.mockResolvedValueOnce({ rows: [
      { external_id: '1569', image_url: COMMONS, article: null, image_evidence: held, article_evidence: null },
      { external_id: '166', image_url: COMMONS, article: null, image_evidence: { ...held, door: 'unesco' } },
    ] });

    const { readings } = await indexOfWhatIsStored();
    expect(readings.get('1569')).toEqual({
      imageUrl: { of: 'Q677659', statement: 'P18', readAt: '2026-12-05' },
      'metadata.imageCredit': { of: 'Q677659', statement: 'P18', readAt: '2026-12-05' },
    });
    expect(readings.has('166')).toBe(false);
    // Only the held proposal of the value the view reports.
    const sql = mockedQuery.mock.calls[0][0] as string;
    expect(sql).toContain('ch.sync_log_id = sm.pending_change_sync_log_id');
    // A held clear proposes a json null, and the view then reports none.
    expect(sql).toContain("x.field = 'imageUrl' AND x.held");
    expect(sql).toContain("COALESCE(x.new, 'null'::jsonb) = COALESCE(to_jsonb(sm.reported_image_url), 'null'::jsonb)");
  });

  it('keeps what a credit held on its own was read from (#2695)', async () => {
    // The same file under a changed licence: only its credit waits on a curator.
    const held = { door: 'wikidata', of: 'Q677659', statement: 'P18', readAt: '2026-12-05' };
    mockedQuery.mockResolvedValueOnce({ rows: [
      { external_id: '1569', image_url: COMMONS, article: null, image_evidence: null, credit_evidence: held, article_evidence: null },
    ] });

    const { readings } = await indexOfWhatIsStored();
    expect(readings.get('1569')).toEqual({ 'metadata.imageCredit': { of: 'Q677659', statement: 'P18', readAt: '2026-12-05' } });
    const sql = mockedQuery.mock.calls[0][0] as string;
    expect(sql).toContain("COALESCE(x.new, 'null'::jsonb) = COALESCE(to_jsonb(sm.reported_image_credit), 'null'::jsonb)");
  });

  it('does not offer back a picture the writer would refuse', async () => {
    // A row still carrying the portal's photograph, on a database the repair
    // has not been run on: offered back, the run would propose it and the
    // writer would refuse it; left out, the run proposes nothing about it.
    mockedQuery.mockResolvedValueOnce({ rows: [
      { external_id: '1501', image_url: 'https://whc.unesco.org/document/141884', article: null },
    ] });

    expect(factsForSite((await indexOfWhatIsStored()).facts, '1501')).toEqual({ article: null, picture: null });
  });
});

describe('readingsOf', () => {
  it('dates an article read from the subset by its dump, and leaves an article read live to the run (#1964)', () => {
    const efes = 'https://tr.wikipedia.org/wiki/Efes_(D%C3%BCnya_Miras%C4%B1)';
    expect(readingsOf({ article: efes, articleItem: 'Q64699469', articleReadAt: '2026-12-07', picture: null })['metadata.wikipediaUrl'])
      .toEqual({ of: 'Q64699469', statement: 'sitelink', readAt: '2026-12-07' });
    expect(readingsOf({ article: 'https://en.wikipedia.org/wiki/Venice', articleItem: 'Q641', picture: null })['metadata.wikipediaUrl'])
      .toEqual({ of: 'Q641', statement: 'sitelink' });
  });

  it('names no reading for an article held unread, so the stored one stands (#1964)', () => {
    const tyre = 'https://it.wikipedia.org/wiki/Tiro_(citt%C3%A0_antica)';
    expect(readingsOf({ article: tyre, articleItem: 'Q3991738', articleUnread: true, picture: null }))
      .not.toHaveProperty(['metadata.wikipediaUrl']);
  });
});
