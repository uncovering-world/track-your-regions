import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What the OpenStreetMap layer was cut by, and what the layer in place needs
 * once the code cuts it differently: the copy card's *Update* after a change
 * of the selection or the flex style, and "Up to date" when the layer was cut
 * by the code that reads it.
 */

const latest = vi.hoisted(() => ({ row: null as { dumpDate: string; swappedAt: Date; rules: string | null } | null }));
vi.mock('./layerTables.js', () => ({ latestLayer: vi.fn(async () => latest.row) }));
vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() } }));

const { currentLayerRules, keptLayer, LAYER_STYLE, layerInputs, layerRulesOf, whatTheLayerNeeds } = await import('./layerRules.js');
const { administrativeFile, drawnFile, selectionFile } = await import('./layerSelection.js');
const { LINED_ITEMS_SQL } = await import('../../../db/pathWriter.js');
const { PART_ITEMS_SQL } = await import('../../sync/osm/partOutlines.js');
const { SURFACED_ITEMS_SQL } = await import('../../sync/osm/siteOutlines.js');
const { PLACE_ITEMS_SQL } = await import('../../sync/osm/namedOutlines.js');
const { STREET_LINED_ITEMS_SQL } = await import('../../sync/osm/streetLines.js');

/** The selection before a World Heritage site's area was read by its number (ADR-0233): the same, without `ref:whc`. */
const withoutRefWhc = (selection: string) => selection.split('\n').filter(line => line !== 'nwr/ref:whc').join('\n');

/** A choice of records before an arrival waiting for a curator was drawn whole (ADR-0235): the offered ones only. */
const offeredOnly = (statement: string) => statement.replace("<> 'refused'", "<> 'refused' AND m.curation_state <> 'pending'");

describe('the digest of what the layer is cut by', () => {
  it('is the same for the same inputs', async () => {
    expect(layerRulesOf(await layerInputs())).toBe(layerRulesOf(await layerInputs()));
  });

  it('moves with the style, the selection, the drawn rule, the administrative tags, the street lines and the cut', async () => {
    const inputs = await layerInputs();
    const current = layerRulesOf(inputs);
    expect(layerRulesOf({ ...inputs, style: `${inputs.style}\n-- one more line` })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, selection: withoutRefWhc(inputs.selection) })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, drawn: inputs.drawn.replace('ref:whc\n', '') })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, administrative: inputs.administrative.replace('admin_level\n', '') })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, streetReachM: inputs.streetReachM + 1 })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, streetHighways: inputs.streetHighways.slice(1) })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, cut: { ...inputs.cut, streetCell: inputs.cut.streetCell * 2 } })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, cut: { ...inputs.cut, streetWays: { ...inputs.cut.streetWays, strategy: 'simple' } } })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, cut: { ...inputs.cut, streetWays: { ...inputs.cut.streetWays, filter: ['w/highway'] } } })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, cut: { ...inputs.cut, pinned: [] } })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, cut: { ...inputs.cut, siteRelations: ['r/ref:whc'] } })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, drawnRecords: { ...inputs.drawnRecords, lined: offeredOnly(inputs.drawnRecords.lined) } })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, drawnRecords: { ...inputs.drawnRecords, surfaced: offeredOnly(inputs.drawnRecords.surfaced) } })).not.toBe(current);
    expect(layerRulesOf({ ...inputs, drawnRecords: { ...inputs.drawnRecords, streetLined: offeredOnly(inputs.drawnRecords.streetLined) } })).not.toBe(current);
    // A layer cut before a part's item was drawn whole (ADR-0242): no statement chose the parts.
    expect(layerRulesOf({ ...inputs, drawnRecords: { ...inputs.drawnRecords, parts: '' } })).not.toBe(current);
  });

  it('is read from the style on disk and the files the style is handed', async () => {
    const inputs = await layerInputs();
    expect(inputs.style).toBe(readFileSync(LAYER_STYLE, 'utf8'));
    expect(inputs.selection).toBe(selectionFile());
    expect(inputs.drawn).toBe(drawnFile());
    expect(inputs.administrative).toBe(administrativeFile());
    expect(inputs.selection).toContain('nwr/ref:whc\n');
    expect(inputs.drawnRecords).toEqual({ lined: LINED_ITEMS_SQL, surfaced: SURFACED_ITEMS_SQL, streetLined: STREET_LINED_ITEMS_SQL, parts: PART_ITEMS_SQL, placed: PLACE_ITEMS_SQL });
    expect(await currentLayerRules()).toBe(layerRulesOf(inputs));
  });
});

describe('what the layer in place needs', () => {
  beforeEach(() => {
    latest.row = null;
  });

  it('needs nothing when it was cut by the code that reads it', async () => {
    const current = await currentLayerRules();
    expect(whatTheLayerNeeds(current, current)).toBe('nothing');
    latest.row = { dumpDate: '2026-12-02', swappedAt: new Date('2026-12-02T23:00:00Z'), rules: current };
    expect(await keptLayer()).toEqual({ dumpDate: '2026-12-02', swappedAt: new Date('2026-12-02T23:00:00Z'), needs: 'nothing' });
  });

  it('needs a build when it was cut by another selection or style', async () => {
    const inputs = await layerInputs();
    const before = layerRulesOf({ ...inputs, selection: withoutRefWhc(inputs.selection) });
    expect(whatTheLayerNeeds(before, layerRulesOf(inputs))).toBe('rebuild');
    latest.row = { dumpDate: '2026-11-30', swappedAt: new Date('2026-11-30T05:00:00Z'), rules: before };
    expect(await keptLayer()).toMatchObject({ needs: 'rebuild' });
    latest.row = { ...latest.row, rules: layerRulesOf({ ...inputs, style: `${inputs.style}\n-- one more line` }) };
    expect(await keptLayer()).toMatchObject({ needs: 'rebuild' });
  });

  it('needs a build when it kept whole the objects of the offered records only', async () => {
    const inputs = await layerInputs();
    const offered = { ...inputs.drawnRecords, lined: offeredOnly(inputs.drawnRecords.lined), surfaced: offeredOnly(inputs.drawnRecords.surfaced) };
    latest.row = { dumpDate: '2026-12-02', swappedAt: new Date('2026-12-02T22:32:02Z'), rules: layerRulesOf({ ...inputs, drawnRecords: offered }) };
    expect(await keptLayer()).toMatchObject({ needs: 'rebuild' });
  });

  it("needs a build when it was cut before it kept a street's objects whole for its line (ADR-0240)", async () => {
    const inputs = await layerInputs();
    const before = Object.fromEntries(Object.entries(inputs.drawnRecords).filter(([name]) => name !== 'streetLined'));
    latest.row = { dumpDate: '2026-12-03', swappedAt: new Date('2026-12-03T05:36:06Z'), rules: layerRulesOf({ ...inputs, drawnRecords: before as typeof inputs.drawnRecords }) };
    expect(await keptLayer()).toMatchObject({ needs: 'rebuild' });
  });

  it('takes a layer cut before the digest was recorded as current', async () => {
    expect(whatTheLayerNeeds(null, await currentLayerRules())).toBe('nothing');
    latest.row = { dumpDate: '2026-12-02', swappedAt: new Date('2026-12-02T23:00:00Z'), rules: null };
    expect(await keptLayer()).toMatchObject({ needs: 'nothing' });
  });

  it('answers no layer where none is in place', async () => {
    expect(await keptLayer()).toBeNull();
  });
});
