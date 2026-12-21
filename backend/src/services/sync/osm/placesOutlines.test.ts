/**
 * The outlines of the places a run moved, read from the OpenStreetMap layer
 * in place (#3293): kept to those places, never the whole world, and nothing
 * read where no layer is held.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() }, inTransaction: vi.fn() }));
vi.mock('../../../db/recordGeometryWriter.js', () => ({ writeRecordViews: vi.fn(async () => ({ changed: [], held: 0 })) }));
vi.mock('../../dumps/osm/layerTables.js', () => ({ layerState: vi.fn() }));
vi.mock('../regionAssignmentService.js', () => ({
  assignRegionsForExperiences: vi.fn(async () => 0),
  worldViewsWithGeometry: vi.fn(async () => [1, 7]),
}));

import { pool } from '../../../db/index.js';
import { writeRecordViews } from '../../../db/recordGeometryWriter.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { assignRegionsForExperiences } from '../regionAssignmentService.js';
import { followPartOutlines, readPartOutlines, writePartOutlines } from './partOutlines.js';
import { placesOutlinesSentence, readPlacesOutlines } from './placesOutlines.js';
import { writeSiteOutlines } from './siteOutlines.js';

const query = pool.query as unknown as ReturnType<typeof vi.fn>;
const views = vi.mocked(writeRecordViews);
const AT = new Date('2026-12-14T00:00:00Z');

/** What the writer was asked of its `n`th call: the statement it reads views by, the records it owns, and their parameters. */
const asked = (n = 0) => views.mock.calls[n][1];

beforeEach(() => {
  query.mockReset();
  views.mockClear();
  vi.mocked(layerState).mockReset();
  vi.mocked(assignRegionsForExperiences).mockClear();
});

describe('a read kept to some places', () => {
  it('reads and owns the sites and squares of those places alone, and every one without them', async () => {
    await writeSiteOutlines(AT, [2908, 4100]);
    const kept = asked();
    expect(kept.viewsSql).toContain('m.experience_id = ANY($4::int[])');
    // The sites' and the squares' records both, so the read takes no other place's outline away.
    expect(kept.viewsSql.match(/m\.experience_id = ANY\(\$4::int\[\]\)/g)).toHaveLength(2);
    expect(kept.ownedSql).toContain('r.experience_id = ANY($4::int[])');
    expect(kept.params).toEqual([1, expect.any(Number), 1000, [2908, 4100]]);

    await writeSiteOutlines(AT);
    const every = asked(1);
    expect(every.viewsSql).not.toContain('ANY($4');
    expect(every.ownedSql).not.toContain('ANY($4');
    expect(every.params).toHaveLength(3);
  });

  it('reads and owns every part of each site one of the places is, or is a part of', async () => {
    await writePartOutlines(AT, [2914]);
    const kept = asked();
    // The site itself, or a site holding the place as a part: a part's outline turns on its siblings' pins.
    expect(kept.viewsSql).toContain('m.experience_id = ANY($1::int[])');
    expect(kept.viewsSql).toContain('touched.whole_id = m.experience_id AND touched.part_id = ANY($1::int[])');
    expect(kept.ownedSql).toContain('touched.whole_id = r.whole_id AND touched.part_id = ANY($1::int[])');
    expect(kept.params).toEqual([[2914]]);

    await writePartOutlines(AT);
    const every = asked(1);
    expect(every.viewsSql).not.toContain('touched');
    expect(every.ownedSql).not.toContain('touched');
    expect(every.params).toEqual([]);
  });

  it('follows only the parts of those sites', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await followPartOutlines([2914], [2914]);
    const [sql, params] = query.mock.calls[0];
    // The parts the read changed, those an object names and those off their line, all within the sites.
    expect(sql).toContain('touched.whole_id = r.whole_id AND touched.part_id = ANY($2::int[])');
    expect(sql).toContain('touched.whole_id = rec.whole_id AND touched.part_id = ANY($2::int[])');
    expect(params).toEqual([[2914], [2914]]);

    query.mockResolvedValueOnce({ rows: [] });
    await followPartOutlines([]);
    expect(query.mock.calls[1][0]).not.toContain('touched');
    expect(query.mock.calls[1][1]).toEqual([[]]);
  });

  it('keeps every pass of the parts\' read to the places', async () => {
    query.mockResolvedValue({ rows: [] });
    views.mockResolvedValueOnce({ changed: [2914], held: 7 }).mockResolvedValueOnce({ changed: [], held: 7 });
    expect(await readPartOutlines(AT, [2914])).toEqual({ held: 7, changed: [2914], followed: [2914] });
    expect(views).toHaveBeenCalledTimes(2);
    for (const [, write] of views.mock.calls) expect(write.params).toEqual([[2914]]);
    for (const [, params] of query.mock.calls) expect(params).toContainEqual([2914]);
  });
});

describe('the read of the moved places\' outlines', () => {
  it('reads nothing where no layer was ever swapped in', async () => {
    vi.mocked(layerState).mockResolvedValue(null);
    expect(await readPlacesOutlines([2914])).toBeNull();
    expect(views).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('reads nothing where the layer in place holds no object', async () => {
    vi.mocked(layerState).mockResolvedValue({ buildId: 12, currentTo: AT, drawn: null, selection: null, streets: null });
    query.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    expect(await readPlacesOutlines([2914])).toBeNull();
    expect(views).not.toHaveBeenCalled();
  });

  it('reads the places\' outlines current to the layer, and places again every place whose outline changed', async () => {
    vi.mocked(layerState).mockResolvedValue({ buildId: 12, currentTo: AT, drawn: null, selection: null, streets: null });
    query.mockResolvedValueOnce({ rowCount: 1, rows: [{}] });
    // The site and square read, then the parts' two passes, each followed.
    views.mockResolvedValueOnce({ changed: [4100], held: 1 })
      .mockResolvedValueOnce({ changed: [2914], held: 7 })
      .mockResolvedValueOnce({ changed: [], held: 7 });
    query.mockResolvedValueOnce({ rows: [{ whole_id: 2908, parts: [2914] }] });

    expect(await readPlacesOutlines([2914, 4100])).toEqual({ sites: [4100], parts: [2914], placed: [2914, 4100] });
    for (const [, write] of views.mock.calls) expect(write.readAt).toBe(AT);
    expect(asked(0).params).toContainEqual([2914, 4100]);
    expect(asked(1).params).toEqual([[2914, 4100]]);
    // Each world view with geometry, the changed places only: never every outline's place.
    expect(assignRegionsForExperiences).toHaveBeenCalledTimes(2);
    expect(assignRegionsForExperiences).toHaveBeenCalledWith([2914, 4100], 1);
    expect(assignRegionsForExperiences).toHaveBeenCalledWith([2914, 4100], 7);
  });

  it('places nothing where no outline changed', async () => {
    vi.mocked(layerState).mockResolvedValue({ buildId: 12, currentTo: AT, drawn: null, selection: null, streets: null });
    query.mockResolvedValue({ rowCount: 1, rows: [] });
    expect(await readPlacesOutlines([2914])).toEqual({ sites: [], parts: [], placed: [] });
    expect(assignRegionsForExperiences).not.toHaveBeenCalled();
  });
});

describe('what the closing line says of the read', () => {
  it('says the outlines wait for a layer where none is held', () => {
    expect(placesOutlinesSentence(null)).toBe('no OpenStreetMap layer is held, so the moved places\' outlines wait for its first build');
  });

  it('counts the outlines that changed, and says nothing where none did', () => {
    expect(placesOutlinesSentence({ sites: [4100], parts: [2914, 2915], placed: [2914, 2915, 4100] }))
      .toBe('3 outlines of the moved places read again from the OpenStreetMap layer');
    expect(placesOutlinesSentence({ sites: [], parts: [2914], placed: [2914] }))
      .toBe('1 outline of the moved places read again from the OpenStreetMap layer');
    expect(placesOutlinesSentence({ sites: [], parts: [], placed: [] })).toBeNull();
  });
});
