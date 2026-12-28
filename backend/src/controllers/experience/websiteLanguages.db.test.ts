import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/dumps/wikidata/subsetTables.js', () => ({ heldSubset: vi.fn(async () => ({ dumpDate: '2026-12-21' })) }));

import { experienceLocationsQuerySchema } from '../../types/index.js';
import { getExperience } from './experienceQueryController.js';
import { getExperienceLocations } from './experienceLocationController.js';
import { pool } from '../../db/index.js';
import { heldSubset } from '../../services/dumps/wikidata/subsetTables.js';
import { refreshWebsiteLanguages } from '../../services/sync/websiteLanguages.js';

/**
 * In which languages a place's website stands (#1799), copied from the local
 * Wikidata subset at the end of a run and read with the place, against
 * PostgreSQL. The fixture items state the addresses the real ones do: the
 * Mauritshuis's in Dutch and English, Nishi Hongan-ji's of which one is in two
 * languages, Chepstow Castle's, which says no language beside another
 * website's that does, and Lakewood Church's, whose English one is preferred.
 */

const PLACE = 96241;
const SITE = 96242;
const ITEM = 'Q93466001';
const DUTCH = 'https://www.mauritshuis.nl';
const ENGLISH = 'https://www.mauritshuis.nl/en/';
/** The languages' items are stand-ins, so that the run's own are left alone. */
const LANGUAGES = { nl: 'Q93466011', en: 'Q93466012', ja: 'Q93466013', none: 'Q93466014', long: 'Q93466015' };
const ITEMS = [ITEM, ...Object.values(LANGUAGES)];

type Stated = [url: string, languages: (keyof typeof LANGUAGES)[], rank?: 'preferred' | 'deprecated', ended?: '2017-01-01'];

async function wipe(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[PLACE, SITE]]);
  await pool.query('DELETE FROM wikidata_entities WHERE id = ANY($1::text[])', [ITEMS]);
  await pool.query('DELETE FROM experience_websites');
}

const entity = (id: string, claims: object) => pool.query(
  `INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2)
   ON CONFLICT (id) DO UPDATE SET entity = EXCLUDED.entity`, [id, JSON.stringify({ sitelinks: {}, claims })],
);
const states = (...stated: Stated[]) => entity(ITEM, {
  P856: stated.map(([value, languages, rank, ended], i) => ({
    id: `${ITEM}$${i}`, value, ...(rank ? { rank } : {}),
    ...(languages.length || ended ? {
      qualifiers: { ...(languages.length ? { P407: languages.map(language => LANGUAGES[language]) } : {}), ...(ended ? { P582: [ended] } : {}) },
    } : {}),
  })),
});
const shows = (website: string) => pool.query(
  `UPDATE experiences SET metadata = jsonb_build_object('website', $2::text), curated_fields = '{metadata.website}' WHERE id = $1`, [PLACE, website],
);
const websites = async () => (await getExperience({ params: { id: PLACE }, caller: undefined })).websites;

beforeEach(async () => {
  await wipe();
  for (const code of ['nl', 'en', 'ja'] as const) await entity(LANGUAGES[code], { P424: [{ id: `${code}$1`, value: code }] });
  await entity(LANGUAGES.none, {});
  await entity(LANGUAGES.long, { P424: [{ id: 'long$1', value: 'x'.repeat(17) }] });
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Mauritshuis', ST_SetSRID(ST_MakePoint(4.3143, 52.0804), 4326))`, [PLACE],
  );
  const { rows: [museums] } = await pool.query<{ id: number; kind_id: number }>(
    `SELECT s.id, s.kind_id FROM experience_sources s JOIN experience_kinds k ON k.id = s.kind_id WHERE k.name = 'Art Museums' ORDER BY s.id LIMIT 1`,
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
     VALUES ($1, $2, $3, $4, 'admitted', 'auto', NOW())`, [PLACE, museums.kind_id, museums.id, ITEM],
  );
  await shows(DUTCH);
});

afterAll(async () => {
  await wipe();
  await pool.end();
});

describe('refreshWebsiteLanguages', () => {
  it('keeps the addresses of the website a place shows, and the place is read with them', async () => {
    await states([DUTCH, ['nl']], [ENGLISH, ['en']]);
    expect(await websites()).toBeUndefined();
    expect(await refreshWebsiteLanguages()).toEqual({ places: 1, addresses: 2 });
    expect(await websites()).toEqual([{ url: DUTCH, languages: ['nl'] }, { url: ENGLISH, languages: ['en'] }]);
  });

  it('keeps one address in two languages once, with both', async () => {
    await shows('https://www.hongwanji.kyoto/');
    await states(['https://www.hongwanji.kyoto/', ['ja', 'en']], ['https://www.hongwanji.or.jp/english/hongwanji/', ['en']]);
    await refreshWebsiteLanguages();
    expect(await websites()).toEqual([
      { url: 'https://www.hongwanji.kyoto/', languages: ['ja', 'en'] }, { url: 'https://www.hongwanji.or.jp/english/hongwanji/', languages: ['en'] },
    ]);
  });

  it.each<[string, Stated[]]>([
    ['the address shown says no language, so the other may be another website', [[DUTCH, []], [ENGLISH, ['en']]]],
    ['the language has no code', [[DUTCH, ['none']], [ENGLISH, ['en']]]],
    ['the other address has ended', [[DUTCH, ['nl']], [ENGLISH, ['en'], undefined, '2017-01-01']]],
    ['the other address is outranked', [[DUTCH, ['nl'], 'preferred'], [ENGLISH, ['en']]]],
    ['the place shows an address the item does not state', [['https://other.example/', ['nl']], [ENGLISH, ['en']]]],
    ['the other address is the World Heritage Centre\'s', [[DUTCH, ['nl']], ['https://whc.unesco.org/en/list/1', ['en']]]],
    ['the other is on a subdomain of the Centre\'s', [[DUTCH, ['nl']], ['https://www.whc.unesco.org/en/list/1', ['en']]]],
    ['the other is no web address', [[DUTCH, ['nl']], ['javascript:alert(1)', ['en']]]],
    ['the other has its scheme in capitals, which the table refuses', [[DUTCH, ['nl']], ['HTTPS://www.mauritshuis.nl/en/', ['en']]]],
    ['the other holds a space, which the table refuses', [[DUTCH, ['nl']], ['https://www.mauritshuis.nl/en/the museum', ['en']]]],
    ['the language\'s code is longer than the table holds', [[DUTCH, ['long']], [ENGLISH, ['en']]]],
  ])('keeps nothing where %s', async (_, stated) => {
    await states(...stated);
    expect(await refreshWebsiteLanguages()).toEqual({ places: 0, addresses: 0 });
    expect(await websites()).toBeUndefined();
  });

  it('is read no more once the place shows another website, and goes with the next copy', async () => {
    await states([DUTCH, ['nl']], [ENGLISH, ['en']]);
    await refreshWebsiteLanguages();
    await shows('https://curator.example/');
    expect(await websites()).toBeUndefined();
    await refreshWebsiteLanguages();
    expect((await pool.query('SELECT 1 FROM experience_websites')).rowCount).toBe(0);
  });

  it('keeps what the last run left where no subset is held', async () => {
    await states([DUTCH, ['nl']], [ENGLISH, ['en']]);
    await refreshWebsiteLanguages();
    vi.mocked(heldSubset).mockResolvedValueOnce(null);
    expect(await refreshWebsiteLanguages()).toBeNull();
    expect(await websites()).toHaveLength(2);
  });

  it("finds a part of a World Heritage site by its component's item, and sends the addresses with its pin", async () => {
    await states([DUTCH, ['nl']], [ENGLISH, ['en']]);
    const { rows: [heritage] } = await pool.query<{ id: number; kind_id: number }>(
      `SELECT s.id, s.kind_id FROM experience_sources s JOIN experience_kinds k ON k.id = s.kind_id WHERE k.name = 'World Heritage Sites' ORDER BY s.id LIMIT 1`,
    );
    await pool.query('DELETE FROM source_records WHERE experience_id = $1', [PLACE]);
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, 'A site of parts', ST_SetSRID(ST_MakePoint(4.3, 52.08), 4326))`, [SITE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, $3, '99466', 'admitted', 'auto', NOW())`, [SITE, heritage.kind_id, heritage.id],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at, wikidata_items)
       VALUES ($1, $2, 10, '99466-001', 'admitted', 'auto', NOW(), ARRAY[$3])`, [PLACE, SITE, ITEM],
    );
    await shows(DUTCH);
    expect(await refreshWebsiteLanguages()).toEqual({ places: 1, addresses: 2 });
    const { locations } = await getExperienceLocations({ params: { id: SITE }, query: experienceLocationsQuerySchema.parse({}), caller: undefined });
    expect(locations.find(pin => pin.id === PLACE)?.websites?.map(({ url }) => url)).toEqual([DUTCH, ENGLISH]);
  });
});
