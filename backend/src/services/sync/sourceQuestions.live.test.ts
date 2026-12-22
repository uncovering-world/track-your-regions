/**
 * Each distinct question a source run asks an outside service, asked once for
 * real (#1200). The unit specs replace `fetch` and say what their author
 * believed the service does; these ask it, with the smallest input that
 * answers, through the run's own sender and reader, under the run's
 * User-Agent and pauses. They run in `npm run test:live` alone, by hand and
 * weekly (`.github/workflows/live-questions.yml`), never as a gate:
 * `docs/tech/gates.md` § The live questions.
 *
 * The cases read one another in order. Cologne Cathedral, World Heritage site
 * 292, is found by its id on Wikidata, and its item and picture are what the
 * later cases ask about. A case whose input did not arrive is skipped as not
 * asked rather than failed.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { isQid } from './wikidataUtils.js';
import { SPARQL_DELAY_MS, WIKIDATA_USER_AGENT, delay } from './wikidataUtils.js';
import { factsForSite, fetchWorldHeritageFacts } from './unescoWikidata.js';
import { contentsOf, labelsOf } from './componentItemQueries.js';
import { fetchCommonsCredits } from './imageCredit.js';
import { resolveWikipediaArticles } from './wikipediaArticles.js';
import { fetchWikipediaCategories } from './wikipediaCategories.js';
import { fetchCategoryMembers } from './wikipediaCategoryMembers.js';
import { articleLeads } from './visit/visitReading.js';
import { readUnescoRecords } from './unescoApi.js';
import { liveSparql } from './landmarkSyncService.js';
import { fetchStandingFacts } from './places/gone.js';
import { fetchDeckParts } from './skyscrapers/decks.js';
import { fetchSiteComponentItems, siteComponentLines } from './unescoWikidataComponents.js';
import { readOsmObjects } from './osm/readOsmObjects.js';
import { qleverOsmDoor } from './osm/qleverOsm.js';
import { overpassOsmDoor } from './osm/overpassOsm.js';
import { OSM_KEEP_WKT } from './archaeology/siteClasses.js';
import type { SyncProgress } from './types.js';
import { askLive, needs, reportLiveQuestions } from '../../testSupport/liveQuestion.js';

const COLOGNE_CATHEDRAL = { id: '292', name: 'Cologne Cathedral', article: 'https://en.wikipedia.org/wiki/Cologne_Cathedral' };

/** What a run hands every Wikipedia sender: its User-Agent and its pause. */
const wikipedia = () => ({ userAgent: WIKIDATA_USER_AGENT, pause: () => delay(SPARQL_DELAY_MS) });

/** A run's progress with no log row (`logId: null`), so a reader records nothing in a database. */
function progress(): SyncProgress {
  return {
    logId: null,
    kind: 'sync', status: 'fetching', statusMessage: '', cancel: false, progress: 0, total: 0, created: 0,
    updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0, filtered: 0, errors: 0, currentItem: '',
  } as SyncProgress;
}

const noRun = { phase: () => undefined, step: async () => undefined };

/** What the first case read, for the cases after it. */
const cologne: { item?: string; picture?: string } = {};

afterAll(() => { reportLiveQuestions(); });

describe('Wikidata', () => {
  it('the Query Service answers the World Heritage facts question, and site 292 is Cologne Cathedral with its picture', async (ctx) => {
    await askLive(ctx, { service: 'query-next.wikidata.org', question: 'every World Heritage id (p:P757) with its item, article and picture' },
      (budget) => fetchWorldHeritageFacts(progress(), budget),
      (index) => {
        expect(index, 'the query service did not answer').not.toBeNull();
        const facts = factsForSite(index!, COLOGNE_CATHEDRAL.id, COLOGNE_CATHEDRAL.name);
        expect(facts.item && isQid(facts.item)).toBe(true);
        expect(facts.article).toBe(COLOGNE_CATHEDRAL.article);
        expect(facts.picture?.url).toMatch(/^https?:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\//);
        cologne.item = facts.item;
        cologne.picture = facts.picture?.url;
      });
  });

  it('the Action API (wbgetentities) answers an item\'s labels and its contents', async (ctx) => {
    const question = { service: 'www.wikidata.org/w/api.php', question: 'wbgetentities: labels, then claims, descriptions and sitelinks' };
    const item = needs(ctx, question, cologne.item, 'the World Heritage facts question');
    await askLive(ctx, question,
      async (budget) => ({ labels: await labelsOf([item], { budget }), contents: await contentsOf([item], { budget }) }),
      ({ labels, contents }) => {
        expect(labels.get(item)?.all).toContain(COLOGNE_CATHEDRAL.name);
        expect(contents.get(item)?.article).toBe(COLOGNE_CATHEDRAL.article);
      });
  });
});

describe('Wikidata, for the components of a World Heritage site the List gives none', () => {
  it("the Query Service answers 1567's component marks, and FL08 is Tyne Cot's cemetery and memorial", async (ctx) => {
    const FIRST_WORLD_WAR = { site: '1567', items: ['Q64685453'] };
    await askLive(ctx, { service: 'query-next.wikidata.org', question: "the items carrying a site's component id (P757), a designation naming it (P1435 + P361) or part of it (P361), with their codes (P217), points and labels" },
      (budget) => fetchSiteComponentItems(liveSparql(progress(), budget), [FIRST_WORLD_WAR]),
      (reads) => {
        const { lines } = siteComponentLines('1567', reads.get('1567') ?? []);
        expect(lines.length, 'the List counts 139 components').toBeGreaterThan(120);
        const tyneCot = lines.find(line => line.ref === '1567-FL08');
        expect(tyneCot?.items).toEqual(expect.arrayContaining(['Q2369533', 'Q15991782']));
      });
  });
});

describe('Wikidata, for whether a place still stands', () => {
  it('the Query Service answers the standing facts, and Donetsk International Airport ended in 2014 on an unknown day', async (ctx) => {
    const AIRPORT = 'Q1431229';
    await askLive(ctx, { service: 'query-next.wikidata.org', question: 'the dates, classes, uses, state, events and coordinates of an item, an end of unknown value by its point in time (P576 + P585)' },
      (budget) => fetchStandingFacts(liveSparql(progress(), budget), [AIRPORT]),
      (facts) => {
        const ends = facts.get(AIRPORT)?.dated.filter(({ property }) => property === 'P576');
        expect(ends?.map(({ time }) => time.year)).toEqual([2014]);
      });
  });
});

describe('Wikidata, for a skyscraper\'s deck', () => {
  it('the Query Service answers the decks a skyscraper has, and sky100 is part of the International Commerce Centre', async (ctx) => {
    const ICC = 'Q317034';
    await askLive(ctx, { service: 'query-next.wikidata.org', question: 'the observation-deck tree, then each building\'s parts (P527) and what is part (P361) of it, of those classes' },
      (budget) => fetchDeckParts(liveSparql(progress(), budget), [ICC]),
      (decks) => {
        expect(decks.get(ICC)).toContain('Q7537147');
      });
  });
});

describe('Commons', () => {
  it('the Action API answers a picture\'s credit (extmetadata)', async (ctx) => {
    const question = { service: 'commons.wikimedia.org/w/api.php', question: 'imageinfo extmetadata of a file' };
    const picture = needs(ctx, question, cologne.picture, 'the World Heritage facts question');
    await askLive(ctx, question,
      (budget) => fetchCommonsCredits([picture], { userAgent: WIKIDATA_USER_AGENT, budget }),
      (credits) => {
        expect(credits.get(picture), 'no credit was read for the picture').toBeDefined();
        expect(credits.get(picture)?.license).toBeTruthy();
      });
  });
});

describe('Wikipedia', () => {
  it('the site matrix and pageprops resolve an article on English and on Turkish Wikipedia, and no unlisted wiki', async (ctx) => {
    await askLive(ctx, { service: 'en.wikipedia.org and tr.wikipedia.org/w/api.php', question: 'sitematrix, then pageprops (wikibase_item) per wiki' },
      (budget) => resolveWikipediaArticles(['en:Cologne Cathedral', 'tr:Nemrut Dağı', 'zz:Cologne Cathedral'], { ...wikipedia(), budget }),
      (items) => {
        expect(isQid(items.get('tr:Nemrut Dağı') ?? '')).toBe(true);
        expect(isQid(items.get('en:Cologne Cathedral') ?? '')).toBe(true);
        if (cologne.item) expect(items.get('en:Cologne Cathedral')).toBe(cologne.item);
        expect(items.has('zz:Cologne Cathedral')).toBe(false);
      });
  });

  it('an article\'s categories are read', async (ctx) => {
    await askLive(ctx, { service: 'en.wikipedia.org/w/api.php', question: 'prop=categories of titles' },
      (budget) => fetchWikipediaCategories([COLOGNE_CATHEDRAL.name], { ...wikipedia(), budget }),
      (categories) => {
        expect(categories.get(COLOGNE_CATHEDRAL.name)?.some((category) => /Cologne/.test(category))).toBe(true);
      });
  });

  it('a category\'s pages, its subcategories and the article named after one are walked', async (ctx) => {
    // Iceland's World Heritage category holds its three sites and one subcategory,
    // Vatnajökull National Park. The walk follows none, so the subcategory is read
    // as eponymous: its article's item is asked, and the article is shelved under
    // the category, as a run shelves it (`readEponymous`).
    const shelves = new Map<string, string[]>();
    await askLive(ctx, { service: 'en.wikipedia.org/w/api.php', question: 'categorymembers (pages, subcategories), then pageprops of an eponymous article' },
      (budget) => fetchCategoryMembers('Category:World Heritage Sites in Iceland', {
        ...wikipedia(), budget, recurseInto: /^$/, maxDepth: 1, shelves,
      }),
      (members) => {
        for (const site of ['Þingvellir', 'Surtsey', 'Vatnajökull National Park']) {
          expect(isQid(members.get(site) ?? ''), site).toBe(true);
        }
        expect(shelves.get('Vatnajökull National Park')).toContain('World Heritage Sites in Iceland');
      });
  });

  it('an article\'s lead is read (extracts)', async (ctx) => {
    await askLive(ctx, { service: 'en.wikipedia.org/w/api.php', question: 'prop=extracts, the intro as plain text' },
      (budget) => articleLeads([COLOGNE_CATHEDRAL.article], wikipedia(), budget),
      (leads) => {
        expect(leads.get(COLOGNE_CATHEDRAL.article)).toMatch(/Cologne/);
      });
  });
});

describe('UNESCO', () => {
  it('the whc001 export is read, and it lists site 292 as Cologne Cathedral', async (ctx) => {
    await askLive(ctx, { service: 'data.unesco.org', question: 'the whc001 export, as JSON' },
      (budget) => readUnescoRecords(progress(), budget),
      (records) => {
        expect(records.length).toBeGreaterThan(1000);
        expect(records.find((record) => record.id_no === COLOGNE_CATHEDRAL.id)?.name_en).toMatch(/Cologne Cathedral/);
      });
  });
});

describe('OpenStreetMap', () => {
  for (const [service, door] of [['qlever.dev/api/osm-planet', qleverOsmDoor], ['Overpass API', overpassOsmDoor]] as const) {
    it(`${service} answers what is mapped carrying an item`, async (ctx) => {
      const question = { service, question: 'the objects tagged wikidata=<item>, with their geometry' };
      const item = needs(ctx, question, cologne.item, 'the World Heritage facts question');
      await askLive(ctx, question,
        (budget) => readOsmObjects(door(progress(), budget), [item], OSM_KEEP_WKT, noRun),
        (objects) => {
          expect(objects.get(item)?.length ?? 0, 'nothing mapped carries the item').toBeGreaterThan(0);
        });
    });
  }
});
