/** Seven Sisters as the source presents it — seven parts, four already
 * admitted as skyscrapers. The fixture owns its ids, including the items. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { askSeriesQuestions } from '../../services/sync/seriesCandidates.js';
import { getSeriesCandidates } from './seriesAdditions.js';
import { visitStatesSql, leafCountSql } from '../../db/visits.js';
import { listPlaceParts } from './partRecordRead.js';
import { answerSeriesQuestionRoute, setGroupCertification } from './seriesAnswers.js';

const whole = 98960;
const buildings = [
  ['Red Gate Building', 55.76939, 37.64953],
  ['Kotelnicheskaya Embankment Building', 55.7471, 37.64288],
  ['Main building of Moscow State University', 55.70305, 37.53055],
  ['Ministry of Foreign Affairs of Russia main building', 55.74583, 37.58416],
  ['Hilton Moscow Leningradskaya', 55.77401, 37.65173],
  ['Kudrinskaya Square Building', 55.75888, 37.58055],
  ['Radisson Collection Hotel Moscow', 55.75157, 37.5642],
] as const;
const members = buildings.slice(0, 4).map((_, i) => whole + i + 1);
const items = buildings.map((_, i) => `Q${whole + i + 1}`);
const missing = items.slice(4);
const uuid = '00000000-0000-4000-8000-000000098960';
const params = { id: whole };
let caller: Express.User;

async function clear() {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1) OR created_by IN (SELECT id FROM users WHERE uuid=$2)',
    [[whole, ...members], uuid]);
  await pool.query('DELETE FROM curator_assignments WHERE user_id IN (SELECT id FROM users WHERE uuid=$1)', [uuid]);
  await pool.query('DELETE FROM regions WHERE world_view_id=$1', [whole]);
  await pool.query('DELETE FROM world_views WHERE id=$1', [whole]);
  await pool.query('DELETE FROM users WHERE uuid=$1', [uuid]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1)', [items]);
  await pool.query('DELETE FROM wikidata_labels WHERE id = ANY($1)', [items]);
}

beforeEach(async () => {
  await clear();
  const user = await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'Series fixture', 'admin') RETURNING id", [uuid]);
  caller = { id: user.rows[0].id, role: 'admin' } as Express.User;
  await pool.query(`INSERT INTO experiences (id, name, location)
    SELECT id, name, ST_Point(lon, lat, 4326) FROM unnest($1::int[], $2::text[], $3::float8[], $4::float8[]) t(id,name,lon,lat)`,
  [[whole, ...members], ['Seven Sisters', ...buildings.slice(0, 4).map(b => b[0])],
    [37.53, ...buildings.slice(0, 4).map(b => b[2])], [55.70, ...buildings.slice(0, 4).map(b => b[1])]]);
  await pool.query(`INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
    SELECT id, 10, 13, 'Q'||id, 'verified', NOW() FROM unnest($1::int[]) id`, [[whole, ...members]]);
  for (const [i, [name, lat, lon]] of buildings.entries()) {
    await pool.query("INSERT INTO wikidata_labels (id, language, label) VALUES ($1, 'en', $2)", [items[i], name]);
    await pool.query(`INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value)
      VALUES ($1, 'P361', $1||'$parent', 0, $2, to_jsonb($2::text)),
             ($1, 'P625', $1||'$point', 0, NULL, jsonb_build_object('latitude',$3::float8,'longitude',$4::float8))`,
    [items[i], `Q${whole}`, lat, lon]);
  }
  await askSeriesQuestions([whole]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const save = (version: string, items: string[]) => answerSeriesQuestionRoute({
  params, caller, body: { answer: 'series', members, additions: { version, items } },
});

describe('publishing missing places in a series', () => {
  it.each(['heritage', 'member pin', 'whole shape'])('retires the entire total after a change to %s', async mode => {
    const { version } = await getSeriesCandidates({ params, caller });
    await answerSeriesQuestionRoute({
      params, caller, body: { answer: 'series', members, additions: { version, items: missing }, certify: true },
    });
    const total = async () => (await pool.query(`SELECT ${leafCountSql('$1')} AS n`, [whole])).rows[0].n;
    expect(await total()).toBe(7);
    if (mode === 'heritage') {
      await pool.query(`INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
        VALUES ($1, 1, 1, $1::int::text, 'verified', NOW())`, [whole]);
    } else {
      await pool.query(`UPDATE experiences SET shape = $2, shape_pinned_by = $3, shape_pinned_at = NOW()
        WHERE id = $1`, mode === 'whole shape' ? [whole, 'area', caller.id] : [members[0], 'none', caller.id]);
    }
    expect(await total()).toBeNull();
    expect((await pool.query('SELECT 1 FROM group_certifications WHERE whole_id=$1', [whole])).rowCount).toBe(0);
    if (mode === 'member pin') {
      await pool.query("UPDATE experiences SET shape = 'point', location = ST_Point(37.64953, 55.76939, 4326) WHERE id = $1", [members[0]]);
      expect(await total()).toBeNull();
    }
  });

  it('counts certified buildings once and withdraws a total without removing visits or parts', async () => {
    const { version } = await getSeriesCandidates({ params, caller });
    const saved = await answerSeriesQuestionRoute({
      params, caller, body: { answer: 'series', members, additions: { version, items: missing }, certify: true },
    });
    const ids = saved.members;
    const change = (certified: boolean, selected = ids) =>
      setGroupCertification({ params, caller, body: { members: selected, certified } });
    const counts = async () => (await pool.query(
      `SELECT ticked, leaves, leaves_visited FROM ${visitStatesSql('$1')} states WHERE place_id = $2`, [caller.id, whole],
    )).rows[0];
    const total = async () => (await pool.query(`SELECT ${leafCountSql('$1')} AS n`, [whole])).rows[0].n;
    expect(await total()).toBe(7);
    expect((await listPlaceParts({ params, caller })).certification).toEqual({ certified: true, proposed: 7, omitted: [] });
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2), ($1, $3)', [caller.id, ids[0], ids[6]]);
    expect(await counts()).toMatchObject({ ticked: false, leaves: 7, leaves_visited: 2 });
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [caller.id, ids[0]]);
    expect(await counts()).toMatchObject({ leaves_visited: 2 });
    await change(false);
    expect(await total()).toBeNull();
    expect(await counts()).toMatchObject({ ticked: false, leaves: 0 });
    await expect(change(true, ids.slice(1))).rejects.toMatchObject({ statusCode: 409 });
    await change(true, [...ids].reverse());
    expect(await counts()).toMatchObject({ leaves: 7, leaves_visited: 2 });
    const history = await pool.query(`SELECT details->'groupCertification'->'certified' AS certified
      FROM experience_curation_log WHERE experience_id=$1 AND details ? 'groupCertification' ORDER BY id`, [whole]);
    expect(history.rows.map(row => row.certified)).toEqual([true, false, true]);
    await pool.query("UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND whole_id IS NOT NULL", [ids[6]]);
    expect(await total()).toBeNull();
  });

  it('keeps a direct visit separate and requires fresh confirmation after a hidden member returns', async () => {
    const { version } = await getSeriesCandidates({ params, caller });
    const saved = await save(version, missing);
    const total = async () => (await pool.query(`SELECT ${leafCountSql('$1')} AS n`, [whole])).rows[0].n;
    expect(await total()).toBeNull();
    const body = { members: saved.members, certified: true };
    await expect(setGroupCertification({ params, body, caller: { ...caller, role: 'curator' } }))
      .rejects.toMatchObject({ statusCode: 403 });
    await setGroupCertification({ params, caller, body });
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [caller.id, whole]);
    const direct = await pool.query(
      `SELECT ticked, leaves, leaves_visited FROM ${visitStatesSql('$1')} states WHERE place_id = $2`, [caller.id, whole]);
    expect(direct.rows[0]).toMatchObject({ ticked: true, leaves: 7, leaves_visited: 0 });
    const arrival = saved.members.find(id => !members.includes(id));
    await pool.query(`INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
      VALUES ($1, 10, 13, $2, 'pending')`, [arrival, missing[0]]);
    expect(await total()).toBeNull();
    await pool.query(`UPDATE source_records SET curation_state = 'verified', published_at = NOW()
      WHERE experience_id = $1 AND kind_id = 10`, [arrival]);
    expect(await total()).toBeNull();
    await setGroupCertification({ params, caller, body });
    expect(await total()).toBe(7);
  });

  it.each([2, 3])('links four and publishes exactly %i new buildings without independent memberships', async n => {
    const { version, candidates } = await getSeriesCandidates({ params, caller });
    expect(candidates.filter(c => !c.reason)).toHaveLength(7);
    expect(candidates.filter(c => c.memberId === null).map(c => c.item)).toEqual(missing);
    const saved = await save(version, missing.slice(0, n));
    expect(saved.members).toHaveLength(4 + n);
    expect((await listPlaceParts({ params, caller })).certification).toEqual({
      certified: false, proposed: 7, omitted: buildings.slice(4 + n).map(row => row[0]),
    });
    const read = await pool.query(`SELECT pi.value, r.kind_id, r.whole_id, r.curation_state FROM place_identifiers pi
      JOIN source_records r ON r.experience_id = pi.experience_id
      WHERE pi.value = ANY($1) AND pi.identifies ORDER BY pi.value`, [missing]);
    expect(read.rows).toEqual(missing.slice(0, n).map(value => ({
      value, kind_id: null, whole_id: whole, curation_state: 'verified',
    })));
  });

  it('refuses a source-only grant outside the new places’ scope even on a direct request', async () => {
    await pool.query(`INSERT INTO curator_assignments (user_id, assigned_by, scope_type, source_id)
      VALUES ($1, $1, 'source', 13)`, [caller.id]);
    caller = { ...caller, role: 'curator' };
    const { version, candidates } = await getSeriesCandidates({ params, caller });
    expect(candidates.filter(c => c.reason?.includes('scope'))).toHaveLength(3);
    await expect(save(version, missing)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('does not disclose a hidden match through the reason for an unavailable item', async () => {
    await pool.query(`INSERT INTO curator_assignments (user_id, assigned_by, scope_type, source_id)
      VALUES ($1, $1, 'source', 13)`, [caller.id]);
    await pool.query(`INSERT INTO experiences (name, location, created_by)
      VALUES ('Hidden', ST_Point(37.2, 55.75, 4326), $1)`, [caller.id]);
    await pool.query(`INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
      SELECT id, 5, 5, $2, 'pending' FROM experiences WHERE created_by = $1`, [caller.id, missing[2]]);
    caller = { ...caller, role: 'curator' };
    const { candidates } = await getSeriesCandidates({ params, caller });
    expect(candidates.filter(c => missing.includes(c.item)).map(c => [c.memberId, c.reason]))
      .toEqual(missing.map(() => [null, 'Unavailable in your scope']));

    // The points are in scope. The unpublished reference is still outside it.
    await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Series scope', false)`, [whole]);
    await pool.query(`INSERT INTO regions (id, world_view_id, name, is_leaf)
      VALUES ($1, $1, 'Moscow', true)`, [whole]);
    await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope(37.5,55.6,37.8,55.9,4326)) WHERE id=$1', [whole]);
    await pool.query(`INSERT INTO curator_assignments (user_id, assigned_by, scope_type, region_id)
      VALUES ($1, $1, 'region', $2)`, [caller.id, whole]);
    const regional = await getSeriesCandidates({ params, caller });
    expect(regional.candidates.filter(c => missing.includes(c.item)).map(c => [c.memberId, c.reason]))
      .toEqual(missing.map(() => [null, null]));
    await expect(save(regional.version, missing)).rejects.toMatchObject({ statusCode: 409 });

    // A grant on the reference itself makes the conflict visible, but cannot offer it.
    await pool.query(`INSERT INTO curator_assignments (user_id, assigned_by, scope_type, source_id)
      VALUES ($1, $1, 'source', 5)`, [caller.id]);
    const visible = await getSeriesCandidates({ params, caller });
    expect(visible.candidates.find(c => c.item === missing[2])).toMatchObject({
      memberId: null, reason: expect.stringContaining('Already referenced'),
    });
  });

  it('rolls back the entire selection if an import acquired one item after review', async () => {
    const { version } = await getSeriesCandidates({ params, caller });
    await pool.query(`INSERT INTO source_records (experience_id, kind_id, source_id, external_id)
      VALUES ($1, 5, 5, $2)`, [members[0], missing[2]]);
    await expect(save(version, missing)).rejects.toMatchObject({ statusCode: 409 });
    expect((await pool.query('SELECT 1 FROM experience_parts WHERE whole_id=$1', [whole])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM experiences WHERE created_by=$1', [caller.id])).rowCount).toBe(0);
  });
});
