import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeRecordAddress, type AddressOrigin } from '../../db/recordAddressWriter.js';
import { mergePlaces, undoMerge } from './placeMerge.js';
import { separateMembership } from './membershipSeparation.js';
import { editExperience } from './curationEditController.js';
import { getExperience } from './experienceQueryController.js';
import { editExperienceBodySchema } from '../../types/index.js';
import { insertCuratedExperience } from '../../db/experienceWriter.js';

/**
 * The address a place shows, derived from the ones its records hold
 * (`settle_shown_addresses()`, `db/init/20-addresses.sql`, ADR-0312), against
 * PostgreSQL through the tables' one writer and a curator's merge and
 * separation. The house is Sigmund Freud's in Vienna, as a marker of the map
 * and as a museum of another kind: a place holds one record of a kind, so the
 * marker and the house of Famous people's houses are never two of one place
 * (`lifeHomes.db.test.ts` has what becomes of the marker's address there). Ids
 * are the fixture's own.
 */

const HOUSE = 93121;
const OTHER = 93122;
/** A World Heritage site whose own list a reader is not shown, so no line of it counts. */
const SITE = 93123;
const NAME = 'Berggasse (address fixture)';
const MARKER = 'node/990031200001';
const ITEM = 'Q990031200';
const CURATOR = '00000000-0000-4000-8000-000000093121';
/** Famous people's markers, and Archaeology, which holds house museums too. */
const [MARKERS, MUSEUMS] = [14, 5];

let curatorId = 0;

async function clear(): Promise<void> {
  const places = (await pool.query<{ id: number }>('SELECT id FROM experiences WHERE name = $1', [NAME])).rows.map(row => row.id);
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1) OR separated_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [places]);
  await pool.query('DELETE FROM place_identifier_verdicts WHERE experience_id = ANY($1)', [places]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

const place = (id: number) => pool.query(
  'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(16.3631, 48.2188), 4326))', [id, NAME],
);

/** The record of `source` on the place, shown to readers unless it waits. */
async function record(id: number, source: number, externalId: string, state: 'auto' | 'pending' = 'auto'): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name, accepted_name)
     SELECT $1, s.kind_id, s.id, $3, $4::text, CASE WHEN $4::text = 'auto' THEN NOW() END, $5, $5 FROM experience_sources s WHERE s.id = $2 RETURNING id`,
    [id, source, externalId, state, NAME],
  )).rows[0].id;
}

/** The house as a part of the site, by its line of the list alone, in no kind. */
async function partOfSite(): Promise<void> {
  await place(SITE);
  await pool.query("INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'component')", [SITE, HOUSE]);
  await pool.query("INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, '93123-001')", [HOUSE, SITE]);
}

/** What a source says of the place now: a text, a text with its English one, or nothing. */
const say = (source: number, externalId: string, text: string | null, over: { origin?: AddressOrigin; textEn?: string; readAt?: string } = {}) => {
  const origin = over.origin ?? 'osm';
  return writeRecordAddress(pool, { sourceId: source, externalId, origin }, text === null ? null : {
    text, textEn: over.textEn ?? null, readFrom: origin === 'osm' ? 'way/93121' : ITEM, readAt: over.readAt ?? '2026-12-22',
  });
};
const marker = (text: string | null, over?: Parameters<typeof say>[3]) => say(MARKERS, MARKER, text, over);
const museum = (text: string | null, over?: Parameters<typeof say>[3]) => say(MUSEUMS, ITEM, text, over);

async function shown(id: number) {
  return (await pool.query(
    'SELECT address AS text, address_en AS en, address_origin AS origin, address_read_from AS "from" FROM experiences WHERE id = $1', [id],
  )).rows[0];
}
const text = async (id = HOUSE): Promise<string | null> => (await shown(id)).text;
const NONE = { text: null, en: null, origin: null, from: null };

const setRecord = (id: number, to: string) => pool.query(`UPDATE source_records SET ${to} WHERE id = $1`, [id]);

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>("INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR])).rows[0].id;
  await place(HOUSE);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the address a place shows (ADR-0312)', () => {
  it('is what its record says now: written, rewritten and taken away', async () => {
    await record(HOUSE, MARKERS, MARKER);
    expect(await shown(HOUSE)).toEqual(NONE);
    await marker('Berggasse 19');
    expect(await shown(HOUSE)).toEqual({ text: 'Berggasse 19', en: null, origin: 'osm', from: 'way/93121' });
    await marker('Berggasse 19', { textEn: 'Mountain Lane 19' });
    expect(await shown(HOUSE)).toEqual({ text: 'Berggasse 19', en: 'Mountain Lane 19', origin: 'osm', from: 'way/93121' });
    await marker(null);
    expect(await shown(HOUSE)).toEqual(NONE);
  });

  it('takes one record\'s Wikidata address before its map one, whichever came first, and each reader takes away its own alone', async () => {
    await record(HOUSE, MUSEUMS, ITEM);
    await museum('Berggasse 19', { origin: 'wikidata' });
    await museum('Berggasse 17');
    expect(await shown(HOUSE)).toMatchObject({ text: 'Berggasse 19', origin: 'wikidata', from: ITEM });
    await museum(null, { origin: 'wikidata' });
    expect(await shown(HOUSE)).toMatchObject({ text: 'Berggasse 17', origin: 'osm' });
  });

  it('takes the older record\'s of two that say it alike, and Wikidata\'s of either', async () => {
    await record(HOUSE, MARKERS, MARKER);
    await record(HOUSE, MUSEUMS, ITEM);
    await museum('Berggasse 17');
    expect(await text()).toBe('Berggasse 17');
    await marker('Berggasse 19');
    expect(await text()).toBe('Berggasse 19');
    await museum('Berggasse 21', { origin: 'wikidata' });
    expect(await text()).toBe('Berggasse 21');
  });

  it('is a curator\'s own while they claim it, and the sources\' again once they let it go', async () => {
    await record(HOUSE, MARKERS, MARKER);
    await pool.query(
      `UPDATE experiences SET address = 'Berggasse 19, first floor', curated_fields = curated_fields || '{address}'::varchar[] WHERE id = $1`, [HOUSE],
    );
    await marker('Berggasse 19', { textEn: 'Mountain Lane 19' });
    expect(await shown(HOUSE)).toEqual({ ...NONE, text: 'Berggasse 19, first floor' });
    await pool.query("UPDATE experiences SET curated_fields = array_remove(curated_fields, 'address') WHERE id = $1", [HOUSE]);
    expect(await shown(HOUSE)).toEqual({ text: 'Berggasse 19', en: 'Mountain Lane 19', origin: 'osm', from: 'way/93121' });
  });

  it('reads only the records that count, and the first of them once one stops', async () => {
    const old = await record(HOUSE, MARKERS, MARKER);
    await record(HOUSE, MUSEUMS, ITEM);
    await marker('Berggasse 19');
    await museum('Berggasse 17');
    for (const [stops, counts] of [
      ["admission = 'refused', admission_code = 'curator'", "admission = 'admitted', admission_code = NULL"],
      ['missing_since = NOW()', 'missing_since = NULL'],
    ]) {
      await setRecord(old, stops);
      expect(await text(), stops).toBe('Berggasse 17');
      await setRecord(old, counts);
      expect(await text(), counts).toBe('Berggasse 19');
    }
  });

  it('leaves out a record that waits beside a shown one, until it is published', async () => {
    const waits = await record(HOUSE, MARKERS, MARKER, 'pending');
    await record(HOUSE, MUSEUMS, ITEM);
    await marker('Berggasse 19');
    expect(await text()).toBeNull();
    await setRecord(waits, "curation_state = 'verified', published_at = NOW()");
    expect(await text()).toBe('Berggasse 19');
  });

  it('is kept where no record counts any more, and gone where one counts and says none', async () => {
    const only = await record(HOUSE, MARKERS, MARKER);
    await marker('Berggasse 19');
    await setRecord(only, 'missing_since = NOW()');
    expect(await text()).toBe('Berggasse 19');
    await record(HOUSE, MUSEUMS, ITEM);
    expect(await shown(HOUSE)).toEqual(NONE);
  });

  it('counts a waiting record on a place no reader is shown, as the other shown values do', async () => {
    await record(HOUSE, MARKERS, MARKER, 'pending');
    await marker('Berggasse 19');
    expect(await text()).toBe('Berggasse 19');
  });

  it('moves with its record on a merge and back on its undoing, and with a separation', async () => {
    await place(OTHER);
    await record(HOUSE, MUSEUMS, ITEM);
    await record(OTHER, MARKERS, MARKER);
    await marker('Berggasse 19');
    expect([await text(HOUSE), await text(OTHER)]).toEqual([null, 'Berggasse 19']);

    const merge = await mergePlaces({ survivorId: HOUSE, foldedId: OTHER, mergedBy: curatorId, reason: 'curator' });
    expect(merge.refusal).toBeUndefined();
    expect(await text(HOUSE)).toBe('Berggasse 19');
    expect((await undoMerge(merge.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect([await text(HOUSE), await text(OTHER)]).toEqual([null, 'Berggasse 19']);

    await mergePlaces({ survivorId: HOUSE, foldedId: OTHER, mergedBy: curatorId, reason: 'curator' });
    const membershipId = (await pool.query<{ id: number }>('SELECT id FROM source_records WHERE external_id = $1', [MARKER])).rows[0].id;
    const { result, refusal } = await separateMembership({ placeId: HOUSE, membershipId, separatedBy: curatorId });
    expect(refusal).toBeUndefined();
    expect([await text(HOUSE), await text(result!.separatedId)]).toEqual([null, 'Berggasse 19']);
  });

  it('leaves a part in no kind with the marker a curator joined to it, once the join is undone', async () => {
    await partOfSite();
    await place(OTHER);
    await record(OTHER, MARKERS, MARKER);
    await marker('Berggasse 19');
    const merge = await mergePlaces({ survivorId: HOUSE, foldedId: OTHER, mergedBy: curatorId, reason: 'curator' });
    expect(merge.refusal).toBeUndefined();
    expect(await text(HOUSE)).toBe('Berggasse 19');
    expect((await undoMerge(merge.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await text(OTHER)).toBe('Berggasse 19');
    expect(await shown(HOUSE)).toEqual(NONE);
  });

  it('leaves a part with its last kind, separated from it', async () => {
    await partOfSite();
    const membershipId = await record(HOUSE, MARKERS, MARKER);
    await marker('Berggasse 19');
    expect(await text(HOUSE)).toBe('Berggasse 19');
    const { result, refusal } = await separateMembership({ placeId: HOUSE, membershipId, separatedBy: curatorId });
    expect(refusal).toBeUndefined();
    expect(await text(result!.separatedId)).toBe('Berggasse 19');
    expect(await shown(HOUSE)).toEqual(NONE);
  });

  it('stays through a join and its undoing on a place whose record does not count', async () => {
    await place(OTHER);
    await record(HOUSE, MUSEUMS, ITEM);
    const gone = await record(OTHER, MARKERS, MARKER);
    await marker('Berggasse 19');
    await setRecord(gone, 'missing_since = NOW()');
    const merge = await mergePlaces({ survivorId: HOUSE, foldedId: OTHER, mergedBy: curatorId, reason: 'curator' });
    expect(merge.refusal).toBeUndefined();
    expect(await text(HOUSE)).toBeNull();
    // The join left the place with no record at all, which says nothing of its address.
    expect(await text(OTHER)).toBe('Berggasse 19');
    expect((await undoMerge(merge.result!.mergeId, curatorId)).refusal).toBeUndefined();
    expect(await text(OTHER)).toBe('Berggasse 19');
  });

  it('is not settled by a day alone, nor is a reading written that says the same', async () => {
    const id = await record(HOUSE, MARKERS, MARKER);
    await marker('Berggasse 19');
    // A value no source gave: whatever settles the place puts it right.
    const spoil = () => pool.query("UPDATE experiences SET address = 'spoilt' WHERE id = $1", [HOUSE]);
    await spoil();
    await pool.query("UPDATE record_addresses SET read_at = '2027-01-05' WHERE record_id = $1", [id]);
    expect(await text()).toBe('spoilt');
    await marker('Berggasse 19', { readAt: '2027-01-12' });
    expect(await text()).toBe('spoilt');
    expect((await pool.query("SELECT read_at::text AS day FROM record_addresses WHERE record_id = $1", [id])).rows).toEqual([{ day: '2027-01-05' }]);
    await pool.query("UPDATE record_addresses SET read_from = 'way/93122' WHERE record_id = $1", [id]);
    expect(await shown(HOUSE)).toMatchObject({ text: 'Berggasse 19', from: 'way/93122' });
  });

  it('is written on the record its source knows by the id, and on none where there is none', async () => {
    await marker('Berggasse 19');
    expect((await pool.query("SELECT 1 FROM record_addresses WHERE text = 'Berggasse 19'")).rows).toEqual([]);
  });

  it.each([
    ['an empty text', "text = ''"],
    ['an unknown origin', "origin = 'unesco'"],
    ['an item under the map\'s name', `read_from = '${ITEM}'`],
  ])('refuses %s', async (_, to) => {
    await record(HOUSE, MARKERS, MARKER);
    await marker('Berggasse 19');
    await expect(pool.query(`UPDATE record_addresses SET ${to} WHERE read_from = 'way/93121'`)).rejects.toMatchObject({ code: '23514' });
  });

  it.each([
    ['English words with no text', "address_en = 'Mountain Lane 19'"],
    ['an object with no origin', "address = 'Berggasse 19', address_read_from = 'way/93121'"],
    ['an empty address', "address = ''"],
  ])('refuses a place %s', async (_, to) => {
    await expect(pool.query(`UPDATE experiences SET ${to} WHERE id = $1`, [HOUSE])).rejects.toMatchObject({ code: '23514' });
  });
});

describe('the address a curator gives a place (ADR-0312, #1193)', () => {
  /** What the curation dialog sends, through the request's own schema. */
  const edit = (body: Record<string, unknown>) => editExperience({
    params: { id: HOUSE }, body: editExperienceBodySchema.parse(body), caller: { id: curatorId, role: 'admin' } as Express.User,
  });
  const runSettles = () => pool.query('SELECT settle_shown_addresses(ARRAY[$1::integer])', [HOUSE]);
  const claims = async (): Promise<string[]> =>
    (await pool.query<{ curated_fields: string[] }>('SELECT curated_fields FROM experiences WHERE id = $1', [HOUSE])).rows[0].curated_fields;
  const logged = async () => (await pool.query<{ details: Record<string, unknown> }>(
    "SELECT details FROM experience_curation_log WHERE experience_id = $1 AND action = 'edited' ORDER BY id DESC LIMIT 1", [HOUSE],
  )).rows[0].details;
  const read = async () => {
    const { address, address_typed } = await getExperience({ params: { id: HOUSE }, caller: undefined });
    return { address, address_typed };
  };
  const FROM_MAP = { text: 'Berggasse 19', en: 'Mountain Lane 19', origin: 'osm', from: 'way/93121' };

  beforeEach(async () => {
    await record(HOUSE, MARKERS, MARKER);
    await marker('Berggasse 19', { textEn: 'Mountain Lane 19' });
  });

  it('replaces a source\'s with its English line and its credit, as typed, and no run writes over it', async () => {
    const typed = '<b>c/o</b> Freud & Sons, Berggasse 19';
    expect((await edit({ address: `  ${typed} ` })).curatedFields).toContain('address');
    expect(await shown(HOUSE)).toEqual({ ...NONE, text: typed });
    expect(await logged()).toMatchObject({ address: { old: 'Mountain Lane 19', new: typed } });
    await runSettles();
    await marker('Berggasse 21');
    expect(await shown(HOUSE)).toEqual({ ...NONE, text: typed });
    expect(await read()).toEqual({ address: { text: typed }, address_typed: true });
  });

  it('is entered on a place whose sources give none, and stays once one does', async () => {
    await marker(null);
    expect(await shown(HOUSE)).toEqual(NONE);
    await edit({ address: 'Berggasse 19, first floor' });
    await runSettles();
    await marker('Berggasse 21');
    expect(await shown(HOUSE)).toEqual({ ...NONE, text: 'Berggasse 19, first floor' });
  });

  it('is entered on a World Heritage site, which no source gives one', async () => {
    await pool.query('DELETE FROM source_records WHERE experience_id = $1', [HOUSE]);
    await record(HOUSE, 1, '93121');
    expect(await shown(HOUSE)).toEqual(NONE);
    await edit({ address: 'Berggasse 19' });
    await runSettles();
    expect(await shown(HOUSE)).toEqual({ ...NONE, text: 'Berggasse 19' });
  });

  it('is none where the curator took it away, and no run fills it in', async () => {
    await edit({ address: '' });
    await runSettles();
    await marker('Berggasse 21');
    expect(await shown(HOUSE)).toEqual(NONE);
    expect(await claims()).toContain('address');
    expect(await read()).toEqual({ address: undefined, address_typed: true });
  });

  it('is not claimed by an edit of another field', async () => {
    await edit({ subtitle: 'The house of Sigmund Freud' });
    expect(await claims()).toEqual(['subtitle']);
    expect(await shown(HOUSE)).toEqual(FROM_MAP);
  });

  it.each([['typed', 'Berggasse 1'], ['taken away', '']])('is the sources\' again once handed back, %s, and follows the next run', async (_, address) => {
    await edit({ address });
    expect((await edit({ address: null })).curatedFields).not.toContain('address');
    expect(await shown(HOUSE)).toEqual(FROM_MAP);
    expect(await logged()).toEqual({ address: { old: address || null, new: 'Mountain Lane 19', handedBack: true, pinned: { before: true, after: false } } });
    await marker('Berggasse 21');
    expect(await text()).toBe('Berggasse 21');
  });

  it('is gone once handed back on a place whose records do not count, rather than left as nobody\'s', async () => {
    await pool.query("UPDATE source_records SET missing_since = NOW() WHERE experience_id = $1", [HOUSE]);
    await edit({ address: 'Berggasse 1' });
    await edit({ address: null });
    expect(await shown(HOUSE)).toEqual(NONE);
  });

  it('refuses to hand back an address no curator holds, and leaves the source\'s', async () => {
    await expect(edit({ address: null, subtitle: 'Not saved' })).rejects.toMatchObject({ statusCode: 409 });
    expect(await shown(HOUSE)).toEqual(FROM_MAP);
    expect(await claims()).toEqual([]);
  });

  it('is the curator\'s from the start on a place they add by hand', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { id } = await insertCuratedExperience(client, {
        name: NAME, description: null, longitude: 16.36, latitude: 48.22, imageUrl: null, tags: null, metadata: null,
        address: 'Berggasse 19', createdBy: curatorId, claims: ['name', 'location', 'address'],
      });
      await client.query('SELECT settle_shown_addresses(ARRAY[$1::integer])', [id]);
      const { rows } = await client.query('SELECT address, address_origin FROM experiences WHERE id = $1', [id]);
      expect(rows).toEqual([{ address: 'Berggasse 19', address_origin: null }]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
