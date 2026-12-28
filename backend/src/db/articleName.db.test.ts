import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { searchExperiences } from '../controllers/experience/experienceQueryController.js';
import { experienceSearchQuerySchema } from '../types/index.js';

/**
 * The name of a place's English article (`27-article-names.sql`) and the
 * search by it (#3476), against PostgreSQL. Ids are the fixture's own, deleted
 * before and after.
 */

const BASILICA = 939600;
const SLOPE = 939601;
const TUNNELS = 939602;
const PLACES = [BASILICA, SLOPE, TUNNELS];

const clear = () => pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);

async function place(id: number, name: string, article: string): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location, metadata)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(2.17, 41.4), 4326), jsonb_build_object('wikipediaUrl', $3::text))`,
    [id, name, `https://en.wikipedia.org/wiki/${article}`],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Public art'`,
    [id, `Q${id}001`],
  );
}

beforeEach(async () => {
  await clear();
  await place(BASILICA, 'Basilica and Expiatory Church of the Holy Family', 'Sagrada_Fam%C3%ADlia');
  await place(SLOPE, 'Three-year Slope', 'Sannenzaka_(Kyoto)');
  await place(TUNNELS, 'Zzyx Tunnels', 'Zzyx_Tunnels');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

async function found(q: string) {
  const { results } = await searchExperiences({ query: experienceSearchQuerySchema.parse({ q, limit: 100 }) });
  return results.filter(result => PLACES.includes(result.id)).map(({ id, name, also_called }) => ({ id, name, also_called }));
}

describe("the title of a place's English article", () => {
  const named = async (url: string | null) => (await pool.query<{ name: string | null }>(
    'SELECT english_article_name($1) AS name', [url],
  )).rows[0].name;

  it('is decoded, without the bracket that tells it from another article', async () => {
    expect(await named('https://en.wikipedia.org/wiki/Sagrada_Fam%C3%ADlia')).toBe('Sagrada Família');
    expect(await named('https://en.wikipedia.org/wiki/St_John%27s_Cathedral_(Limerick)')).toBe("St John's Cathedral");
  });

  it('keeps the bracket where only words any place could carry are left', async () => {
    expect(await named('https://en.wikipedia.org/wiki/Old_Town_(Prague)')).toBe('Old Town (Prague)');
  });

  it('is none for another language, no article, and an address that does not decode', async () => {
    expect(await named('https://de.wikipedia.org/wiki/K%C3%B6ln')).toBeNull();
    expect(await named(null)).toBeNull();
    for (const broken of ['Fam%C3', 'Fam%ED%A0%80', 'Fam%FF', 'A%00b', '100%']) {
      expect(await named(`https://en.wikipedia.org/wiki/${broken}`)).toBeNull();
    }
  });
});

describe('the search by a second name', () => {
  it('finds the place, keeps its shown name and says which name answered', async () => {
    expect(await found('Sagrada Família')).toEqual([
      { id: BASILICA, name: 'Basilica and Expiatory Church of the Holy Family', also_called: 'Sagrada Família' },
    ]);
    expect(await found('Sannenzaka')).toEqual([{ id: SLOPE, name: 'Three-year Slope', also_called: 'Sannenzaka' }]);
  });

  it('says nothing of it where the shown name answered', async () => {
    expect(await found('Three-year')).toEqual([{ id: SLOPE, name: 'Three-year Slope', also_called: null }]);
    expect(await found('Zzyx Tunnels')).toEqual([{ id: TUNNELS, name: 'Zzyx Tunnels', also_called: null }]);
  });
});
