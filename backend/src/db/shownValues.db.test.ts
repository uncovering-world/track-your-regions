import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Maker } from '@tyr/shared/makers';
import { writeComponentContents } from '../services/sync/componentContentWriter.js';
import { writeComponentLines, type ComponentLine } from '../services/sync/componentLineWriter.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from '../services/sync/experienceUpsert.js';
import { repoFile } from '../testSupport/repoFile.js';
import { acceptReadings } from './acceptedReadings.js';
import { lockExperience } from './experienceWriter.js';
import { inTransaction, pool } from './index.js';
import { writePlacePeriods, type SourcedDate, type SourcedPeriod } from './placePeriodsWriter.js';
import { shownIfAccepted } from './shownReading.js';

/**
 * What a place in a kind shows is derived from what is accepted of its sources
 * (`shown_reading()`, `db/init/17-shown-values.sql`, ADR-0287), executed against
 * PostgreSQL through the runs that bring the readings. The cases are the
 * development catalogue's own; ids, items and file names are the fixture's.
 *
 * A record is published here by its state alone, so the value shown afterwards
 * is the derivation's and no curator's act wrote it.
 */

const [COLOGNE, BOSRA, CAMINO, TARRACO, ANGKOR] = [93501, 93504, 93505, 93506, 93507];
const PLACES = [COLOGNE, BOSRA, CAMINO, TARRACO, ANGKOR];
const itemOf = (id: number) => `Q${id}001`;
const file = (name: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`;
const article = (title: string) => `https://en.wikipedia.org/wiki/${title}`;
const creditOf = (author: string) => ({ author, license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null });
const HERITAGE = 'UNESCO World Heritage Sites';
const WORSHIP = 'Places of worship';
const ARCHAEOLOGY = 'Archaeology';
const MIGRATION = readFileSync(repoFile('db', 'migrations', '346-shown-values.sql'), 'utf8');

let sources: Record<string, number> = {};

type Fields = Partial<Omit<ExperienceUpsertParams, 'metadata'>> & { author?: string; article?: string | null; website?: string | null };

/** One run of `source` over the place it knows as `externalId`. */
async function run(
  source: string, externalId: string, { author = source, article: linked = null, website = null, ...fields }: Fields, dryRun = false, stood?: readonly SourcedPeriod[],
) {
  const { changeSet, experienceId } = await upsertExperienceRecord({
    sourceId: sources[source], externalId, name: 'Unnamed', nameLocal: {}, subtitle: null, description: null, type: null, tags: [],
    lon: 6.9583, lat: 50.9413, imageUrl: null,
    metadata: { ...(fields.imageUrl ? { imageCredit: creditOf(author) } : {}), ...(linked ? { wikipediaUrl: linked } : {}), website },
    ...fields,
  }, { syncLogId: null, dryRun, lifetimes: stood && new Map([[externalId, { place: { stood, used: [] } }]]) });
  const named = (changes: typeof changeSet.heldFields) => changes.map(change => change.field).sort();
  return { id: experienceId, held: named(changeSet.heldFields), changed: named(changeSet.changedFields), refused: named(changeSet.curatedConflicts) };
}

async function recordOf(id: number, source: string, externalId: string, state: 'auto' | 'pending'): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, $4::text, CASE WHEN $4::text = 'auto' THEN NOW() END FROM experience_sources s WHERE s.id = $2`,
    [id, sources[source], externalId, state],
  );
}

/** A place no run has written yet, held by the World Heritage list and, waiting for a curator, by `second`. */
async function place(id: number, name: string, second?: string): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(6.9583, 50.9413), 4326))`, [id, name],
  );
  await recordOf(id, HERITAGE, String(id), 'auto');
  if (second) await recordOf(id, second, itemOf(id), 'pending');
}

const publish = (id: number, source: string) => pool.query(
  `UPDATE source_records SET curation_state = 'verified', published_at = NOW() WHERE experience_id = $1 AND source_id = $2`, [id, sources[source]],
);

async function shown(id: number) {
  return (await pool.query<{ name: string; subtitle: string | null; image: string | null; author: string | null; article: string | null; lon: number | null }>(
    `SELECT name, subtitle, image_url AS image, metadata -> 'imageCredit' ->> 'author' AS author, metadata ->> 'wikipediaUrl' AS article,
            ST_X(location) AS lon FROM experiences WHERE id = $1`, [id],
  )).rows[0];
}

const acceptedName = async (id: number, source: string) => (await pool.query<{ name: string | null }>(
  'SELECT accepted_name AS name FROM source_records WHERE experience_id = $1 AND source_id = $2', [id, sources[source]],
)).rows[0].name;

/** What each source's own record says it last reported, whatever the place shows. */
const reportedPictures = async (id: number) => (await pool.query<{ pictures: Record<string, string> }>(
  `SELECT jsonb_object_agg(s.name, r.reported_image_url) AS pictures
     FROM source_records r JOIN experience_sources s ON s.id = r.source_id WHERE r.experience_id = $1`, [id],
)).rows[0].pictures;

const lines = (site: number, given: ComponentLine[]) => writeComponentLines(site, given, { sourceId: sources[HERITAGE], syncLogId: null });

/** The part the site's list names by `ref`, its record there reading the item `item`. */
async function partOf(site: number, ref: string, item: string): Promise<number> {
  return (await pool.query<{ id: number }>(
    `UPDATE source_records SET wikidata_items = ARRAY[$3] WHERE whole_id = $1 AND source_id = 10 AND external_id = $2 RETURNING experience_id AS id`,
    [site, ref, item],
  )).rows[0].id;
}

async function clear(): Promise<void> {
  const ids = (await pool.query<{ id: number }>(
    `SELECT id FROM experiences WHERE id = ANY($1::int[])
      UNION SELECT part_id FROM experience_parts WHERE whole_id = ANY($1::int[])
      UNION SELECT experience_id FROM source_records WHERE external_id = ANY($2::text[])`, [PLACES, PLACES.map(itemOf)],
  )).rows.map(row => row.id);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[]) AND id <> ALL($2::int[])', [ids, PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

beforeEach(async () => {
  await clear();
  sources = Object.fromEntries((await pool.query<{ id: number; name: string }>('SELECT id, name FROM experience_sources')).rows
    .map(row => [row.name, row.id]));
});

afterAll(async () => {
  await clear();
  await pool.end();
});

/** Cologne Cathedral as the World Heritage list and Places of worship first read it, 210 m apart. */
const LISTED: Fields = {
  name: 'Cologne Cathedral', subtitle: 'Gothic cathedral on the Rhine', imageUrl: file('listed'), article: article('Cologne_Cathedral'), lon: 6.9583,
};
const WORSHIPPED: Fields = {
  name: 'Kölner Dom', subtitle: 'Roman Catholic cathedral', imageUrl: file('worship'), article: article('Cologne_Cathedral_Parish'), lon: 6.9613,
};
const list = (fields: Fields = {}) => run(HERITAGE, String(COLOGNE), { ...LISTED, ...fields });
const worship = (fields: Fields = {}) => run(WORSHIP, itemOf(COLOGNE), { ...WORSHIPPED, ...fields });
const BOTH = {
  name: LISTED.name, subtitle: LISTED.subtitle, article: LISTED.article, image: WORSHIPPED.imageUrl, author: WORSHIP, lon: WORSHIPPED.lon,
};
const LIST_ALONE = { ...BOTH, image: LISTED.imageUrl, author: HERITAGE, lon: LISTED.lon };

describe('what a place in a kind shows (ADR-0287)', () => {
  it('is settled under the locks every writer takes, a site before its part whatever their ids', async () => {
    await place(TARRACO, 'Archaeological Ensemble of Tárraco');
    await place(BOSRA, 'Ancient City of Bosra');
    // The part has the lower id, as a place adopted as a component often has.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location)
       SELECT $1, $2, 10, '93506-001', 'A part', location FROM experiences WHERE id = $2`, [BOSRA, TARRACO],
    );
    const [writer, settling, third] = await Promise.all([pool.connect(), pool.connect(), pool.connect()]);
    try {
      await writer.query('BEGIN');
      await writer.query('SELECT 1 FROM experiences WHERE id = $1 FOR NO KEY UPDATE', [TARRACO]);
      const { pid } = (await settling.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0];
      const settled = settling.query('SELECT settle_shown_values($1::int[])', [[BOSRA, TARRACO]]);
      await expect.poll(async () => (await third.query<{ waits: boolean }>(
        'SELECT cardinality(pg_blocking_pids($1)) > 0 AS waits', [pid],
      )).rows[0].waits, { timeout: 10_000 }).toBe(true);
      // Waiting for the site, it holds nothing of the part.
      const part = await third.query('SELECT id FROM experiences WHERE id = $1 FOR NO KEY UPDATE NOWAIT', [BOSRA]);
      expect(part.rows).toEqual([{ id: BOSRA }]);
      await writer.query('ROLLBACK');
      await settled;
    } finally {
      await writer.query('ROLLBACK');
      for (const client of [writer, settling, third]) client.release();
    }
  });

  describe('of two sources', () => {
    const LATER: Fields = { name: 'Hohe Domkirche', subtitle: 'Seat of the archbishop', imageUrl: file('later'), article: article('Later'), lon: 6.9683 };

    it('is the same whichever run came first, and never the value a gated run holds', async () => {
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await list();
      await worship();
      await publish(COLOGNE, WORSHIP);
      expect(await shown(COLOGNE)).toEqual(BOTH);
      // The credit goes with the picture; the preview says what the run then does.
      const previewed = await run(WORSHIP, itemOf(COLOGNE), { ...WORSHIPPED, ...LATER, author: 'Later' }, true);
      const { held } = await worship({ ...LATER, author: 'Later' });
      expect(held).toEqual(['imageUrl', 'location', 'metadata.imageCredit']);
      expect(previewed.held).toEqual(held);
      expect(await shown(COLOGNE)).toEqual(BOTH);
      expect(await reportedPictures(COLOGNE)).toEqual({ [HERITAGE]: LISTED.imageUrl, [WORSHIP]: LATER.imageUrl });

      await clear();
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await worship();
      await publish(COLOGNE, WORSHIP);
      expect((await worship(LATER)).held).toEqual(['imageUrl', 'location', 'metadata.wikipediaUrl', 'name', 'subtitle']);
      await list();
      expect(await shown(COLOGNE)).toEqual(BOTH);
    });

    it("asks a curator about a gated source's value that would change what is shown, an emptied one included", async () => {
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await list({ subtitle: null });
      await worship();
      await publish(COLOGNE, WORSHIP);
      expect((await shown(COLOGNE)).subtitle).toBe(WORSHIPPED.subtitle);

      expect((await worship({ subtitle: null, imageUrl: null })).held).toEqual(['imageUrl', 'metadata.imageCredit', 'subtitle']);
      expect(await shown(COLOGNE)).toEqual({ ...BOTH, subtitle: WORSHIPPED.subtitle });
    });

    it('asks nothing about one another source comes before, which is accepted at once', async () => {
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await list();
      await worship();
      await publish(COLOGNE, WORSHIP);

      const { held, changed } = await worship({ name: 'Hohe Domkirche' });
      expect([held, changed]).toEqual([[], []]);
      expect(await acceptedName(COLOGNE, WORSHIP)).toBe('Hohe Domkirche');
      expect(await shown(COLOGNE)).toEqual(BOTH);
    });

    it('previews a new record gone at a dated end as the run then reads it, since that one waits for nobody (ADR-0228)', async () => {
      // Only the list holds the place: a second kind's record of the item would read whatever a new one brings.
      await place(COLOGNE, 'Cologne Cathedral');
      await list();
      await pool.query('UPDATE source_records SET wikidata_items = ARRAY[$2] WHERE experience_id = $1', [COLOGNE, itemOf(COLOGNE)]);
      const on = (year: number, property: string): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property, statement: null });
      const fell: SourcedPeriod[] = [{ from: on(1060, 'P571'), ended: true, until: on(1989, 'P576'), ending: null, what: null }];
      // The place is known to be gone already: an end new to a place another kind shows as standing waits for a curator.
      await inTransaction(async (client) => {
        const locked = await lockExperience(client, COLOGNE);
        await writePlacePeriods(client, locked!.lock, 'stood', fell, { sourceId: sources[HERITAGE], decidedBy: null });
      });
      const arrives = (dryRun: boolean) => run(WORSHIP, itemOf(COLOGNE), WORSHIPPED, dryRun, fell);

      const previewed = await arrives(true);
      expect(previewed.id).toBe(COLOGNE);
      expect(previewed.held).toEqual(expect.arrayContaining(['imageUrl', 'location']));
      expect(await arrives(false)).toEqual(previewed);
    });

    it('counts neither a record nobody has read, nor a refused one, nor one its source stopped listing', async () => {
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await list();
      await worship();
      expect(await shown(COLOGNE)).toEqual(LIST_ALONE);
      await publish(COLOGNE, WORSHIP);
      expect(await shown(COLOGNE)).toEqual(BOTH);

      const set = (assignment: string) => pool.query(
        `UPDATE source_records SET ${assignment} WHERE experience_id = $1 AND source_id = $2`, [COLOGNE, sources[WORSHIP]],
      );
      await set("admission = 'refused', admission_code = 'curator'");
      expect(await shown(COLOGNE)).toEqual(LIST_ALONE);
      await set("admission = 'admitted', admission_code = NULL");
      expect(await shown(COLOGNE)).toEqual(BOTH);
      await set('missing_since = NOW()');
      expect(await shown(COLOGNE)).toEqual(LIST_ALONE);
    });

    it('stays as it is once no source stands behind the place', async () => {
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await list();
      await worship();
      await publish(COLOGNE, WORSHIP);
      await pool.query('UPDATE source_records SET missing_since = NOW() WHERE experience_id = $1', [COLOGNE]);
      expect(await shown(COLOGNE)).toMatchObject({ name: LISTED.name, subtitle: LISTED.subtitle });
      expect((await shown(COLOGNE)).image).not.toBeNull();
    });

    it("is a curator's own value where the field is claimed, and the order's again once it is given back", async () => {
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await list();
      await pool.query(`UPDATE experiences SET name = 'The Dom', curated_fields = '{name}' WHERE id = $1`, [COLOGNE]);
      expect((await list({ name: 'Cathedral of Cologne' })).refused).toEqual(['name']);
      expect((await shown(COLOGNE)).name).toBe('The Dom');
      // Another source's value is that source's to report beside the claim.
      await worship();
      await publish(COLOGNE, WORSHIP);
      expect((await worship({ name: 'Hohe Domkirche' })).refused).toEqual([]);

      await pool.query(`UPDATE experiences SET curated_fields = '{}' WHERE id = $1`, [COLOGNE]);
      expect((await shown(COLOGNE)).name).toBe('Cathedral of Cologne');
    });

    it('stands where a curator put it, whatever coordinate a source gives', async () => {
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await list();
      await pool.query(
        `UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(6.9571, 50.9413), 4326), curated_fields = '{location}' WHERE id = $1`, [COLOGNE],
      );
      await worship();
      await publish(COLOGNE, WORSHIP);
      expect(await shown(COLOGNE)).toEqual({ ...BOTH, lon: 6.9571 });
    });

    describe('asked what it would show with a record a run brings', () => {
      const wouldShow = async (arrivesPending: boolean) => {
        const reading = {
          name: 'Kölner Dom', subtitle: 'Roman Catholic cathedral', imageUrl: file('worship'), imageCredit: creditOf(WORSHIP),
          wikipediaUrl: null, website: null, makers: null, lon: 6.9613, lat: 50.9413,
        };
        const answer = await shownIfAccepted(pool, COLOGNE, { sourceId: sources[WORSHIP], externalId: itemOf(COLOGNE), reading, arrivesPending });
        return { image: answer?.imageUrl, lon: answer?.lon };
      };
      const listed = { image: LISTED.imageUrl, lon: LISTED.lon };
      const worshipped = { image: WORSHIPPED.imageUrl, lon: WORSHIPPED.lon };

      it('counts a new record at once, but not one that arrives waiting for a curator', async () => {
        await place(COLOGNE, 'Cologne Cathedral');
        await list();
        expect(await wouldShow(false)).toEqual(worshipped);
        expect(await wouldShow(true)).toEqual(listed);
      });

      it('counts a record its source had stopped listing, which the run finds again', async () => {
        await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
        await list();
        await worship();
        await publish(COLOGNE, WORSHIP);
        await pool.query('UPDATE source_records SET missing_since = NOW() WHERE experience_id = $1 AND source_id = $2', [COLOGNE, sources[WORSHIP]]);
        expect(await shown(COLOGNE)).toEqual(LIST_ALONE);
        expect(await wouldShow(false)).toEqual(worshipped);
      });
    });

    it('is the source a curator chose for the field, before the order', async () => {
      await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
      await list();
      await worship();
      await publish(COLOGNE, WORSHIP);
      const choose = (field: string, source: string) => pool.query(
        `INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views)
         SELECT $1, $2, r.id, '{}' FROM source_records r WHERE r.experience_id = $1 AND r.source_id = $3`, [COLOGNE, field, sources[source]],
      );
      await choose('name', WORSHIP);
      await choose('location', HERITAGE);
      expect(await shown(COLOGNE)).toEqual({ ...BOTH, name: WORSHIPPED.name, lon: LISTED.lon });
      await list();
      expect(await shown(COLOGNE)).toEqual({ ...BOTH, name: WORSHIPPED.name, lon: LISTED.lon });

      await pool.query('DELETE FROM experience_view_choices WHERE experience_id = $1', [COLOGNE]);
      expect(await shown(COLOGNE)).toEqual(BOTH);
    });
  });

  describe('as its website and its makers, by the same order and with no question of which source is right (#3549)', () => {
    const [LIST_SITE, WORSHIP_SITE, DIG_SITE] = ['https://list.example/', 'https://dom.example/', 'https://dig.example/'];
    const DIG_ITEM = `${itemOf(COLOGNE)}9`;
    const dig = (website: string | null = DIG_SITE) => run(ARCHAEOLOGY, DIG_ITEM, { name: 'Cologne Cathedral', website });
    const website = async () => (await pool.query<{ website: string | null }>(
      "SELECT metadata ->> 'website' AS website FROM experiences WHERE id = $1", [COLOGNE],
    )).rows[0].website;
    const put = (source: string, assignment: string) => pool.query(
      `UPDATE source_records SET ${assignment} WHERE experience_id = $1 AND source_id = $2`, [COLOGNE, sources[source]],
    );
    /** The cathedral with an accepted record of Places of worship and, under an item of its own, of Archaeology. */
    const bothRead = async (order: readonly (() => Promise<unknown>)[], arrived: readonly string[] = [HERITAGE, WORSHIP, ARCHAEOLOGY]) => {
      await clear();
      await place(COLOGNE, 'Cologne Cathedral');
      await pool.query('DELETE FROM source_records WHERE experience_id = $1', [COLOGNE]);
      const known: Record<string, string> = { [HERITAGE]: String(COLOGNE), [WORSHIP]: itemOf(COLOGNE), [ARCHAEOLOGY]: DIG_ITEM };
      for (const source of arrived) await recordOf(COLOGNE, source, known[source], source === HERITAGE ? 'auto' : 'pending');
      for (const read of order) await read();
      for (const source of [WORSHIP, ARCHAEOLOGY]) await publish(COLOGNE, source);
    };
    const first = () => worship({ website: WORSHIP_SITE });

    it('is one whichever run came first: the World Heritage list, then the sources by their priority', async () => {
      const ranks = (await pool.query<{ name: string }>(
        'SELECT name FROM experience_sources WHERE name = ANY($1) ORDER BY display_priority', [[WORSHIP, ARCHAEOLOGY]],
      )).rows.map(row => row.name);
      const ahead = ranks[0] === WORSHIP ? WORSHIP_SITE : DIG_SITE;
      const runs: Record<string, () => Promise<unknown>> = { [HERITAGE]: list, [WORSHIP]: first, [ARCHAEOLOGY]: dig };
      for (const arrived of [[HERITAGE, WORSHIP, ARCHAEOLOGY], [ARCHAEOLOGY, WORSHIP, HERITAGE], [WORSHIP, ARCHAEOLOGY, HERITAGE]]) {
        await bothRead(arrived.map(source => runs[source]), arrived);
        expect(await website()).toBe(ahead);
        await list({ website: LIST_SITE });
        expect(await website()).toBe(LIST_SITE);
      }
    });

    const [GERHARD, ARNOLD, VOIGTEL] = ['Gerhard', 'Arnold', 'Voigtel']
      .map((label, i): Maker => ({ item: `Q9347010${i}`, label: `Fixture ${label}`, role: 'architect' }));
    const doubted: Maker = { ...GERHARD, attributed: true };
    const makers = async () => (await pool.query<{ makers: Maker[] }>('SELECT makers_of_place($1) AS makers', [COLOGNE])).rows[0].makers;

    it('names the makers of one source whole, its marks with them, whichever run came first (ADR-0320)', async () => {
      const ranks = (await pool.query<{ name: string }>(
        'SELECT name FROM experience_sources WHERE name = ANY($1) ORDER BY display_priority', [[WORSHIP, ARCHAEOLOGY]],
      )).rows.map(row => row.name);
      const said: Record<string, Maker[]> = { [ranks[0]]: [ARNOLD, doubted], [ranks[1]]: [GERHARD, ARNOLD] };
      const runs: Record<string, () => Promise<unknown>> = {
        [HERITAGE]: list, [WORSHIP]: () => worship({ makers: said[WORSHIP] }),
        [ARCHAEOLOGY]: () => run(ARCHAEOLOGY, DIG_ITEM, { name: 'Cologne Cathedral', makers: said[ARCHAEOLOGY] }),
      };
      for (const arrived of [[HERITAGE, WORSHIP, ARCHAEOLOGY], [ARCHAEOLOGY, WORSHIP, HERITAGE], [WORSHIP, ARCHAEOLOGY, HERITAGE]]) {
        await bothRead(arrived.map(source => runs[source]), arrived);
        expect(await makers()).toEqual([ARNOLD, doubted]);
        // The second source's own marks move nothing, and nobody is told of them.
        expect((await runs[ranks[1]]()) as object).toMatchObject({ held: [], changed: [], refused: [] });
        expect(await makers()).toEqual([ARNOLD, doubted]);
        // A list that names nobody gives way to the next source's.
        await put(ranks[0], "accepted_makers = '[]'");
        expect(await makers()).toEqual([GERHARD, ARNOLD]);
        await list({ makers: [VOIGTEL] });
        expect(await makers()).toEqual([VOIGTEL]);
      }
    });

    it('names them in the order first read, whatever order the same makers are read in again', async () => {
      await bothRead([list, () => worship({ makers: [GERHARD, ARNOLD] })]);
      const linked: Maker = { ...ARNOLD, label: 'Fixture Arnold of Cologne', article: 'https://en.wikipedia.org/wiki/Fixture_Arnold' };
      expect(await worship({ makers: [linked, GERHARD] })).toMatchObject({ held: [], changed: [], refused: [] });
      expect(await makers()).toEqual([GERHARD, linked]);
    });

    it("keeps a curator's makers, one they emptied included, and asks about the ones the order would show alone", async () => {
      await bothRead([() => list({ makers: [VOIGTEL] }), () => worship({ makers: [GERHARD] })]);
      await pool.query('DELETE FROM experience_makers WHERE experience_id = $1', [COLOGNE]);
      await pool.query(`UPDATE experiences SET curated_fields = '{makers}' WHERE id = $1`, [COLOGNE]);
      expect((await worship({ makers: [ARNOLD] })).refused).toEqual([]);
      expect((await list({ makers: [GERHARD, VOIGTEL] })).refused).toEqual(['makers']);
      expect(await makers()).toEqual([]);
      await pool.query(`UPDATE experiences SET curated_fields = '{}' WHERE id = $1`, [COLOGNE]);
      expect(await makers()).toEqual([GERHARD, VOIGTEL]);

      // Given back while what the sources report waits for a curator, it stays until one is accepted.
      await pool.query(`UPDATE experiences SET curated_fields = '{makers}' WHERE id = $1`, [COLOGNE]);
      for (const source of [HERITAGE, WORSHIP]) await put(source, 'accepted_makers = NULL');
      await pool.query(`UPDATE experiences SET curated_fields = '{}' WHERE id = $1`, [COLOGNE]);
      expect(await makers()).toEqual([GERHARD, VOIGTEL]);
    });

    it('gives the makers of the next source when a record goes, and none once no kind is left', async () => {
      await bothRead([() => list({ makers: [VOIGTEL] }), () => worship({ makers: [GERHARD] })]);
      await put(HERITAGE, 'missing_since = NOW()');
      expect(await makers()).toEqual([GERHARD]);
      await put(HERITAGE, 'missing_since = NULL');
      expect(await makers()).toEqual([VOIGTEL]);
      await pool.query('DELETE FROM source_records WHERE experience_id = $1', [COLOGNE]);
      expect(await makers()).toEqual([VOIGTEL]);
      await place(TARRACO, 'A site');
      await pool.query(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name) VALUES ($1, $2, 10, '93506-009', 'A part')`, [COLOGNE, TARRACO],
      );
      expect(await makers()).toEqual([]);
    });

    it('shows of a record that waits for a curator no more than the subtitle and the article do, and all of it once published', async () => {
      await place(COLOGNE, 'Cologne Cathedral');
      await list({ subtitle: null, article: null });
      await recordOf(COLOGNE, WORSHIP, itemOf(COLOGNE), 'pending');
      expect(await first()).toMatchObject({ held: [] });
      await worship({ website: WORSHIP_SITE, makers: [GERHARD] });
      const all = async () => { const { subtitle, article: linked } = await shown(COLOGNE); return [subtitle, linked, await website(), await makers()]; };
      expect(await all()).toEqual([null, null, null, []]);
      await publish(COLOGNE, WORSHIP);
      expect(await all()).toEqual([WORSHIPPED.subtitle, WORSHIPPED.article, WORSHIP_SITE, [GERHARD]]);
    });

    it('waits for a curator where a gated run changes, empties or first gives it, and is asked of nobody where another source comes before', async () => {
      await bothRead([list, () => worship()]);
      expect((await first()).held).toEqual(['metadata.website']);
      expect(await website()).toBeNull();
      await put(WORSHIP, 'accepted_website = reported_website');
      expect(await website()).toBe(WORSHIP_SITE);
      expect((await worship({ website: 'https://moved.example/' })).held).toEqual(['metadata.website']);
      expect((await worship()).held).toEqual(['metadata.website']);
      expect(await website()).toBe(WORSHIP_SITE);

      await list({ website: LIST_SITE });
      expect(await worship({ website: 'https://moved.example/' })).toMatchObject({ held: [], changed: [], refused: [] });
      expect(await website()).toBe(LIST_SITE);
      await list();
      expect(await website()).toBe('https://moved.example/');
    });

    it("is a curator's own while they hold it, one they emptied included, and the order's again once given back", async () => {
      await bothRead([list, first]);
      const claimed = (value: string | null, claims: string[]) => pool.query(
        `UPDATE experiences SET metadata = metadata || jsonb_build_object('website', $2::text), curated_fields = $3 WHERE id = $1`, [COLOGNE, value, claims],
      );
      for (const held of ['https://curator.example/', null]) {
        await claimed(held, ['metadata.website']);
        expect((await worship({ website: 'https://moved.example/' })).refused).toEqual(['metadata.website']);
        await dig();
        expect(await website()).toBe(held);
        expect((await pool.query("SELECT metadata ? 'website' AS kept FROM experiences WHERE id = $1", [COLOGNE])).rows).toEqual([{ kept: true }]);
      }
      await pool.query(`UPDATE experiences SET curated_fields = '{}' WHERE id = $1`, [COLOGNE]);
      expect(await website()).toBe(WORSHIP_SITE);

      // Given back while what the sources report waits for a curator, it stays until one is accepted.
      await claimed('https://curator.example/', ['metadata.website']);
      for (const source of [WORSHIP, ARCHAEOLOGY]) await put(source, 'accepted_website = NULL');
      await pool.query(`UPDATE experiences SET curated_fields = '{}' WHERE id = $1`, [COLOGNE]);
      expect(await website()).toBe('https://curator.example/');
    });

    it('gives way to the next source when a record goes, and comes back with it', async () => {
      await bothRead([() => list({ website: LIST_SITE }), first]);
      for (const [gone, back] of [
        ['missing_since = NOW()', 'missing_since = NULL'],
        ["admission = 'refused', admission_code = 'curator'", "admission = 'admitted', admission_code = NULL"],
      ]) {
        await put(HERITAGE, gone);
        expect(await website()).toBe(WORSHIP_SITE);
        await put(HERITAGE, back);
        expect(await website()).toBe(LIST_SITE);
      }
    });

    it('goes with the last record in a kind, and stays on a place that holds no record at all', async () => {
      await bothRead([first]);
      await pool.query('DELETE FROM source_records WHERE experience_id = $1', [COLOGNE]);
      expect(await website()).toBe(WORSHIP_SITE);
      await place(TARRACO, 'A site');
      await pool.query(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name) VALUES ($1, $2, 10, '93506-009', 'A part')`, [COLOGNE, TARRACO],
      );
      expect(await website()).toBeNull();
    });
  });

  it('is the newer reading of two sources that read one item, which nobody is asked about while the place waits', async () => {
    await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
    await pool.query('DELETE FROM source_records WHERE experience_id = $1 AND source_id = $2', [COLOGNE, sources[HERITAGE]]);
    await recordOf(COLOGNE, ARCHAEOLOGY, itemOf(COLOGNE), 'pending');
    await worship();
    expect((await run(ARCHAEOLOGY, itemOf(COLOGNE), { ...WORSHIPPED, imageUrl: file('edited') })).changed).toContain('imageUrl');
    expect((await shown(COLOGNE)).image).toBe(file('edited'));
  });

  describe('of a part of a World Heritage site', () => {
    const line = (site: number, n: number, name: string, lon: number): ComponentLine => ({ ref: `${site}-00${n}`, name, lon, lat: 41.13 });

    it("that is in a kind takes the kind's name, the site keeps the list's, and a part in no kind keeps the one its line made", async () => {
      await place(TARRACO, 'Tárraco');
      await run(HERITAGE, String(TARRACO), { name: 'Archaeological Ensemble of Tárraco', lon: 1.25, lat: 41.13 });
      const given = [line(TARRACO, 1, 'The', 1.36), line(TARRACO, 2, 'Amphitheatre', 1.26)];
      await lines(TARRACO, given);
      const munts = await partOf(TARRACO, `${TARRACO}-001`, itemOf(TARRACO));
      await recordOf(munts, ARCHAEOLOGY, itemOf(TARRACO), 'pending');
      await run(ARCHAEOLOGY, itemOf(TARRACO), { name: 'Els Munts (Roman villa)', lon: 1.36, lat: 41.13 });
      const waiting = (await shown(munts)).name;
      expect(waiting).not.toBe('Els Munts (Roman villa)');
      await publish(munts, ARCHAEOLOGY);
      expect((await shown(munts)).name).toBe('Els Munts (Roman villa)');
      await lines(TARRACO, [{ ...given[0], name: 'The villa' }, given[1]]);
      expect((await shown(munts)).name).toBe('Els Munts (Roman villa)');

      expect((await shown(TARRACO)).name).toBe('Archaeological Ensemble of Tárraco');

      await place(ANGKOR, 'Angkor');
      await lines(ANGKOR, [line(ANGKOR, 1, 'Angkor', 103.83), line(ANGKOR, 2, 'Roluos', 103.97)]);
      const angkor = await partOf(ANGKOR, `${ANGKOR}-001`, itemOf(ANGKOR));
      await pool.query(`UPDATE experiences SET name = 'Angkor (Siem Reap)' WHERE id = $1`, [angkor]);
      await pool.query('SELECT settle_shown_values(ARRAY[$1::int])', [angkor]);
      expect((await shown(angkor)).name).toBe('Angkor (Siem Reap)');
    });

    it("shows the website its line holds of an item until the kind that reads the item is published, and that kind's from then on (#3549)", async () => {
      const [OLD, NEW, OWN] = ['http://old.example/', 'https://new.example/', 'https://own.example/'];
      // Skyscrapers come after the World Heritage components in the order of the sources.
      const KIND = 'Skyscrapers';
      const item = itemOf(TARRACO);
      const reads = (site: string | null) => run(KIND, item, { name: 'A tower', lon: 1.36, lat: 41.13, website: site });
      const accept = async (id: number) => inTransaction(async (client) => {
        const locked = await lockExperience(client, id);
        const { rows: [own] } = await client.query<{ id: number }>('SELECT id FROM source_records WHERE experience_id = $1 AND source_id = $2', [id, sources[KIND]]);
        await acceptReadings(client, locked!.lock, own.id, ['website']);
      });
      const website = async (id: number) => (await pool.query<{ website: string | null }>("SELECT metadata ->> 'website' AS website FROM experiences WHERE id = $1", [id])).rows[0].website;
      const hold = (sql: string, id: number) => pool.query(`UPDATE source_records SET ${sql} WHERE experience_id = $1 AND source_id = 10`, [id]);
      for (const [read, shows] of [[NEW, NEW], [null, null]]) {
        await clear();
        await place(TARRACO, 'Tárraco');
        await run(HERITAGE, String(TARRACO), { name: 'Archaeological Ensemble of Tárraco', lon: 1.25, lat: 41.13 });
        await lines(TARRACO, [line(TARRACO, 1, 'A tower', 1.36), line(TARRACO, 2, 'Amphitheatre', 1.26)]);
        const part = await partOf(TARRACO, `${TARRACO}-001`, item);
        await recordOf(part, KIND, item, 'pending');
        await hold(`reported_website = '${OLD}', accepted_website = '${OLD}'`, part);
        await reads(read);
        expect(await website(part)).toBe(OLD);
        // The website is its component's item's own, whether or not a kind reads that item too (#3650).
        await hold(`wikidata_items = '{Q93506999}', reported_website = '${OWN}', accepted_website = '${OWN}'`, part);
        expect(await website(part)).toBe(OWN);
        await hold(`wikidata_items = ARRAY['${item}'], reported_website = '${OLD}', accepted_website = '${OLD}'`, part);
        expect(await website(part)).toBe(OLD);

        await publish(part, KIND);
        await accept(part);
        expect(await website(part)).toBe(shows);
        // One the item no longer gives is asked about too: the line would lose it with the kind.
        if (shows) expect((await run(KIND, item, { name: 'A tower', lon: 1.36, lat: 41.13, website: null }, true)).held).toEqual(['metadata.website']);
        // The kind's gate holds its next one, and the preview says the same.
        const next = 'https://next.example/';
        const previewed = await run(KIND, item, { name: 'A tower', lon: 1.36, lat: 41.13, website: next }, true);
        const { held } = await reads(next);
        expect(held).toEqual(['metadata.website']);
        expect(previewed.held).toEqual(held);
        expect(await website(part)).toBe(shows);
      }
    });

    it("in no kind shows the website accepted of its item, whatever settles it, and keeps the one held while another waits (#3650)", async () => {
      await place(TARRACO, 'Tárraco');
      await lines(TARRACO, [line(TARRACO, 1, 'A tower', 1.36), line(TARRACO, 2, 'Amphitheatre', 1.26)]);
      const part = await partOf(TARRACO, `${TARRACO}-001`, itemOf(TARRACO));
      const website = async () => (await pool.query<{ website: string | null }>("SELECT metadata ->> 'website' AS website FROM experiences WHERE id = $1", [part])).rows[0].website;
      const line10 = (sql: string) => pool.query(`UPDATE source_records SET ${sql} WHERE experience_id = $1 AND source_id = 10`, [part]);
      await line10(`reported_website = 'https://item.example/', accepted_website = 'https://item.example/'`);
      expect(await website()).toBe('https://item.example/');
      // A kind that gives another one shows it, and leaves the item's behind it.
      await pool.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, accepted_name, accepted_website)
         SELECT $1, kind_id, id, 'Q93506998', 'auto', NOW(), 'A tower', 'https://kind.example/' FROM experience_sources WHERE id = $2`, [part, sources[ARCHAEOLOGY]],
      );
      expect(await website()).toBe('https://kind.example/');
      await pool.query('DELETE FROM source_records WHERE experience_id = $1 AND source_id = $2', [part, sources[ARCHAEOLOGY]]);
      expect(await website()).toBe('https://item.example/');
      // One reported and not accepted waits: what the part holds stays.
      await line10(`accepted_website = NULL, reported_website = 'https://next.example/'`);
      expect(await website()).toBe('https://item.example/');
      await line10(`reported_website = NULL, accepted_subtitle = 'a tower'`);
      expect(await website()).toBeNull();
      // A curator's own stays.
      await pool.query(`UPDATE experiences SET metadata = coalesce(metadata, '{}') || '{"website": "https://curator.example/"}', curated_fields = '{metadata.website}' WHERE id = $1`, [part]);
      await line10(`reported_website = 'https://item.example/', accepted_website = 'https://item.example/'`);
      expect(await website()).toBe('https://curator.example/');
    });

    it("keeps the subtitle its item gives over two runs of its own site's record, which has none, until the list drops the line", async () => {
      // Zacatecas, a site of its own and a stop of the Camino Real.
      await place(CAMINO, 'Camino Real de Tierra Adentro');
      const given = [line(CAMINO, 1, 'Zacatecas', -102.57), line(CAMINO, 2, 'Ojuelos', -101.6), line(CAMINO, 3, 'Durango', -104.67)];
      await lines(CAMINO, given);
      const zacatecas = await partOf(CAMINO, `${CAMINO}-001`, itemOf(CAMINO));
      const itemGives = () => writeComponentContents(CAMINO, [
        { ref: `${CAMINO}-001`, imageUrl: null, imageCredit: null, subtitle: 'city in Mexico', articleUrl: null, websiteUrl: null },
      ], { sourceId: sources[HERITAGE], syncLogId: null });
      await itemGives();
      await recordOf(zacatecas, HERITAGE, `${CAMINO}676`, 'auto');
      const own = () => run(HERITAGE, `${CAMINO}676`, { name: 'Historic Centre of Zacatecas', lon: -102.57, lat: 41.13 });
      await own();
      const again = await own();
      expect(again).toMatchObject({ id: zacatecas, changed: [], held: [] });
      expect(await shown(zacatecas)).toMatchObject({ name: 'Historic Centre of Zacatecas', subtitle: 'city in Mexico' });
      expect(await itemGives()).toEqual([]);

      // The line counts while the site's own record does.
      const siteMissing = (since: string) => pool.query(
        `UPDATE source_records SET missing_since = ${since} WHERE experience_id = $1 AND source_id = $2`, [CAMINO, sources[HERITAGE]],
      );
      await siteMissing('NOW()');
      expect((await shown(zacatecas)).subtitle).toBeNull();
      await siteMissing('NULL');
      expect((await shown(zacatecas)).subtitle).toBe('city in Mexico');

      await lines(CAMINO, given.slice(1));
      expect((await shown(zacatecas)).subtitle).toBeNull();
    });
  });

  it("is the picture accepted of the item while the item carries it, over a run and over the migration: Bosra's pillars (ADR-0130)", async () => {
    const [columns, pillars] = [file('A-columns'), file('B-pillars')];
    const bosra = (imageUrl: string, itemPictures: string[], author: string) =>
      run(HERITAGE, String(BOSRA), { name: 'Ancient City of Bosra', imageUrl, stated: { imageUrl: itemPictures }, author });
    await place(BOSRA, 'Ancient City of Bosra');
    await bosra(pillars, [pillars], 'Photographer of the pillars');
    // As the runs before the derivation left it: the pillars shown, the item's first picture recorded and accepted.
    await pool.query(
      `UPDATE source_records SET reported_image_url = $2, accepted_image_url = $2, reported_image_credit = $3, accepted_image_credit = $3
        WHERE experience_id = $1`, [BOSRA, columns, JSON.stringify(creditOf('Photographer of the columns'))],
    );
    await pool.query('UPDATE experiences SET image_url = $2, metadata = $3 WHERE id = $1',
      [BOSRA, pillars, JSON.stringify({ imageCredit: creditOf('Photographer of the pillars') })]);

    await pool.query(MIGRATION);
    await pool.query('SELECT settle_shown_values(ARRAY[$1::int])', [BOSRA]);
    const kept = { image: pillars, author: 'Photographer of the pillars' };
    expect(await shown(BOSRA)).toMatchObject(kept);

    expect((await bosra(columns, [columns, pillars], 'Photographer of the columns')).changed).toEqual([]);
    expect(await shown(BOSRA)).toMatchObject(kept);
    // Once it leaves the item the run's own choice is shown.
    await bosra(columns, [columns], 'Photographer of the columns');
    expect(await shown(BOSRA)).toMatchObject({ image: columns, author: 'Photographer of the columns' });
  });

  it('is the website accepted of the item while the item states it, and a source that joins the item reports the same one (ADR-0341)', async () => {
    const [dutch, english] = ['https://www.dom.example/', 'https://www.dom.example/en/'];
    const websiteOn = async (source: string) => (await pool.query<{ reported: string | null; accepted: string | null }>(
      'SELECT reported_website AS reported, accepted_website AS accepted FROM source_records WHERE experience_id = $1 AND source_id = $2', [COLOGNE, sources[source]],
    )).rows[0];
    await place(COLOGNE, 'Cologne Cathedral', WORSHIP);
    await worship({ website: english });
    const both = { website: [dutch, english] };
    expect((await worship({ website: dutch, stated: both })).changed).toEqual([]);
    expect(await websiteOn(WORSHIP)).toEqual({ reported: english, accepted: english });

    await run(ARCHAEOLOGY, itemOf(COLOGNE), { ...WORSHIPPED, website: dutch, stated: both });
    expect((await websiteOn(ARCHAEOLOGY)).reported).toBe(english);

    // Once it leaves the item the run's own choice is what it reports.
    await worship({ website: dutch, stated: { website: [dutch] } });
    expect((await websiteOn(WORSHIP)).reported).toBe(dutch);
  });
});
