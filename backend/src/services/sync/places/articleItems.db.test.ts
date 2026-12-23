/**
 * Which item an article is about, from the local copies and then from what an
 * edition said before (#3439, ADR-0303), against PostgreSQL. The editions are
 * the stand-in here; the copies and the store are real tables.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../wikipediaArticles.js', async (actual) => ({
  ...(await actual<typeof import('../wikipediaArticles.js')>()), editionArticleItems: vi.fn(),
}));

import { pool } from '../../../db/index.js';
import { subsetArticleItems } from '../subset/articleItems.js';
import { editionArticleItems } from '../wikipediaArticles.js';
import { ARTICLE_ITEM_KEPT_DAYS, articleItemsOfRun, EDITIONS_RENEWED_PER_RUN } from './articleItems.js';

const NEMRUT = 'Q200460';
const PETER = 'Q8479';
const options = { userAgent: 'the-run' };
const door = vi.mocked(editionArticleItems);
const asked = () => door.mock.calls.map(([wiki, titles]) => [wiki, titles]);
const clear = async () => {
  await pool.query('DELETE FROM workbench.article_items');
  await pool.query(`DELETE FROM workbench.wikidata_sitelinks WHERE id = ANY($1::text[])`, [[NEMRUT, 'Q999999901']]);
  await pool.query(`DELETE FROM workbench.wikipedia_redirects WHERE title = ANY($1::text[])`, [['Nemrut', 'Kommagene Tümülüsü']]);
};

beforeEach(async () => {
  await clear();
  door.mockReset().mockResolvedValue(new Map());
  await pool.query(
    `INSERT INTO workbench.wikidata_sitelinks (id, site, title)
     VALUES ($1, 'trwiki', 'Nemrut Dağı'), ($1, 'zh_yuewiki', '內姆魯特'), ($1, 'kawiki', 'ნემრუთი'), ($1, 'be_x_oldwiki', 'Нэмрут'), ('Q999999901', 'trwiki', 'Kommagene Tümülüsü')`, [NEMRUT],
  );
  await pool.query(
    `INSERT INTO workbench.wikipedia_redirects (site, title, target)
     VALUES ('trwiki', 'Nemrut', 'Nemrut Dağı'), ('trwiki', 'Kommagene Tümülüsü', 'Nemrut Dağı')`,
  );
});
afterAll(clear);

describe('the item of an article, from the local copies', () => {
  it('answers a title however the map spells it, and a redirect to it', async () => {
    const tags = ['tr:Nemrut Dağı', 'tr:nemrut_Dağı', 'tr:Nemrut', 'zh-yue:內姆魯特', 'ka:ნემრუთი', 'be-tarask:Нэмрут'];
    expect(await subsetArticleItems(tags)).toEqual(new Map(tags.map((tag) => [tag, NEMRUT])));
  });

  it('reads a title that is an item\'s own as that item\'s, though it redirects', async () => {
    expect(await subsetArticleItems(['tr:Kommagene Tümülüsü'])).toEqual(new Map([['tr:Kommagene Tümülüsü', 'Q999999901']]));
  });

  it('answers nothing for another edition, a section of an article, or a tag that names no article', async () => {
    expect(await subsetArticleItems(['de:Nemrut Dağı', 'tr:Nemrut Dağı#Tarihçe', 'https://tr.wikipedia.org/wiki/Nemrut', 'Nemrut Dağı'])).toEqual(new Map());
  });
});

describe('the item of an article a lead links', () => {
  it('asks an edition only about what the copies do not say, once, "of no item" kept too', async () => {
    door.mockResolvedValueOnce(new Map([['I. Petro', PETER]]));
    const expected = new Map([['Nemrut Dağı', NEMRUT], ['I. Petro', PETER]]);
    expect(await articleItemsOfRun(options)(['Nemrut Dağı', 'I. Petro', 'Anıt'], 'tr')).toEqual(expected);
    expect(await articleItemsOfRun(options)(['Nemrut Dağı', 'I. Petro', 'Anıt'], 'tr')).toEqual(expected);
    expect(asked()).toEqual([['tr', ['I. Petro', 'Anıt']]]);
  });

  it('keeps nothing of a read that failed, and says so', async () => {
    door.mockRejectedValueOnce(new Error('503'));
    await expect(articleItemsOfRun(options)(['I. Petro'], 'tr')).rejects.toThrow('503');
    door.mockResolvedValueOnce(new Map([['I. Petro', PETER]]));
    expect(await articleItemsOfRun(options)(['I. Petro'], 'tr')).toEqual(new Map([['I. Petro', PETER]]));
  });

  it('asks again about old answers on a few editions a run, and takes what they say now', async () => {
    const wikis = Array.from({ length: EDITIONS_RENEWED_PER_RUN + 1 }, (_, n) => `x${'abcdef'[n]}`);
    door.mockResolvedValue(new Map([['Peter', PETER]]));
    const first = articleItemsOfRun(options);
    for (const wiki of wikis) await first(['Peter'], wiki);
    await pool.query('UPDATE workbench.article_items SET read_at = now() - make_interval(days => $1)', [ARTICLE_ITEM_KEPT_DAYS + 1]);
    door.mockClear().mockResolvedValue(new Map());
    const next = articleItemsOfRun(options);
    const answers = [];
    for (const wiki of wikis) answers.push((await next(['Peter'], wiki)).get('Peter'));
    expect(asked()).toHaveLength(EDITIONS_RENEWED_PER_RUN);
    expect(answers).toEqual([...Array(EDITIONS_RENEWED_PER_RUN).fill(undefined), PETER]);
  });
});
