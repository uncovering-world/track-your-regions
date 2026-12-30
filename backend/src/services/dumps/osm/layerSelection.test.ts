import { describe, expect, it, vi } from 'vitest';

/**
 * What the OpenStreetMap layer keeps (ADR-0134 decisions 2 and 3): the
 * selection as the expression file osmium and the flex style both read, and
 * the objects the catalogue names, as `osmium getid` names them.
 */

// A statement no test answers lists nothing.
const query = vi.fn(async (..._args: unknown[]) => ({ rows: [] as unknown[] }));
vi.mock('../../../db/index.js', () => ({ pool: { query: (...args: unknown[]) => query(...args) } }));

// The kept copy of English Wikivoyage, as the build reads it: null while none is kept.
const pages = vi.hoisted(() => ({ wikitext: new Map<string, string>() as Map<string, string> | null }));
vi.mock('../../wikivoyageExtract/pageCopy.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../wikivoyageExtract/pageCopy.js')>();
  return {
    ...actual,
    PageCopy: {
      open: async () => {
        const kept = pages.wikitext;
        if (!kept) throw new actual.CopyRefusal('not kept');
        return { article: async (title: string) => (kept.has(title) ? { title, wikitext: kept.get(title)! } : null) };
      },
    },
  };
});

const { administrativeFile, drawnFile, drawnItems, getidOf, LAYER_DRAWN, LAYER_SELECTION, layerDraws, pinnedObjects, selectionFile, selectsTourism, selectsVenues } = await import('./layerSelection.js');

describe('the layer selection', () => {
  it('writes one osmium expression a line, for nodes, ways and relations', () => {
    const lines = selectionFile().trimEnd().split('\n');
    expect(lines).toHaveLength(LAYER_SELECTION.length);
    expect(lines).toContain('nwr/wikidata');
    expect(lines).toContain('nwr/amenity=place_of_worship,cafe,restaurant,bar,pub,fast_food,ice_cream,biergarten');
    // One entry per key: the flex style reads one set of values for each.
    expect(new Set(lines.map(line => line.split('=')[0])).size).toBe(lines.length);
    expect(lines).toContain('nwr/boundary=protected_area,national_park');
    // A World Heritage site's number, read as its outline (ADR-0232 decision 2).
    expect(lines).toContain('nwr/ref:whc');
    expect(lines.every(line => /^nwr\/[a-z_:]+(=[a-z_,]+)?$/.test(line))).toBe(true);
  });

  it('says whether a build kept every food-and-drink venue, by the selection it recorded (ADR-0191 decision 3)', () => {
    expect(selectsVenues(LAYER_SELECTION)).toBe(true);
    // A build cut before ADR-0191 recorded no selection, and kept places of worship alone under amenity.
    expect(selectsVenues(null)).toBe(false);
    expect(selectsVenues(['wikidata', 'amenity=place_of_worship', 'tourism'])).toBe(false);
    // One venue value short is short: a reader would count a street's restaurants and miss its cafés.
    expect(selectsVenues(['amenity=place_of_worship,restaurant,bar,pub,fast_food,ice_cream,biergarten'])).toBe(false);
    // The key whole keeps every value.
    expect(selectsVenues(['amenity'])).toBe(true);
    expect(selectsVenues(['wikidata'])).toBe(false);
  });

  it('says whether a build kept the viewpoints a skyscraper\'s deck is read from, by the selection it recorded (#3075)', () => {
    expect(selectsTourism(LAYER_SELECTION)).toBe(true);
    expect(selectsTourism(null)).toBe(false);
    expect(selectsTourism(['wikidata', 'man_made'])).toBe(false);
    expect(selectsTourism(['tourism=viewpoint,attraction'])).toBe(true);
    // A cut that kept the museums and hotels alone kept no viewpoint.
    expect(selectsTourism(['tourism=museum,hotel'])).toBe(false);
  });

  it('selects no object by an address alone', () => {
    expect(LAYER_SELECTION.some(selector => selector.startsWith('addr'))).toBe(false);
  });

  it('writes the drawn rule one key a line, for the flex style (ADR-0136)', () => {
    const lines = drawnFile().trimEnd().split('\n');
    expect(lines).toContain('ruins');
    expect(lines).toContain('archaeological_site');
    expect(lines).toContain('boundary=protected_area,national_park');
    expect(lines.find(line => line.startsWith('historic='))).toBe(`historic=${LAYER_DRAWN.historic.join(',')}`);
    // The areas tagged with a World Heritage site's number are its outline (ADR-0232 decision 2).
    expect(lines).toContain('ref:whc');
    expect(lines.every(line => /^[a-z_:]+(=[a-z_,]+)?$/.test(line))).toBe(true);
  });

  it('says whether a layer cut with a drawn rule keeps the outlines a keep rule asks for', () => {
    expect(layerDraws(LAYER_DRAWN, LAYER_DRAWN)).toBe(true);
    expect(layerDraws(LAYER_DRAWN, { historic: [], manMade: [], boundary: [] })).toBe(true);
    expect(layerDraws(LAYER_DRAWN, { historic: ['memorial'], manMade: [], boundary: [] })).toBe(false);
    expect(layerDraws(LAYER_DRAWN, { historic: [], manMade: [], boundary: ['administrative'] })).toBe(false);
    // A layer cut before ADR-0136 kept every geometry whole.
    expect(layerDraws(null, { historic: ['memorial'], manMade: [], boundary: [] })).toBe(true);
  });

  it("names an OSM object as osmium getid does, and nothing that is not one", () => {
    expect(getidOf('node/3539751036')).toBe('n3539751036');
    expect(getidOf('way/24006432')).toBe('w24006432');
    expect(getidOf('relation/1834818')).toBe('r1834818');
    expect(getidOf('relation/0')).toBeNull();
    expect(getidOf('changeset/1')).toBeNull();
    expect(getidOf('node/1; rm -rf /')).toBeNull();
  });

  it("pins the objects a place's OSM facts and extent were read from, each once", async () => {
    query.mockResolvedValueOnce({ rows: [{ ref: 'relation/1834818' }, { ref: 'node/3539751036' }, { ref: 'way/x' }] });
    expect(await pinnedObjects()).toEqual(['n3539751036', 'r1834818']);
    const [sql] = query.mock.calls[0] as [string];
    expect(sql).toMatch(/metadata->'osm'->>'object'/);
    expect(sql).toMatch(/metadata->'osm'->>'extentFrom'/);
    expect(sql).toMatch(/metadata->'markerObject'->>'object'/);
  });

  it('draws whole the objects of each item a world-view import names, by its QID only (ADR-0157)', async () => {
    pages.wikitext = new Map();
    query.mockResolvedValueOnce({ rows: [
      { item: 'Q1000002', source_url: null },
      { item: 'Q1000001', source_url: null },
      { item: 'commons:Test_region.map', source_url: null },
      { item: null, source_url: null },
    ] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    expect(await drawnItems()).toEqual({ named: ['Q1000001', 'Q1000002'], listed: [], lined: [], surfaced: [], streetLined: [], parts: [], placed: [] });
    const [sql] = query.mock.calls.at(-6) as [string];
    expect(sql).toMatch(/FROM region_import_state/);
  });

  it("also draws the items each mapshape on an imported region's page lists, read from the kept copy (#2105)", async () => {
    // Fixture items, not real ones: a region whose page draws two child regions from four districts.
    pages.wikitext = new Map([[
      'Test_Land',
      '{{mapshape|type=geoshape|fill=#cfd48c|title=Coast|wikidata=Q1000003, Q1000004}}\n'
        + '{{mapshape|type=geoshape|fill=#d5dc76|title=Heath|wikidata=Q1000005,q1000006,Q1000001}}\n'
        + '{{mapshape|type=geoshape|title=Hills|wikicommons=Test_region.map}}',
    ]]);
    query.mockResolvedValueOnce({ rows: [
      { item: 'Q1000001', source_url: 'https://en.wikivoyage.org/wiki/Test_Land' },
      { item: 'Q1000002', source_url: 'https://en.wikivoyage.org/wiki/No_such_page' },
    ] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    // Q1000001 is listed too, and counted once, as the item an import names.
    expect(await drawnItems()).toEqual({
      named: ['Q1000001', 'Q1000002'], listed: ['Q1000003', 'Q1000004', 'Q1000005'], lined: [], surfaced: [], streetLined: [], parts: [], placed: [],
    });
  });

  it('draws the regions by their own items while no copy of Wikivoyage is kept', async () => {
    pages.wikitext = null;
    query.mockResolvedValueOnce({ rows: [{ item: 'Q1000001', source_url: 'https://en.wikivoyage.org/wiki/Test_Land' }] })
      .mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    expect(await drawnItems()).toEqual({ named: ['Q1000001'], listed: [], lined: [], surfaced: [], streetLined: [], parts: [], placed: [] });
  });

  it('draws whole the objects of each bridge, tunnel or dam Bridges & engineering marvels admits, waiting or passed, whose line places it (ADR-0212, ADR-0235)', async () => {
    pages.wikitext = null;
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ item: 'Q44440' }, { item: 'Q297871' }] })
      .mockResolvedValueOnce({ rows: [] });
    expect(await drawnItems()).toEqual({ named: [], listed: [], lined: ['Q44440', 'Q297871'], surfaced: [], streetLined: [], parts: [], placed: [] });
    const [sql, params] = query.mock.calls.at(-5) as [string, unknown[]];
    expect(params).toEqual([8]);
    expect(sql).toMatch(/m\.source_id = \$1 AND m\.admission <> 'refused' AND m\.kind_id IS NOT NULL/);
    expect(sql).not.toMatch(/curation_state/);
  });

  it('draws whole the objects of each square Squares & streets admits, waiting or passed, whose area is its outline (ADR-0232 decision 2, ADR-0235)', async () => {
    pages.wikitext = null;
    // Naqsh-e Jahan Square's item.
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ item: 'Q4519' }] });
    expect(await drawnItems()).toEqual({ named: [], listed: [], lined: [], surfaced: ['Q4519'], streetLined: [], parts: [], placed: [] });
    const [sql, params] = query.mock.calls.at(-4) as [string, unknown[]];
    expect(params).toEqual([9]);
    expect(sql).toMatch(/m\.type = 'square' AND m\.admission <> 'refused' AND m\.kind_id IS NOT NULL/);
    expect(sql).not.toMatch(/curation_state/);
  });

  it('draws whole the objects of each street and promenade Squares & streets admits, waiting or passed, whose ways and relations are its line (ADR-0240)', async () => {
    pages.wikitext = null;
    // La Rambla's and Nevsky Prospect's items.
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ item: 'Q382500' }, { item: 'Q850593' }] });
    expect(await drawnItems()).toEqual({ named: [], listed: [], lined: [], surfaced: [], streetLined: ['Q382500', 'Q850593'], parts: [], placed: [] });
    const [sql, params] = query.mock.calls.at(-3) as [string, unknown[]];
    expect(params).toEqual([9]);
    expect(sql).toMatch(/m\.type IN \('street', 'promenade'\) AND m\.admission <> 'refused' AND m\.kind_id IS NOT NULL/);
    expect(sql).not.toMatch(/curation_state/);
  });

  it("draws whole the objects of each serial site's part's item, whose area is the part's outline by its item (ADR-0242 decision 2)", async () => {
    pages.wikitext = null;
    // The Big Wild Goose Pagoda's and Sint-Romboutskathedraal's items.
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ item: 'Q1047061' }, { item: 'Q1086358' }] });
    expect(await drawnItems()).toEqual({ named: [], listed: [], lined: [], surfaced: [], streetLined: [], parts: ['Q1047061', 'Q1086358'], placed: [] });
    const [sql] = query.mock.calls.at(-2) as [string];
    // A part's record in its whole, of a site the World Heritage list admits.
    expect(sql).toMatch(/r\.source_id = 10 AND r\.whole_id IS NOT NULL/);
    expect(sql).toMatch(/m\.source_id = 1\s+AND m\.admission <> 'refused' AND m\.kind_id IS NOT NULL/);
  });

  it('draws whole the areas of each place of a kind that reads no outline of its own (ADR-0357)', async () => {
    pages.wikitext = null;
    // Kurjey Lhakhang's item.
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ item: 'Q1984521' }] });
    expect(await drawnItems()).toEqual({ named: [], listed: [], lined: [], surfaced: [], streetLined: [], parts: [], placed: ['Q1984521'] });
    const [sql] = query.mock.calls.at(-1) as [string];
    // Every source but the World Heritage list, Archaeology, bridges and squares, which read their own.
    expect(sql).toMatch(/m\.source_id NOT IN \(1, 5, 8, 9\)/);
  });

  it('keeps an administrative or cadastral boundary a point where only a part item would draw it, one entry a tag', () => {
    expect(administrativeFile()).toBe('admin_level\nboundary=administrative,cadastral\n');
  });
});
