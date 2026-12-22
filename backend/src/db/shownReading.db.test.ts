import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { writeComponentLines } from '../services/sync/componentLineWriter.js';
import { pool } from './index.js';
import { partFollowsSql } from './partFieldsWriter.js';

/**
 * What the accepted readings of a place in a kind make it show
 * (`shown_reading()`, `db/init/17-shown-values.sql`, ADR-0287), asked directly:
 * the records are written as a run and a curator leave them. The cases are the
 * development catalogue's own; ids, items and file names are the fixture's.
 */

const [COLOGNE, TARRACO, ANGKOR] = [93601, 93602, 93603];
const PLACES = [COLOGNE, TARRACO, ANGKOR];
const itemOf = (id: number) => `Q${id}001`;
const HERITAGE = 'UNESCO World Heritage Sites';
const WORSHIP = 'Places of worship';
const ARCHAEOLOGY = 'Archaeology';

/** A record in a kind: what is accepted of it, and how it stands. */
interface Held {
  name?: string | null;
  subtitle?: string | null;
  picture?: string | null;
  article?: string | null;
  lon?: number;
  lat?: number;
  reportedSubtitle?: string;
  externalId?: string;
  state?: 'auto' | 'pending';
  admission?: 'admitted' | 'refused';
  missing?: boolean;
}

/** Cologne Cathedral as the two sources read it, 210 m apart. */
const LISTED: Held = { name: 'Cologne Cathedral', subtitle: 'Gothic cathedral on the Rhine', picture: 'listed.jpg', article: 'Cologne_Cathedral', lon: 6.9583 };
const WORSHIPPED: Held = { name: 'Kölner Dom', subtitle: 'Roman Catholic cathedral', picture: 'worship.jpg', article: 'Cathedral_Parish', lon: 6.9613 };
const BOTH = {
  name: LISTED.name, subtitle: LISTED.subtitle, article: LISTED.article, picture: WORSHIPPED.picture, author: 'worship.jpg', lon: WORSHIPPED.lon,
};
const LIST_ALONE = { ...BOTH, picture: LISTED.picture, author: 'listed.jpg', lon: LISTED.lon };

const place = (id: number, name = 'What it showed', subtitle: string | null = null) => pool.query(
  `INSERT INTO experiences (id, name, subtitle, location) VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint(6.9583, 50.9413), 4326))`, [id, name, subtitle],
);

/** Write the record of `source` on the place; the photographer is named after the file. */
async function record(id: number, source: string, held: Held): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, admission, missing_since,
                                 reported_subtitle, accepted_name, accepted_subtitle, accepted_image_url, accepted_image_credit,
                                 accepted_wikipedia_url, accepted_location)
     SELECT $1, s.kind_id, s.id, $3, $4::text, CASE WHEN $4::text = 'auto' THEN NOW() END, $5, CASE WHEN $6::boolean THEN NOW() END,
            $7, $8, $9, $10::text, CASE WHEN $10::text IS NOT NULL THEN jsonb_build_object('author', $10::text) END, $11,
            ST_SetSRID(ST_MakePoint($12::float8, $13::float8), 4326)
       FROM experience_sources s WHERE s.name = $2 RETURNING id`,
    [
      id, source, held.externalId ?? (source === HERITAGE ? String(id) : itemOf(id)), held.state ?? 'auto', held.admission ?? 'admitted',
      held.missing ?? false, held.reportedSubtitle ?? null, held.name ?? null, held.subtitle ?? null, held.picture ?? null, held.article ?? null,
      held.lon ?? null, held.lon === undefined ? null : held.lat ?? 50.9413,
    ],
  );
  return rows[0].id;
}

/** What the readings make the place show, or null where no source stands behind it; with `brought`, a stored record with these columns in it. */
async function reading(id: number, brought?: { recordId: number; columns: Record<string, unknown> }) {
  const { rows } = await pool.query(
    `SELECT s.name, s.subtitle, s.wikipedia_url AS article, s.image_url AS picture, s.image_credit ->> 'author' AS author, ST_X(s.location) AS lon
       FROM shown_reading($1, (SELECT jsonb_populate_record(r, $3::jsonb) FROM source_records r WHERE r.id = $2)) s`,
    [id, brought?.recordId ?? null, JSON.stringify(brought?.columns ?? {})],
  );
  return rows[0] ?? null;
}

async function clear(): Promise<void> {
  const parts = (await pool.query<{ id: number }>('SELECT part_id AS id FROM experience_parts WHERE whole_id = ANY($1::int[])', [PLACES])).rows;
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [parts.map(row => row.id)]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

beforeEach(clear);

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('what the accepted readings of a place make it show (ADR-0287)', () => {
  it("takes the list's name, subtitle and article and the other source's picture and near point, whichever record is older", async () => {
    await place(COLOGNE);
    await record(COLOGNE, HERITAGE, LISTED);
    await record(COLOGNE, WORSHIP, WORSHIPPED);
    expect(await reading(COLOGNE)).toEqual(BOTH);

    await clear();
    await place(COLOGNE);
    await record(COLOGNE, WORSHIP, WORSHIPPED);
    await record(COLOGNE, HERITAGE, LISTED);
    expect(await reading(COLOGNE)).toEqual(BOTH);
  });

  it.each([
    // Maijishan, 304 m from the list's point.
    { site: 'Maijishan', listed: [106.0089, 34.3511], item: [106.0056, 34.3511], stands: 106.0056 },
    // Trelleborg in Denmark, whose record carries the item of the Trelleborg in Sweden, 119 km away.
    { site: 'Trelleborg', listed: [11.2653, 55.3944], item: [13.1477, 55.3762], stands: 11.2653 },
  ])("stands $site by Wikidata within 3 km of the list's point, and by the list beyond", async ({ listed, item, stands }) => {
    await place(COLOGNE);
    await record(COLOGNE, HERITAGE, { name: 'A site', lon: listed[0], lat: listed[1] });
    await record(COLOGNE, ARCHAEOLOGY, { name: 'A site', lon: item[0], lat: item[1] });
    expect((await reading(COLOGNE)).lon).toBe(stands);
  });

  it('passes over a source that gives no value, and never gives one nobody has accepted', async () => {
    await place(COLOGNE, 'Cologne Cathedral', 'What it showed');
    await record(COLOGNE, HERITAGE, { ...LISTED, subtitle: null });
    const second = await record(COLOGNE, WORSHIP, WORSHIPPED);
    expect((await reading(COLOGNE)).subtitle).toBe(WORSHIPPED.subtitle);

    // Reported and waiting, with no other source for the field: the place keeps the one it has.
    await pool.query("UPDATE source_records SET accepted_subtitle = NULL, reported_subtitle = 'Not read yet' WHERE id = $1", [second]);
    await pool.query("UPDATE experiences SET subtitle = 'What it showed' WHERE id = $1", [COLOGNE]);
    expect((await reading(COLOGNE)).subtitle).toBe('What it showed');
    // Reported by nobody: none.
    await pool.query('UPDATE source_records SET reported_subtitle = NULL WHERE id = $1', [second]);
    expect((await reading(COLOGNE)).subtitle).toBeNull();
  });

  it('is empty where the newer of two records of one item reports none and the older still carries its value', async () => {
    await place(COLOGNE, 'Cologne Cathedral');
    await record(COLOGNE, WORSHIP, { ...WORSHIPPED, subtitle: null });
    await record(COLOGNE, ARCHAEOLOGY, { ...WORSHIPPED, subtitle: null, reportedSubtitle: 'What it showed' });
    // The value the place shows is written last: it is what a value that waits would keep.
    await pool.query('UPDATE experiences SET subtitle = $2 WHERE id = $1', [COLOGNE, 'What it showed']);
    expect((await reading(COLOGNE)).subtitle).toBeNull();
  });

  it("says of a field a curator claimed what the order's source last reported, accepted or not", async () => {
    await place(COLOGNE);
    await pool.query("UPDATE experiences SET subtitle = 'Our cathedral', curated_fields = '{subtitle}' WHERE id = $1", [COLOGNE]);
    await record(COLOGNE, HERITAGE, { ...LISTED, subtitle: null, reportedSubtitle: 'Seat of the archbishop' });
    await record(COLOGNE, WORSHIP, WORSHIPPED);
    expect((await reading(COLOGNE)).subtitle).toBe('Seat of the archbishop');
  });

  it('says it of a record nothing is accepted of, and names the photographer of a picture it only reported', async () => {
    await place(COLOGNE);
    await pool.query("UPDATE experiences SET curated_fields = '{subtitle,image_url}' WHERE id = $1", [COLOGNE]);
    await record(COLOGNE, HERITAGE, { name: LISTED.name });
    const worship = await record(COLOGNE, WORSHIP, { reportedSubtitle: 'Roman Catholic cathedral' });
    expect(await reading(COLOGNE)).toMatchObject({ name: LISTED.name, subtitle: 'Roman Catholic cathedral', picture: null, author: null });
    await pool.query(
      `UPDATE source_records SET reported_image_url = 'new.jpg', reported_image_credit = '{"author": "new.jpg"}' WHERE id = $1`, [worship],
    );
    expect(await reading(COLOGNE)).toMatchObject({ picture: 'new.jpg', author: 'new.jpg' });
  });

  it.each([
    { how: 'waits for a curator', as: { state: 'pending' as const } },
    { how: 'its kind refused', as: { admission: 'refused' as const } },
    { how: 'its source stopped listing', as: { missing: true } },
  ])('does not count a record that $how', async ({ as }) => {
    await place(COLOGNE);
    await record(COLOGNE, HERITAGE, LISTED);
    await record(COLOGNE, WORSHIP, { ...WORSHIPPED, ...as });
    expect(await reading(COLOGNE)).toEqual(LIST_ALONE);
  });

  it('counts the waiting records on a place no reader is shown, and answers nothing where no source stands behind it', async () => {
    await place(COLOGNE);
    const arrival = await record(COLOGNE, WORSHIP, { ...WORSHIPPED, state: 'pending' });
    expect((await reading(COLOGNE)).name).toBe(WORSHIPPED.name);
    await pool.query('UPDATE source_records SET missing_since = NOW() WHERE id = $1', [arrival]);
    expect(await reading(COLOGNE)).toBeNull();
  });

  it('takes the source a curator chose before the order', async () => {
    await place(COLOGNE);
    await record(COLOGNE, HERITAGE, LISTED);
    const chosen = await record(COLOGNE, WORSHIP, WORSHIPPED);
    await pool.query(
      "INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views) VALUES ($1, 'name', $2, '{}')", [COLOGNE, chosen],
    );
    expect(await reading(COLOGNE)).toEqual({ ...BOTH, name: WORSHIPPED.name });
  });

  it('reads what a run brings of an item on every record of it (ADR-0085), writing nothing', async () => {
    await place(COLOGNE);
    // Places of worship comes first of the two, so what Archaeology's run brings shows only where both read it.
    await record(COLOGNE, WORSHIP, WORSHIPPED);
    const brought = await record(COLOGNE, ARCHAEOLOGY, WORSHIPPED);
    expect((await reading(COLOGNE, { recordId: brought, columns: { accepted_name: 'Hohe Domkirche' } })).name).toBe('Hohe Domkirche');
    expect((await reading(COLOGNE)).name).toBe(WORSHIPPED.name);
  });

  it("names a part by the kind that holds it, a site by the list, and leaves a part in no kind to its line", async () => {
    await place(TARRACO);
    await place(ANGKOR);
    const heritage = (await pool.query<{ id: number }>('SELECT id FROM experience_sources WHERE name = $1', [HERITAGE])).rows[0].id;
    await record(TARRACO, HERITAGE, { name: 'Archaeological Ensemble of Tárraco', lon: 1.25, lat: 41.13 });
    const partsOf = async (site: number, names: string[]) => {
      await writeComponentLines(
        site, names.map((name, n) => ({ ref: `${site}-00${n + 1}`, name, lon: 1.26 + n / 10, lat: 41.13 })), { sourceId: heritage, syncLogId: null },
      );
      return (await pool.query<{ id: number }>(
        'SELECT experience_id AS id FROM source_records WHERE whole_id = $1 AND source_id = 10 ORDER BY external_id', [site],
      )).rows.map(row => row.id);
    };
    const [munts, theatre] = await partsOf(TARRACO, ['The', 'Amphitheatre']);
    await record(munts, ARCHAEOLOGY, { externalId: itemOf(TARRACO), name: 'Els Munts (Roman villa)', lon: 1.26, lat: 41.13 });
    expect((await reading(munts)).name).toBe('Els Munts (Roman villa)');
    expect((await reading(TARRACO)).name).toBe('Archaeological Ensemble of Tárraco');
    expect(await reading(theatre)).toBeNull();

    // A record in a kind that turned the part down still holds it, so partFollowsSql leaves it, and its line names it here.
    await record(theatre, ARCHAEOLOGY, { externalId: `${itemOf(TARRACO)}2`, name: 'Tarragona Amphitheatre', lon: 1.36, lat: 41.13, admission: 'refused' });
    const { rows: followed } = await pool.query(`${partFollowsSql('rec.whole_id = $1')} AND part.id = $2`, [TARRACO, theatre]);
    expect(followed).toEqual([]);
    expect((await reading(theatre)).name).toBe('Amphitheatre');

    // Named apart from its site by its line, as "Angkor (Siem Reap)" is.
    const [angkor] = await partsOf(ANGKOR, ['Angkor', 'Roluos']);
    expect(await reading(angkor)).toBeNull();
  });
});
