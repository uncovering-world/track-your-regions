import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { COMPONENT_SOURCE_ID, FAME, MEMBERSHIPS } from './membership.js';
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
const TUNNELS_HILL = 939603;
const OLD_TUNNELS = 939604;
const TUNNEL_LIKE = 939605;
const SHORT = 939606;
const LONGER = 939607;
const PALACE = 939608;
const PLACES = [BASILICA, SLOPE, TUNNELS, TUNNELS_HILL, OLD_TUNNELS, TUNNEL_LIKE, SHORT, LONGER, PALACE];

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

/** A year's readers of the place, as a run counted them; not dated, the zero a membership holds before its first count. */
const readBy = (id: number, readers: number, counted = true) => pool.query(
  `INSERT INTO ${FAME} (membership_id, readers, guide_editions, wikipedia_editions, readers_read_at)
   SELECT m.id, $2, 0, 0, CASE WHEN $3 THEN NOW() END FROM ${MEMBERSHIPS} m WHERE m.experience_id = $1`, [id, readers, counted]);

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

describe('the search\'s order (#3759)', () => {
  it('puts the name typed first, then the better known, then the uncounted, then the merely similar', async () => {
    await place(TUNNELS_HILL, 'Zzyx Tunnels on the Hill', 'Zzyx_Hill');
    await place(OLD_TUNNELS, 'The Great Old Zzyx Tunnels of the North', 'Great_Old_Zzyx');
    await place(TUNNEL_LIKE, 'Zzyx Tunnelz', 'Zzyx_Tunnelz');
    await readBy(TUNNELS, 5);
    await readBy(OLD_TUNNELS, 900_000);
    await readBy(TUNNEL_LIKE, 2_000_000);
    const order = async () => (await found('zzyx tunnels')).map(({ id }) => id);
    expect(await order()).toEqual([TUNNELS, OLD_TUNNELS, TUNNELS_HILL, TUNNEL_LIKE]);

    // A count that was never made is no count of zero: it goes after a place that was read by nobody.
    await pool.query(`UPDATE ${FAME} f SET readers = 0 FROM ${MEMBERSHIPS} m WHERE m.id = f.membership_id AND m.experience_id = $1`, [OLD_TUNNELS]);
    await readBy(TUNNELS_HILL, 0, false);
    expect(await order()).toEqual([TUNNELS, OLD_TUNNELS, TUNNELS_HILL, TUNNEL_LIKE]);
  });

  it('takes a site of several places for as well known as the best known of them', async () => {
    await place(TUNNELS_HILL, 'Zzyx Tunnels on the Hill', 'Zzyx_Hill');
    await place(OLD_TUNNELS, 'The Great Old Zzyx Tunnels of the North', 'Great_Old_Zzyx');
    await readBy(TUNNELS_HILL, 500);
    await readBy(OLD_TUNNELS, 5);
    const order = async () => (await found('zzyx tunnels')).map(({ id }) => id);
    expect(await order()).toEqual([TUNNELS, TUNNELS_HILL, OLD_TUNNELS]);

    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'North Gallery', ST_SetSRID(ST_MakePoint(2.17, 41.4), 4326))", [LONGER]);
    // A part of a group inside the site: its record names the group, and it is a place of the site all the same.
    await place(PALACE, 'Northern Group', 'Northern_Group');
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, source_id, external_id, whole_id, curation_state, published_at)
       VALUES ($1, ${COMPONENT_SOURCE_ID}, '939607-1', $2, 'auto', NOW())`, [LONGER, PALACE]);
    await readBy(LONGER, 900_000);
    await pool.query('INSERT INTO whole_leaves (whole_id, leaf_id, offered) VALUES ($1, $2, true)', [OLD_TUNNELS, LONGER]);
    expect(await order()).toEqual([TUNNELS, OLD_TUNNELS, TUNNELS_HILL]);
    await pool.query('UPDATE whole_leaves SET offered = false WHERE leaf_id = $1', [LONGER]);
    expect(await order()).toEqual([TUNNELS, TUNNELS_HILL, OLD_TUNNELS]);
  });

  it('counts a name typed without its accents or punctuation as the name typed, and says so (#3882)', async () => {
    await place(LONGER, 'Zzyx-Café', 'Northern_Q');
    await place(TUNNELS_HILL, 'Zzyx Cafe Museum', 'Northern_R');
    await readBy(TUNNELS_HILL, 900_000);
    for (const typed of ['zzyx cafe', 'ZZYX CAFÉ', 'Zzyx Cafe ', "Zzyx' Café"]) {
      const { results } = await searchExperiences({ query: experienceSearchQuerySchema.parse({ q: typed, limit: 100 }) });
      expect(results.filter(({ id }) => PLACES.includes(id)).map(({ id, bears_name }) => [id, bears_name])).toEqual([[LONGER, true], [TUNNELS_HILL, false]]);
    }
  });

  it('counts a title that is the query as the name typed', async () => {
    await place(TUNNELS_HILL, 'Sannenzaka Viewpoint', 'Sannenzaka_Viewpoint');
    await readBy(TUNNELS_HILL, 900_000);
    expect((await found('sannenzaka')).map(({ id }) => id)).toEqual([SLOPE, TUNNELS_HILL]);
  });
});

describe('two typed letters (#3766)', () => {
  const ids = async (q: string) => (await found(q)).map(({ id }) => id);
  beforeEach(async () => {
    await place(SHORT, 'Ür', 'Ur');
    await place(LONGER, 'Urartu Fortress', 'Q%C5%BE');
    await place(PALACE, '北京故宫博物院', 'Zzyx_Palace');
  });

  it('find the place of exactly that name, whatever its case and accents, and none that merely holds them', async () => {
    // Its shown name answers each of them, so no second name is given.
    const shown = [{ id: SHORT, name: 'Ür', also_called: null }];
    expect(await found('ur')).toEqual(shown);
    expect(await found(' ÜR')).toEqual(shown);
    expect(await ids('zz')).toEqual([]);
  });

  it("find a place by its article's title too, and say so", async () => {
    expect(await found('qz')).toEqual([{ id: LONGER, name: 'Urartu Fortress', also_called: 'Qž' }]);
  });

  it('are searched inside longer names in a writing where two characters are a word, and from the third letter on', async () => {
    expect(await ids('故宫')).toEqual([PALACE]);
    expect(await ids('art')).toEqual([LONGER]);
  });
});
